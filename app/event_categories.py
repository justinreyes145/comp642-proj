import re
from hashlib import sha256
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints
from pymongo.errors import DuplicateKeyError, PyMongoError

from .auth import AdminUser

router = APIRouter()
CategoryName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
AttributeText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
AttributeValue = AttributeText | StrictBool | None
CATEGORY_MATCH_SQL = "lower(btrim(events.category)) = lower(%s)"


class NewCategoryField(BaseModel):
    """Describe a searchable field when defining a new category."""

    model_config = ConfigDict(extra="forbid")

    label: CategoryName
    type: Literal["text", "boolean"]


class CategoryField(NewCategoryField):
    """Give a field a stable key for storage and filtering."""

    key: str


class NewCategory(BaseModel):
    """Accept a new category and its initial field definitions."""

    model_config = ConfigDict(extra="forbid")

    name: CategoryName
    fields: list[NewCategoryField] = Field(default_factory=list, max_length=8)


class EventCategory(BaseModel):
    """Return the details the event editor and Browse need for a category."""

    key: str
    name: str
    content_fields: list[str] = Field(default_factory=list)
    fields: list[CategoryField] = Field(default_factory=list)
    storage_key: str | None = None


def category_definition(request: Request, category: str) -> EventCategory | None:
    """Read field definitions using the same normalized category as PostgreSQL."""
    try:
        doc = request.app.state.event_categories.find_one({"_id": category.strip().lower()})
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Event categories are temporarily unavailable.") from exc
    if doc is None:
        return None
    return EventCategory(key=doc["_id"], **doc)


def category_attributes(request: Request, category: str, attributes: dict[str, AttributeValue]):
    """Validate event values against the category and return safe storage paths."""
    if not attributes:
        return {}
    definition = category_definition(request, category)
    fields = {field.key: field for field in definition.fields} if definition else {}
    paths = {}
    for key, value in attributes.items():
        field = fields.get(key)
        if field is None:
            raise HTTPException(status_code=422, detail="This field is unavailable for the event category.")
        expected = bool if field.type == "boolean" else str
        if value is not None and not isinstance(value, expected):
            raise HTTPException(status_code=422, detail=f"{field.label} requires a {field.type} value.")
        paths[f"categoryData.{definition.storage_key}.{key}"] = value
    return paths


@router.get("/event-category-definitions", response_model=list[EventCategory])
def list_category_definitions(request: Request, response: Response):
    """Publish category controls, including categories that have no events yet."""
    response.headers["Cache-Control"] = "no-store"
    try:
        return [EventCategory(key=doc["_id"], **doc) for doc in request.app.state.event_categories.find().sort("name")]
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Event categories are temporarily unavailable.") from exc


@router.post("/admin/event-categories", status_code=201, response_model=EventCategory)
def create_category(data: NewCategory, request: Request, _admin: AdminUser):
    """Create a new definition without editing an existing category."""
    key = data.name.lower()
    with request.app.state.postgres.connection() as conn:
        exists = conn.execute("SELECT 1 FROM events WHERE " + CATEGORY_MATCH_SQL + " LIMIT 1", (key,)).fetchone()
    if exists:
        raise HTTPException(status_code=409, detail="That event category already exists.")

    fields = []
    keys = set()
    for index, field in enumerate(data.fields, 1):
        field_key = re.sub(r"[^a-z0-9]+", "_", field.label.lower()).strip("_") or f"field_{index}"
        if field_key in keys:
            raise HTTPException(status_code=422, detail="Use a different label for each field.")
        keys.add(field_key)
        fields.append(CategoryField(key=field_key, **field.model_dump()))
    definition = EventCategory(
        key=key, name=data.name, fields=fields, storage_key=sha256(key.encode()).hexdigest()
    )
    try:
        request.app.state.event_categories.insert_one(
            {"_id": key, **definition.model_dump(exclude={"key"})}
        )
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="That event category already exists.") from exc
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail="Could not create the event category.") from exc
    return definition
