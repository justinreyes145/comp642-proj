import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi import Path as PathParam
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import ValidationError
from pymongo import MongoClient
from redis import Redis
from redis.exceptions import RedisError
from decimal import Decimal

from .admin import router as admin_router
from .auth import AdminUser, CustomerUser, require_customer, require_user, router as auth_router, seed_demo_admin
from .event_categories import router as event_categories_router
from .event_data import EVENT_SUMMARY_SQL, MAX_DATABASE_ID, invalidate_event
from .event_queries import router as event_queries_router
from .models import (EventDetails, PurchaseRequest, TrendingEvent,
                     Venue, CustomerOrder, ReviewRequest)

STATIC_DIR = Path(__file__).with_name("static")
PAGES_DIR = Path(__file__).with_name("pages")
CACHE_TTL_SECONDS = 60
TRENDING_KEY = "events:trending"
logger = logging.getLogger(__name__)

# Ticket purchase (6)
def simulate_payment(amount, succeed=True) -> bool:
    """Simulate an approved or declined payment."""
    return succeed

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Open database clients at startup and close them on shutdown."""
    pool = ConnectionPool(
        os.environ["POSTGRES_URL"],
        kwargs={"row_factory": dict_row},
        min_size=1,
        max_size=4,
        timeout=5,
        open=False,
    )
    with (
        pool,
        MongoClient(os.environ["MONGO_URL"], serverSelectionTimeoutMS=5000) as mongo,
        Redis.from_url(os.environ["REDIS_URL"], decode_responses=True, socket_timeout=5) as redis,
    ):
        pool.wait(timeout=10)
        if demo_password := os.environ.get("DEMO_ADMIN_PASSWORD"):
            seed_demo_admin(pool, demo_password)
        app.state.postgres = pool
        database = mongo.get_default_database()
        app.state.event_content = database.event_content
        app.state.event_categories = database.event_categories
        app.state.redis = redis
        app.state.event_detail_cache_enabled = os.environ.get("EVENT_DETAIL_CACHE_ENABLED", "1") != "0"
        yield


app = FastAPI(title="Event Ticketing API", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(event_categories_router)
app.include_router(event_queries_router)


@app.get("/", include_in_schema=False)
def index():
    """Serve the browser entry page."""
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/signup", include_in_schema=False)
@app.get("/login", include_in_schema=False)
def account_page():
    """Serve the shared browser entry page for sign-in and signup."""
    return FileResponse(PAGES_DIR / "account.html")


@app.get("/admin", include_in_schema=False)
def admin_dashboard(_admin: AdminUser):
    """Serve the event list to administrators."""
    return FileResponse(PAGES_DIR / "admin.html", headers={"Cache-Control": "no-store"})


@app.get("/admin/manage-events/new", include_in_schema=False)
@app.get("/admin/manage-events/{event_id:int}", include_in_schema=False)
def admin_event_editor(_admin: AdminUser):
    """Serve the standalone create and edit form to administrators."""
    return FileResponse(PAGES_DIR / "admin-event-editor.html", headers={"Cache-Control": "no-store"})


@app.get("/admin/manage-categories/new", include_in_schema=False)
def admin_category_editor(_admin: AdminUser):
    """Serve the form for an admin to define a new event category."""
    return FileResponse(PAGES_DIR / "admin-category.html", headers={"Cache-Control": "no-store"})

@app.get("/admin/reports", include_in_schema=False)
def admin_reports(_admin: AdminUser):
    """Serve the report tabs to administrators."""
    return FileResponse(PAGES_DIR / "admin-reports.html", headers={"Cache-Control": "no-store"})


# View orders (7)
@app.get("/orders", include_in_schema=False)
def orders_page(request: Request):
    """Show customer order history or send a guest to sign in first."""
    try:
        require_customer(require_user(request))
    except HTTPException as exc:
        if exc.status_code != 401:
            raise
        return RedirectResponse(
            "/login?next=%2Forders",
            status_code=303,
            headers={"Cache-Control": "no-store"},
        )
    return FileResponse(
        PAGES_DIR / "orders.html",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/health", include_in_schema=False)
def health():
    """Confirm the app has started and can respond to Compose."""
    return {"status": "ok"}


@app.get("/venues", response_model=list[Venue])
def list_venues(request: Request):
    """List venues for the browse filter in alphabetical order."""
    with request.app.state.postgres.connection() as conn:
        return conn.execute("SELECT id, name, city FROM venues ORDER BY name, id").fetchall()

@app.get("/events/{event_id}", response_model=EventDetails)
def event_details(
    event_id: Annotated[int, PathParam(ge=1, le=MAX_DATABASE_ID)],
    request: Request,
    response: Response,
):
    """Serve cached or freshly assembled event details and record one view."""
    redis = request.app.state.redis
    cache_enabled = request.app.state.event_detail_cache_enabled
    cache_key = f"event:{event_id}"
    response.headers["Cache-Control"] = "no-store"

    cached = redis.get(cache_key) if cache_enabled else None
    if cached is not None:
        try:
            event = EventDetails.model_validate_json(cached)
        except ValidationError:
            pass  # Replace outdated cache payloads from the databases.
        else:
            redis.zincrby(TRENDING_KEY, 1, cache_key)
            response.headers["X-Event-Cache"] = "HIT"
            return event

    with request.app.state.postgres.connection() as conn:
        summary = conn.execute(
            EVENT_SUMMARY_SQL + " WHERE events.id = %s",
            (event_id,),
        ).fetchone()
        if summary is None:
            raise HTTPException(status_code=404, detail="Event not found.")

        ticket_types = conn.execute(
            """
            SELECT id, name, price, quantity_remaining
            FROM ticket_types
            WHERE event_id = %s
            ORDER BY price, id
            """,
            (event_id,),
        ).fetchall()

    content = request.app.state.event_content.find_one({"eventId": event_id}, {"_id": 0})
    event = EventDetails(**summary, ticket_types=ticket_types, content=content or {})
    if cache_enabled:
        with redis.pipeline() as pipe:
            pipe.set(cache_key, event.model_dump_json(), ex=CACHE_TTL_SECONDS)
            pipe.zincrby(TRENDING_KEY, 1, cache_key)
            pipe.execute()
        response.headers["X-Event-Cache"] = "MISS"
    else:
        redis.zincrby(TRENDING_KEY, 1, cache_key)
        response.headers["X-Event-Cache"] = "BYPASS"
    return event


# Reviews (8)

# Event reviews
@app.post("/events/{event_id}/reviews", status_code=201)
def create_event_review(
    event_id: Annotated[int, PathParam(ge=1, le=MAX_DATABASE_ID)],
    review: ReviewRequest,
    request: Request,
    user: CustomerUser,
):
    """Add a customer review to an event."""

    # Check that the event exists in PostgreSQL.
    with request.app.state.postgres.connection() as conn:
        event = conn.execute(
            "SELECT id FROM events WHERE id = %s",
            (event_id,),
        ).fetchone()

    if event is None:
        raise HTTPException(
            status_code=404,
            detail="Event not found.",
        )

    # Create the review using the authenticated customer's ID.
    new_review = {
        "userId": user.id,
        "rating": review.rating,
        "comment": review.comment,
        "createdAt": datetime.now(timezone.utc),
    }

    # Append the review to the matching MongoDB document.
    result = request.app.state.event_content.update_one(
        {"eventId": event_id},
        {"$push": {"reviews": new_review}},
    )

    if result.matched_count == 0:
        raise HTTPException(
            status_code=404,
            detail="Event content not found.",
        )

    # Clear cached event details so the new review appears immediately.
    try:
        invalidate_event(request.app.state.redis, event_id)
    except RedisError:
        logger.warning(
            "Could not invalidate event %s cache after review submission",
            event_id,
            exc_info=True,
        )

    return {
        "message": "Review submitted successfully.",
        "review": new_review,
    }



@app.get("/trending", response_model=list[TrendingEvent])
def list_trending(request: Request, response: Response):
    """Return the top ten events in Redis rank order with PostgreSQL summaries."""
    response.headers["Cache-Control"] = "no-store"
    scores = request.app.state.redis.zrange(TRENDING_KEY, 0, 9, desc=True, withscores=True)
    if not scores:
        return []

    ranked = [(int(member.removeprefix("event:")), int(score)) for member, score in scores]
    with request.app.state.postgres.connection() as conn:
        rows = conn.execute(
            EVENT_SUMMARY_SQL + " WHERE events.id = ANY(%s)",
            ([event_id for event_id, _ in ranked],),
        ).fetchall()

    events = {row["id"]: row for row in rows}
    return [TrendingEvent(**events[event_id], views=views) for event_id, views in ranked if event_id in events]


# Ticket purchase (6)
@app.post("/purchases", status_code=201)
def create_purchase(
    purchase: PurchaseRequest,
    request: Request,
    user: CustomerUser,
):
    """Purchase tickets using one atomic database transaction."""

    with request.app.state.postgres.connection() as conn:
        with conn.transaction():

            # Lock inventory to prevent concurrent overselling.
            ticket = conn.execute(
                """
                SELECT id, event_id, price, quantity_remaining
                FROM ticket_types
                WHERE id = %s
                FOR UPDATE
                """,
                (purchase.ticket_type_id,),
            ).fetchone()

            if ticket is None:
                raise HTTPException(
                    status_code=404,
                    detail="Ticket type not found.",
                )

            if ticket["price"] != purchase.expected_unit_price or ticket["quantity_remaining"] < purchase.quantity:
                message = (
                    "The ticket price changed. Review the current price before buying."
                    if ticket["price"] != purchase.expected_unit_price
                    else "Not enough tickets available for that quantity."
                )
                raise HTTPException(
                    status_code=409,
                    detail={
                        "message": message,
                        "unit_price": str(ticket["price"]),
                        "quantity_remaining": ticket["quantity_remaining"],
                    },
                )

            # Calculate the price using the database value.
            amount = ticket["price"] * purchase.quantity

            # Create the order.
            order = conn.execute(
                """
                INSERT INTO orders (user_id)
                VALUES (%s)
                RETURNING id
                """,
                (user.id,),
            ).fetchone()

            order_id = order["id"]

            # Create the order item.
            conn.execute(
                """
                INSERT INTO order_items
                    (order_id, ticket_type_id, quantity, unit_price)
                VALUES (%s, %s, %s, %s)
                """,
                (
                    order_id,
                    purchase.ticket_type_id,
                    purchase.quantity,
                    ticket["price"],
                ),
            )

            # Simulate payment.
            if not simulate_payment(
                amount,
                succeed=not purchase.simulate_payment_failure
            ):
                raise HTTPException(
                    status_code=402,
                    detail="Payment declined.",
                )

            # Record successful payment.
            conn.execute(
                """
                INSERT INTO payments (order_id, amount)
                VALUES (%s, %s)
                """,
                (order_id, amount),
            )

            # Reduce available inventory.
            inventory = conn.execute(
                """
                UPDATE ticket_types
                SET quantity_remaining = quantity_remaining - %s
                WHERE id = %s
                RETURNING quantity_remaining
                """,
                (purchase.quantity, purchase.ticket_type_id),
            ).fetchone()

    # The purchase is committed even if Redis cannot invalidate its cached details.
    try:
        invalidate_event(request.app.state.redis, ticket["event_id"])
    except RedisError:
        logger.warning(
            "Could not invalidate event %s cache after committing order %s",
            ticket["event_id"],
            order_id,
            exc_info=True,
        )

    return {
        "order_id": order_id,
        "ticket_type_id": purchase.ticket_type_id,
        "quantity": purchase.quantity,
        "quantity_remaining": inventory["quantity_remaining"],
        "total": str(amount),
        "payment_status": "successful",
    }

# View orders (7)
# Customer orders
@app.get("/my-orders", response_model=list[CustomerOrder])
def list_my_orders(request: Request, response: Response, user: CustomerUser):
    """Return orders and purchased tickets for the signed-in customer."""
    response.headers["Cache-Control"] = "no-store"

    with request.app.state.postgres.connection() as conn:
        rows = conn.execute(
            """
            SELECT
                o.id AS order_id,
                o.created_at,
                e.title AS event_title,
                tt.name AS ticket_name,
                oi.quantity,
                oi.unit_price
            FROM orders o
            JOIN order_items oi ON oi.order_id = o.id
            JOIN ticket_types tt ON tt.id = oi.ticket_type_id
            JOIN events e ON e.id = tt.event_id
            WHERE o.user_id = %s
            ORDER BY o.id DESC
            """,
            (user.id,),
        ).fetchall()

    orders = {}

    for row in rows:
        order_id = row["order_id"]

        if order_id not in orders:
            orders[order_id] = {
                "id": order_id,
                "created_at": row["created_at"],
                "items": [],
                "total": Decimal("0"),
            }

        orders[order_id]["items"].append({
            "event_title": row["event_title"],
            "ticket_name": row["ticket_name"],
            "quantity": row["quantity"],
            "unit_price": row["unit_price"],
        })

        orders[order_id]["total"] += (
            row["unit_price"] * row["quantity"]
        )

    return list(orders.values())
