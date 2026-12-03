from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .event_categories import AttributeValue

ContentValue = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
ContentList = Annotated[list[ContentValue], Field(max_length=20)]


class EventSpeaker(BaseModel):
    """Validate one searchable speaker and their topics."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="allow")

    name: ContentValue
    organization: str = Field(default="", max_length=100)
    topics: ContentList = Field(default_factory=list)


class ScheduleEntry(BaseModel):
    """Describe one program item shared across event categories."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="allow")

    time: str = Field(default="", max_length=40)
    session: str = Field(default="", max_length=160)
    room: str = Field(default="", max_length=100)


class EventContentFields(BaseModel):
    """Validate shared and optional category-specific content."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    description: str = Field(default="", max_length=4000)
    tags: ContentList = Field(default_factory=list)
    ageRestriction: int | None = Field(default=None, ge=0, le=120)
    schedule: list[ScheduleEntry] = Field(default_factory=list, max_length=40)
    genres: ContentList = Field(default_factory=list)
    performers: ContentList = Field(default_factory=list)
    speakers: list[EventSpeaker] = Field(default_factory=list, max_length=30)
    sport: ContentValue | None = None
    teams: ContentList = Field(default_factory=list)
    skillLevel: ContentValue | None = None
    equipmentProvided: bool | None = None
    hostOrganization: ContentValue | None = None
    audience: ContentList = Field(default_factory=list)
    attributes: dict[str, AttributeValue] = Field(default_factory=dict)


class ManagedEventContent(EventContentFields):
    """Return event values for every category previously assigned to an event."""

    categoryData: dict[str, dict[str, AttributeValue]] = Field(default_factory=dict)


EDITABLE_CONTENT_PROJECTION = {
    "_id": 0,
    **dict.fromkeys(ManagedEventContent.model_fields.keys() - {"attributes"}, 1),
}
