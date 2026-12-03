from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, StringConstraints, model_validator
from pymongo.errors import PyMongoError

from .event_data import EVENT_SUMMARY_SQL, MAX_DATABASE_ID
from .models import EventSummary

router = APIRouter()
FilterText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Age = Annotated[int, Field(ge=0, le=120)]
Rating = Annotated[int, Field(ge=1, le=5)]


class EventFilters(BaseModel):
    """Describe the filters the public event list can apply together."""

    venue_id: int | None = Field(default=None, ge=1, le=MAX_DATABASE_ID)
    tag: FilterText | None = None
    genre: FilterText | None = None
    tag_or_genre: bool = False
    speaker: FilterText | None = None
    speaker_organization: FilterText | None = None
    speaker_topic: FilterText | None = None
    rating: Rating | None = None
    age: Age | None = None

    @model_validator(mode="after")
    def require_speaker_pair(self):
        """Apply the nested speaker search only with both inputs."""
        if (self.speaker_organization is None) != (self.speaker_topic is None):
            raise ValueError("Enter both a speaker organization and a topic.")
        return self


class ScheduleEntry(BaseModel):
    """Return the public fields of a projected schedule entry."""

    time: str = ""
    session: str = ""
    room: str = ""


def content_criteria(filters: EventFilters) -> dict:
    """Translate content filters into a single MongoDB query."""
    criteria = {}
    if filters.tag and filters.genre and filters.tag_or_genre:
        criteria["$or"] = [{"tags": filters.tag}, {"genres": filters.genre}]
    else:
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
    return criteria


def query_events(request: Request, filters: EventFilters):
    """Project matching MongoDB IDs and fetch their SQL summaries in date order."""
    conditions = []
    params = []
    criteria = content_criteria(filters)
    if criteria:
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
    where = " WHERE " + " AND ".join(conditions) if conditions else ""
    with request.app.state.postgres.connection() as conn:
        return conn.execute(EVENT_SUMMARY_SQL + where + " ORDER BY events.starts_at, events.id", params).fetchall()


def list_content_values(request: Request, field: str) -> list[str]:
    """Return the selectable string values in one event content field."""
    try:
        values = request.app.state.event_content.distinct(field)
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Filter options are temporarily unavailable.") from exc
    return sorted(
        (value for value in values if isinstance(value, str) and value.strip()),
        key=str.casefold,
    )


@router.get("/events", response_model=list[EventSummary])
def list_events(request: Request, filters: Annotated[EventFilters, Query()]):
    """List events with the selected SQL venue and MongoDB content filters."""
    return query_events(request, filters)


@router.get("/tags", response_model=list[str])
def list_tags(request: Request):
    """List available tags for Browse."""
    return list_content_values(request, "tags")


@router.get("/speakers", response_model=list[str])
def list_speakers(request: Request):
    """List available speaker names for Browse."""
    return list_content_values(request, "speakers.name")


@router.get("/genres", response_model=list[str])
def list_genres(request: Request):
    """List available concert genres for Browse."""
    return list_content_values(request, "genres")


@router.get("/events/by-tag", response_model=list[EventSummary])
def find_events_by_tag(request: Request, tag: Annotated[FilterText, Query()]):
    """Find events containing the supplied tag."""
    return query_events(request, EventFilters(tag=tag))


@router.get("/events/by-speaker", response_model=list[EventSummary])
def find_events_by_speaker(request: Request, speaker: Annotated[FilterText, Query()]):
    """Find events with the supplied speaker name."""
    return query_events(request, EventFilters(speaker=speaker))


@router.get("/events/highly-rated", response_model=list[EventSummary])
def find_highly_rated_events(request: Request, rating: Annotated[Rating, Query()]):
    """Find events with at least one review meeting the rating threshold."""
    return query_events(request, EventFilters(rating=rating))


@router.get("/events/by-genre", response_model=list[EventSummary])
def find_events_by_genre(request: Request, genre: Annotated[FilterText, Query()]):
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
