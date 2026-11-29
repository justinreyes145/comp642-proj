from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel


class Venue(BaseModel):
    """Identify a venue and the city where it is located."""

    id: int
    name: str
    city: str


class EventSummary(BaseModel):
    """Describe the event fields shared by list and detail views."""

    id: int
    title: str
    category: str
    starts_at: datetime
    venue: Venue


class TicketType(BaseModel):
    """Hold the price and remaining inventory for one ticket type."""

    id: int
    name: str
    price: Decimal
    quantity_remaining: int


class EventDetails(EventSummary):
    """Extend an event summary with tickets and flexible MongoDB content."""

    ticket_types: list[TicketType]
    content: dict[str, Any]


class TrendingEvent(EventSummary):
    """Pair an event summary with its Redis view count."""

    views: int
