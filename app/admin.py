from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from .auth import AdminUser

router = APIRouter(prefix="/admin", tags=["Admin"])


class InventoryRow(BaseModel):
    """Report capacity and remaining stock for one event ticket type."""

    event_title: str
    ticket_type: str
    capacity: int
    quantity_remaining: int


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
