from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, model_validator
from pymongo.errors import PyMongoError

from .event_categories import CATEGORY_MATCH_SQL, category_definition
from .event_content import ContentValue, ScheduleEntry
from .event_data import EVENT_SUMMARY_SQL, MAX_DATABASE_ID
from .models import EventSummary

router = APIRouter()
Age = Annotated[int, Field(ge=0, le=120)]
Rating = Annotated[int, Field(ge=1, le=5)]
CategoryQuery = Annotated[ContentValue | None, Query()]
ExtraFacet = Literal["performer", "sport", "team", "skill_level", "host_organization", "audience"]
EXTRA_FACETS = {
    "performer": "performers",
    "sport": "sport",
    "team": "teams",
    "skill_level": "skillLevel",
    "host_organization": "hostOrganization",
    "audience": "audience",
}


class EventFilters(BaseModel):
    """Describe the filters the public event list can apply together."""

    venue_id: int | None = Field(default=None, ge=1, le=MAX_DATABASE_ID)
    category: ContentValue | None = None
    tag: ContentValue | None = None
    genre: ContentValue | None = None
    speaker: ContentValue | None = None
    speaker_organization: ContentValue | None = None
    speaker_topic: ContentValue | None = None
    rating: Rating | None = None
    age: Age | None = None
    performer: ContentValue | None = None
    sport: ContentValue | None = None
    team: ContentValue | None = None
    skill_level: ContentValue | None = None
    equipment_provided: bool | None = None
    host_organization: ContentValue | None = None
    audience: ContentValue | None = None
    attribute: list[str] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def require_speaker_pair(self):
        """Apply the nested speaker search only with both inputs."""
        if (self.speaker_organization is None) != (self.speaker_topic is None):
            raise ValueError("Enter both a speaker organization and a topic.")
        return self


def content_criteria(filters: EventFilters) -> dict:
    """Translate content filters into a single MongoDB query."""
    criteria = {}
    if filters.tag:
        criteria["tags"] = filters.tag
    if filters.genre:
        criteria["genres"] = filters.genre
    if filters.speaker_organization:
        speaker = {"organization": filters.speaker_organization, "topics": filters.speaker_topic}
        if filters.speaker:
            speaker["name"] = filters.speaker
        criteria["speakers"] = {"$elemMatch": speaker}
    elif filters.speaker:
        criteria["speakers.name"] = filters.speaker
    if filters.rating is not None:
        criteria["reviews.rating"] = {"$gte": filters.rating}
    if filters.age is not None:
        criteria["ageRestriction"] = {"$lte": filters.age}
    if filters.equipment_provided is not None:
        criteria["equipmentProvided"] = filters.equipment_provided
    for name, field in EXTRA_FACETS.items():
        value = getattr(filters, name)
        if value is not None:
            criteria[field] = value
    return criteria


def attribute_criteria(request: Request, filters: EventFilters) -> dict:
    """Translate values for the selected category's custom fields into MongoDB predicates."""
    if not filters.attribute:
        return {}
    definition = category_definition(request, filters.category) if filters.category else None
    if definition is None:
        raise HTTPException(status_code=422, detail="Select a category for its custom filters.")
    fields = {field.key: field for field in definition.fields}
    criteria = {}
    for selection in filters.attribute:
        key, _, raw = selection.partition(":")
        value = raw.strip()
        path = f"categoryData.{definition.storage_key}.{key}"
        field = fields.get(key)
        if field is None or not value or len(value) > 100 or path in criteria:
            raise HTTPException(status_code=422, detail="Choose one valid value for each category field.")
        if field.type == "boolean":
            if value not in ("true", "false"):
                raise HTTPException(status_code=422, detail=f"Choose Yes or No for {field.label}.")
            criteria[path] = value == "true"
        else:
            criteria[path] = value
    return criteria


def query_events(request: Request, filters: EventFilters):
    """Project matching MongoDB IDs and fetch their SQL summaries in date order."""
    conditions = []
    params = []
    criteria = {**content_criteria(filters), **attribute_criteria(request, filters)}
    if criteria:
        if len(criteria) > 1:
            criteria = {"$and": [{field: value} for field, value in criteria.items()]}
        try:
            event_ids = [
                match["eventId"] for match in request.app.state.event_content.find(
                    criteria, {"_id": 0, "eventId": 1}
                )
                if isinstance(match.get("eventId"), int) and 1 <= match["eventId"] <= MAX_DATABASE_ID
            ]
        except PyMongoError as exc:
            raise HTTPException(status_code=503, detail="Event content filters are temporarily unavailable.") from exc
        if not event_ids:
            return []
        conditions.append("events.id = ANY(%s)")
        params.append(event_ids)
    if filters.venue_id is not None:
        conditions.append("events.venue_id = %s")
        params.append(filters.venue_id)
    if filters.category is not None:
        conditions.append(CATEGORY_MATCH_SQL)
        params.append(filters.category)
    where = " WHERE " + " AND ".join(conditions) if conditions else ""
    with request.app.state.postgres.connection() as conn:
        return conn.execute(EVENT_SUMMARY_SQL + where + " ORDER BY events.starts_at, events.id", params).fetchall()


def list_content_values(request: Request, field: str, category: str | None = None) -> list[str]:
    """Return distinct content values, optionally for events in a SQL category."""
    criteria = {}
    if category is not None:
        with request.app.state.postgres.connection() as conn:
            rows = conn.execute("SELECT id FROM events WHERE " + CATEGORY_MATCH_SQL, (category,)).fetchall()
        if not rows:
            return []
        criteria["eventId"] = {"$in": [row["id"] for row in rows]}
    try:
        values = request.app.state.event_content.distinct(field, criteria)
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Filter options are temporarily unavailable.") from exc
    return sorted(
        (value for value in values if isinstance(value, str) and value.strip()),
        key=str.casefold,
    )


@router.get("/events", response_model=list[EventSummary])
def list_events(request: Request, filters: Annotated[EventFilters, Query()]):
    """List events with the selected SQL category, venue, and MongoDB filters."""
    return query_events(request, filters)


@router.get("/event-categories", response_model=list[str])
def list_event_categories(request: Request):
    """List the category choices from PostgreSQL."""
    with request.app.state.postgres.connection() as conn:
        rows = conn.execute(
            "SELECT DISTINCT lower(btrim(category)) AS category FROM events "
            "WHERE btrim(category) <> '' ORDER BY category"
        ).fetchall()
    return [row["category"] for row in rows]


@router.get("/event-filter-options/{facet}", response_model=list[str])
def list_extra_filter_options(request: Request, facet: ExtraFacet, category: CategoryQuery = None):
    """List choices for one supported type-specific filter."""
    return list_content_values(request, EXTRA_FACETS[facet], category)


@router.get("/event-attribute-options/{field_key}", response_model=list[str])
def list_attribute_options(request: Request, field_key: str, category: Annotated[ContentValue, Query()]):
    """Return choices from the selected category's events for a defined text field."""
    definition = category_definition(request, category)
    if definition and any(field.key == field_key and field.type == "text" for field in definition.fields):
        return list_content_values(request, f"categoryData.{definition.storage_key}.{field_key}", category)
    raise HTTPException(status_code=404, detail="That category filter is unavailable.")


@router.get("/tags", response_model=list[str])
def list_tags(request: Request):
    """List available tags for Browse."""
    return list_content_values(request, "tags")


@router.get("/speakers", response_model=list[str])
def list_speakers(request: Request, category: CategoryQuery = None):
    """List available speaker names for Browse."""
    return list_content_values(request, "speakers.name", category)


@router.get("/genres", response_model=list[str])
def list_genres(request: Request, category: CategoryQuery = None):
    """List available concert genres for Browse."""
    return list_content_values(request, "genres", category)


@router.get("/events/by-tag", response_model=list[EventSummary])
def find_events_by_tag(request: Request, tag: Annotated[ContentValue, Query()]):
    """Find events containing the supplied tag."""
    return query_events(request, EventFilters(tag=tag))


@router.get("/events/by-speaker", response_model=list[EventSummary])
def find_events_by_speaker(request: Request, speaker: Annotated[ContentValue, Query()]):
    """Find events with the supplied speaker name."""
    return query_events(request, EventFilters(speaker=speaker))


@router.get("/events/highly-rated", response_model=list[EventSummary])
def find_highly_rated_events(request: Request, rating: Annotated[Rating, Query()]):
    """Find events with at least one review meeting the rating threshold."""
    return query_events(request, EventFilters(rating=rating))


@router.get("/events/by-genre", response_model=list[EventSummary])
def find_events_by_genre(request: Request, genre: Annotated[ContentValue, Query()]):
    """Find events with the supplied concert genre."""
    return query_events(request, EventFilters(genre=genre))


@router.get("/events/age-appropriate", response_model=list[EventSummary])
def find_age_appropriate_concerts(request: Request, age: Annotated[Age, Query()]):
    """Find concerts whose age restriction allows the visitor's age."""
    return query_events(request, EventFilters(age=age))


@router.get("/events/{event_id}/schedule", response_model=list[ScheduleEntry])
def event_schedule(request: Request, event_id: Annotated[int, Path(ge=1, le=MAX_DATABASE_ID)]):
    """Return only the schedule fields for an existing event."""
    with request.app.state.postgres.connection() as conn:
        exists = conn.execute("SELECT 1 FROM events WHERE id = %s", (event_id,)).fetchone()
    if not exists:
        raise HTTPException(status_code=404, detail="Event not found.")
    try:
        content = request.app.state.event_content.find_one(
            {"eventId": event_id},
            {"_id": 0, "schedule.time": 1, "schedule.session": 1, "schedule.room": 1},
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="The event schedule is temporarily unavailable.") from exc
    return content.get("schedule", []) if content else []
