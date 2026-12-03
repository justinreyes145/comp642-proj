from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel

from .admin_events import router as events_router
from .auth import AdminUser

router = APIRouter(prefix="/admin", tags=["Admin"])
router.include_router(events_router)


class InventoryRow(BaseModel):
    """Report capacity and remaining stock for one event ticket type."""

    event_title: str
    ticket_type: str
    capacity: int
    quantity_remaining: int


class EventSalesRow(BaseModel):
    """Report the number of paid tickets for one event."""

    event_id: int
    event_title: str
    tickets_sold: int


class EventRevenueRow(BaseModel):
    """Report paid ticket revenue for one event in dollars."""

    event_id: int
    event_title: str
    ticket_revenue: Decimal


class MonthlyRevenueRow(BaseModel):
    """Report ticket revenue for one Pacific calendar month."""

    month: date
    ticket_revenue: Decimal


class CustomerSalesRow(BaseModel):
    """Report the number of paid tickets purchased by one customer."""

    customer_id: int
    customer_name: str
    customer_email: str
    tickets_purchased: int


@router.get("/inventory", response_model=list[InventoryRow])
def list_inventory(request: Request, response: Response, _admin: AdminUser):
    """Read the current stock for all ticket types directly from PostgreSQL."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        return conn.execute(
            """
            SELECT events.title AS event_title,
                   ticket_types.name AS ticket_type,
                   ticket_types.capacity,
                   ticket_types.quantity_remaining
            FROM events
            JOIN ticket_types ON ticket_types.event_id = events.id
            ORDER BY events.title, events.id, ticket_types.name, ticket_types.id
            """
        ).fetchall()


@router.get("/sales-by-event", response_model=list[EventSalesRow])
def list_sales_by_event(
    request: Request,
    response: Response,
    _admin: AdminUser,
    threshold: Annotated[int | None, Query(ge=0)] = None,
):
    """Sum paid ticket quantities by event and apply an optional strict cutoff."""
    response.headers["Cache-Control"] = "no-store"
    query = """
        SELECT events.id AS event_id,
               events.title AS event_title,
               COALESCE(SUM(order_items.quantity) FILTER (WHERE payments.order_id IS NOT NULL), 0) AS tickets_sold
        FROM events
        LEFT JOIN ticket_types ON ticket_types.event_id = events.id
        LEFT JOIN order_items ON order_items.ticket_type_id = ticket_types.id
        LEFT JOIN payments ON payments.order_id = order_items.order_id
        GROUP BY events.id, events.title
        """
    params = ()
    if threshold is not None:
        query += "HAVING SUM(order_items.quantity) FILTER (WHERE payments.order_id IS NOT NULL) > %s\n"
        params = (threshold,)

    with request.app.state.postgres.connection() as conn:
        return conn.execute(query + "ORDER BY events.title, events.id", params).fetchall()


@router.get("/revenue-by-event", response_model=list[EventRevenueRow])
def list_revenue_by_event(request: Request, response: Response, _admin: AdminUser):
    """Sum paid order items by event using the price recorded at checkout."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        return conn.execute(
            """
            SELECT events.id AS event_id,
                   events.title AS event_title,
                   COALESCE(
                       SUM(order_items.quantity * order_items.unit_price)
                           FILTER (WHERE payments.order_id IS NOT NULL),
                       0.00
                   ) AS ticket_revenue
            FROM events
            LEFT JOIN ticket_types ON ticket_types.event_id = events.id
            LEFT JOIN order_items ON order_items.ticket_type_id = ticket_types.id
            LEFT JOIN payments ON payments.order_id = order_items.order_id
            GROUP BY events.id, events.title
            ORDER BY events.title, events.id
            """
        ).fetchall()


@router.get("/monthly-revenue", response_model=list[MonthlyRevenueRow])
def list_monthly_revenue(request: Request, response: Response, _admin: AdminUser):
    """Sum recorded payment amounts by the month in which they were paid."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        return conn.execute(
            """
            SELECT date_trunc('month', paid_at AT TIME ZONE 'America/Los_Angeles')::date AS month,
                   SUM(amount) AS ticket_revenue
            FROM payments
            GROUP BY month
            ORDER BY month DESC
            """
        ).fetchall()


@router.get("/top-customers", response_model=list[CustomerSalesRow])
def list_top_customers(request: Request, response: Response, _admin: AdminUser):
    """Rank customers with paid purchases by their total ticket quantity."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        return conn.execute(
            """
            SELECT users.id AS customer_id,
                   users.name AS customer_name,
                   users.email AS customer_email,
                   SUM(order_items.quantity) AS tickets_purchased
            FROM users
            JOIN orders ON orders.user_id = users.id
            JOIN order_items ON order_items.order_id = orders.id
            JOIN payments ON payments.order_id = orders.id
            WHERE users.role = 'customer'
            GROUP BY users.id, users.name, users.email
            ORDER BY tickets_purchased DESC, users.name, users.id
            """
        ).fetchall()
