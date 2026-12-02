from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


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

# Ticket purchase (6)
class PurchaseRequest(BaseModel):
    """Accept a ticket type and quantity for a customer purchase."""

    model_config = ConfigDict(extra="forbid")

    ticket_type_id: int = Field(gt=0)
    quantity: int = Field(gt=0, le=10)
    simulate_payment_failure: bool = False


# View orders (7)
class OrderItemDetails(BaseModel):
    """Describe tickets included in a customer's order."""

    event_title: str
    ticket_name: str
    quantity: int
    unit_price: Decimal


class CustomerOrder(BaseModel):
    """Describe a customer's order and its purchased tickets."""

    id: int
    created_at: datetime
    items: list[OrderItemDetails]
    total: Decimal


# Event reviews (8)
class ReviewRequest(BaseModel):
    """Accept a customer's event rating and comment."""

    model_config = ConfigDict(extra="forbid")

    rating: int = Field(ge=1, le=5)
    comment: str = Field(min_length=1, max_length=1000)


class ReviewDetails(BaseModel):
    """Describe a submitted event review."""

    id: int
    customer_name: str
    rating: int
    comment: str
    created_at: datetime