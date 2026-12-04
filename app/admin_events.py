import logging
from datetime import datetime
from decimal import Decimal
from typing import Annotated
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Path, Query, Request, Response
from psycopg import Error as PostgresError
from psycopg.errors import CheckViolation, ForeignKeyViolation, UniqueViolation
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError
from redis.exceptions import RedisError

from .auth import AdminUser
from .event_categories import category_attributes
from .event_content import EDITABLE_CONTENT_PROJECTION, EventContentFields, ManagedEventContent
from .event_data import EVENT_SUMMARY_SQL, MAX_DATABASE_ID, invalidate_event
from .models import EventSummary, TicketType

router = APIRouter(prefix="/events")
logger = logging.getLogger(__name__)
PACIFIC = ZoneInfo("America/Los_Angeles")
EVENT_PAGE_SIZE = 20
EventId = Annotated[int, Path(ge=1, le=MAX_DATABASE_ID)]
TicketTypeId = Annotated[int, Path(ge=1, le=MAX_DATABASE_ID)]


class EventFields(BaseModel):
    """Validate the event fields stored in PostgreSQL."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=160)
    category: str = Field(min_length=1, max_length=80)
    venue_id: int = Field(ge=1, le=MAX_DATABASE_ID)
    starts_at: datetime

    @field_validator("starts_at")
    @classmethod
    def interpret_start_time(cls, value: datetime) -> datetime:
        """Interpret a form time in Pacific time and reject ambiguous local times."""
        if value.utcoffset() is not None:
            return value
        local = value.replace(tzinfo=PACIFIC)
        if local.utcoffset() != local.replace(fold=1).utcoffset():
            raise ValueError("Choose a Pacific time outside the daylight-saving transition hour.")
        return local


class NewEvent(EventFields):
    """Accept core event fields and initial content in one create request."""

    content: EventContentFields = Field(default_factory=EventContentFields)


class ManagedEvent(EventSummary):
    """Return the core event fields and the content managed by this editor."""

    content: ManagedEventContent


class ManagedEventPage(BaseModel):
    """Return one page of event summaries and the neighboring ID cursors."""

    events: list[EventSummary]
    next_after: int | None
    previous_before: int | None


class ManagedTicketType(TicketType):
    """Show the event's ticket limits alongside its current availability."""

    capacity: int


class TicketTypeFields(BaseModel):
    """Validate ticket names, prices, and seat limits for PostgreSQL."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=160)
    price: Decimal = Field(ge=0, max_digits=10, decimal_places=2)
    capacity: int = Field(ge=0, le=MAX_DATABASE_ID)


def _find_event(conn, event_id: int):
    """Read the same event summary the public Browse page uses."""
    return conn.execute(EVENT_SUMMARY_SQL + " WHERE events.id = %s", (event_id,)).fetchone()


def _invalidate_saved_event(request: Request, event_id: int) -> None:
    """Clear cached details after saving without failing a committed edit."""
    try:
        invalidate_event(request.app.state.redis, event_id)
    except RedisError:
        logger.warning("Could not invalidate event %s cache after admin save", event_id, exc_info=True)


def _discard_uncommitted_content(collection, document: dict) -> None:
    """Clean up only the MongoDB document this failed creation attempted to insert."""
    try:
        collection.delete_one({"_id": document["_id"], "eventId": document["eventId"]})
    except PyMongoError:
        logger.exception("Could not clean up content for uncommitted event %s", document["eventId"])


@router.get("", response_model=ManagedEventPage)
def list_managed_events(
    request: Request,
    response: Response,
    _admin: AdminUser,
    q: Annotated[str, Query(max_length=160)] = "",
    after: Annotated[int | None, Query(ge=1, le=MAX_DATABASE_ID)] = None,
    before: Annotated[int | None, Query(ge=1, le=MAX_DATABASE_ID)] = None,
):
    """Find events by title and page in either direction using event IDs."""
    response.headers["Cache-Control"] = "no-store"
    q = q.strip()
    if len(q) == 1:
        raise HTTPException(status_code=422, detail="Enter at least two characters to search by name.")
    if after is not None and before is not None:
        raise HTTPException(status_code=422, detail="Choose one page direction at a time.")

    conditions = ["TRUE"]
    params = {"page_limit": EVENT_PAGE_SIZE + 1}
    if q:
        # Treat SQL pattern characters as literal parts of the event name.
        title = q.replace("!", "!!").replace("%", "!%").replace("_", "!_")
        conditions.append("events.title ILIKE %(title)s ESCAPE '!'")
        params["title"] = f"%{title}%"
    title_where = " WHERE " + " AND ".join(conditions)
    if after is not None:
        conditions.append("events.id < %(after)s")
        params["after"] = after
    if before is not None:
        conditions.append("events.id > %(before)s")
        params["before"] = before
    where = " WHERE " + " AND ".join(conditions)
    order = "ASC" if before is not None else "DESC"

    with request.app.state.postgres.connection() as conn:
        rows = conn.execute(
            EVENT_SUMMARY_SQL + where + f" ORDER BY events.id {order} LIMIT %(page_limit)s", params
        ).fetchall()
        events = rows[:EVENT_PAGE_SIZE]
        more = len(rows) > EVENT_PAGE_SIZE
        has_previous = has_next = False
        if events and before is not None:
            events.reverse()
            has_previous = more
            has_next = conn.execute(
                "SELECT 1 FROM events" + title_where + " AND events.id < %(edge)s LIMIT 1",
                {**params, "edge": events[-1]["id"]},
            ).fetchone() is not None
        elif events:
            has_next = more
            if after is not None:
                has_previous = conn.execute(
                    "SELECT 1 FROM events" + title_where + " AND events.id > %(edge)s LIMIT 1",
                    {**params, "edge": events[0]["id"]},
                ).fetchone() is not None
    return {
        "events": events,
        "next_after": events[-1]["id"] if has_next else None,
        "previous_before": events[0]["id"] if has_previous else None,
    }


@router.get("/{event_id}/ticket-types", response_model=list[ManagedTicketType])
def list_managed_ticket_types(event_id: EventId, request: Request, response: Response, _admin: AdminUser):
    """Read stock and prices for one event without recording a public view."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        if _find_event(conn, event_id) is None:
            raise HTTPException(status_code=404, detail="Event not found.")
        return conn.execute(
            """
            SELECT id, name, price, capacity, quantity_remaining
            FROM ticket_types WHERE event_id = %s ORDER BY price, id
            """,
            (event_id,),
        ).fetchall()


@router.post("/{event_id}/ticket-types", status_code=201, response_model=ManagedTicketType)
def create_ticket_type(
    event_id: EventId, data: TicketTypeFields, request: Request, response: Response, _admin: AdminUser
):
    """Add a ticket type with its full capacity available."""
    response.headers["Cache-Control"] = "no-store"
    try:
        with request.app.state.postgres.connection() as conn, conn.transaction():
            ticket = conn.execute(
                """
                INSERT INTO ticket_types (event_id, name, price, capacity, quantity_remaining)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, name, price, capacity, quantity_remaining
                """,
                (event_id, data.name, data.price, data.capacity, data.capacity),
            ).fetchone()
    except ForeignKeyViolation as exc:
        raise HTTPException(status_code=404, detail="Event not found.") from exc
    except UniqueViolation as exc:
        if exc.diag.constraint_name != "ticket_types_event_id_name_key":
            raise
        raise HTTPException(status_code=409, detail="This event already has a ticket type with that name.") from exc
    _invalidate_saved_event(request, event_id)
    return ticket


@router.put("/{event_id}/ticket-types/{ticket_type_id}", response_model=ManagedTicketType)
def save_ticket_type(
    event_id: EventId,
    ticket_type_id: TicketTypeId,
    data: TicketTypeFields,
    request: Request,
    response: Response,
    _admin: AdminUser,
):
    """Update price and capacity while preserving the number of tickets sold."""
    response.headers["Cache-Control"] = "no-store"
    try:
        with request.app.state.postgres.connection() as conn, conn.transaction():
            # Checkout locks the same row before selling tickets.
            current = conn.execute(
                """
                SELECT capacity, quantity_remaining
                FROM ticket_types
                WHERE event_id = %s AND id = %s
                FOR UPDATE
                """,
                (event_id, ticket_type_id),
            ).fetchone()
            if current is None:
                raise HTTPException(status_code=404, detail="Ticket type not found for this event.")
            sold = current["capacity"] - current["quantity_remaining"]
            if data.capacity < sold:
                raise HTTPException(status_code=409, detail=f"Capacity must be at least {sold}, the number already sold.")
            ticket = conn.execute(
                """
                UPDATE ticket_types
                SET name = %s, price = %s, capacity = %s, quantity_remaining = %s
                WHERE id = %s
                RETURNING id, name, price, capacity, quantity_remaining
                """,
                (data.name, data.price, data.capacity, data.capacity - sold, ticket_type_id),
            ).fetchone()
    except UniqueViolation as exc:
        if exc.diag.constraint_name != "ticket_types_event_id_name_key":
            raise
        raise HTTPException(status_code=409, detail="This event already has a ticket type with that name.") from exc
    _invalidate_saved_event(request, event_id)
    return ticket


@router.get("/{event_id}", response_model=ManagedEvent)
def get_managed_event(event_id: EventId, request: Request, response: Response, _admin: AdminUser):
    """Read editable fields directly from the two databases."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        event = _find_event(conn, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found.")
    try:
        content = request.app.state.event_content.find_one(
            {"eventId": event_id}, EDITABLE_CONTENT_PROJECTION
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Event content is temporarily unavailable.") from exc
    return {**event, "content": content or {}}


@router.post("", status_code=201, response_model=ManagedEvent)
def create_event(data: NewEvent, request: Request, response: Response, _admin: AdminUser):
    """Create a PostgreSQL event and a MongoDB document with the same event ID."""
    response.headers["Cache-Control"] = "no-store"
    pool = request.app.state.postgres
    collection = request.app.state.event_content
    content = data.content.model_dump(exclude={"attributes"}, exclude_unset=True)
    if data.content.attributes:
        stored_attributes = category_attributes(request, data.category, data.content.attributes)
        # Insert uses nested documents, while updates use individual field paths.
        for path, value in stored_attributes.items():
            group, category, key = path.split(".")
            content.setdefault(group, {}).setdefault(category, {})[key] = value
    document = None
    try:
        with pool.connection() as conn, conn.transaction():
            row = conn.execute(
                """
                INSERT INTO events (title, category, venue_id, starts_at)
                VALUES (%s, %s, %s, %s)
                RETURNING id
                """,
                (data.title, data.category, data.venue_id, data.starts_at),
            ).fetchone()
            event = _find_event(conn, row["id"])
            document = {
                "_id": ObjectId(), "eventId": row["id"],
                **content, "reviews": [],
            }
            collection.insert_one(document)
    except ForeignKeyViolation as exc:
        raise HTTPException(status_code=422, detail="Choose an existing venue.") from exc
    except PyMongoError as exc:
        logger.exception("Could not initialize event content")
        if document is not None:
            _discard_uncommitted_content(collection, document)
        raise HTTPException(status_code=503, detail="Could not create event content. The event was not saved.") from exc
    except PostgresError as exc:
        logger.exception("Could not confirm event creation in PostgreSQL")
        if document is not None:
            # Confirm the commit outcome before removing content written to MongoDB.
            try:
                with pool.connection() as conn:
                    committed = _find_event(conn, document["eventId"])
            except PostgresError:
                logger.exception("Could not check the commit for event %s", document["eventId"])
            else:
                if committed is not None:
                    return {**committed, "content": content}
                _discard_uncommitted_content(collection, document)
        raise HTTPException(
            status_code=503, detail="Could not confirm event creation. Refresh the event list before retrying."
        ) from exc
    return {**event, "content": content}


@router.put("/{event_id}", response_model=EventSummary)
def save_event_details(
    event_id: EventId, data: EventFields, request: Request, response: Response, _admin: AdminUser
):
    """Edit PostgreSQL event fields and refresh the detail cache."""
    response.headers["Cache-Control"] = "no-store"
    try:
        with request.app.state.postgres.connection() as conn, conn.transaction():
            updated = conn.execute(
                """
                UPDATE events SET title = %s, category = %s, venue_id = %s, starts_at = %s
                WHERE id = %s
                """,
                (data.title, data.category, data.venue_id, data.starts_at, event_id),
            )
            if updated.rowcount == 0:
                raise HTTPException(status_code=404, detail="Event not found.")
            event = _find_event(conn, event_id)
    except CheckViolation as exc:
        if exc.diag.constraint_name == "event_start_locked":
            raise HTTPException(status_code=409, detail=exc.diag.message_primary) from exc
        if exc.diag.constraint_name == "event_future_start_required":
            raise HTTPException(status_code=422, detail=exc.diag.message_primary) from exc
        raise
    except ForeignKeyViolation as exc:
        raise HTTPException(status_code=422, detail="Choose an existing venue.") from exc
    _invalidate_saved_event(request, event_id)
    return event


@router.put("/{event_id}/content", response_model=ManagedEventContent)
def save_event_content(
    event_id: EventId, data: EventContentFields, request: Request, response: Response, _admin: AdminUser
):
    """Update supplied public fields and preserve every omitted content field."""
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.postgres.connection() as conn:
        event = _find_event(conn, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found.")
    changes = data.model_dump(exclude={"attributes"}, exclude_unset=True)
    changes.update(category_attributes(request, event["category"], data.attributes))
    try:
        content = request.app.state.event_content.find_one_and_update(
            {"eventId": event_id},
            {"$set": changes, "$setOnInsert": {"reviews": []}},
            projection=EDITABLE_CONTENT_PROJECTION,
            return_document=ReturnDocument.AFTER,
            upsert=True,
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Could not save event content. Try again.") from exc
    _invalidate_saved_event(request, event_id)
    return content
