from redis import Redis

MAX_DATABASE_ID = 2_147_483_647
EVENT_SUMMARY_SQL = """
    SELECT events.id, events.title, events.category, events.starts_at,
           json_build_object('id', venues.id, 'name', venues.name, 'city', venues.city) AS venue
    FROM events
    JOIN venues ON venues.id = events.venue_id
"""


def invalidate_event(redis: Redis, event_id: int) -> None:
    """Clear cached event details while preserving its trending score."""
    redis.delete(f"event:{event_id}")
