# Event Ticketing Database Project

This project uses PostgreSQL, MongoDB, and Redis to support an event ticketing service. PostgreSQL owns events, inventory, orders, and payments. MongoDB stores event-specific content and reviews. Redis provides the cache and trending data for the application.

## Start the local databases

While Docker Desktop is running, open terminal in the repo and run:

```sh
docker compose up -d --wait
docker compose ps
```

On a fresh start, PostgreSQL and MongoDB apply the numbered migration files in their `init` directories in order. PostgreSQL 17, MongoDB 8.0, and Redis 7.4 are configured in `compose.yaml`. The published ports listen on localhost.

| Service | Local connection |
| --- | --- |
| PostgreSQL | `postgresql://ticketing:ticketing_dev@127.0.0.1:15432/ticketing` |
| MongoDB | `mongodb://127.0.0.1:27017/ticketing` |
| Redis | `redis://127.0.0.1:6379/0` |

If a port is in use, set `POSTGRES_PORT`, `MONGO_PORT`, or `REDIS_PORT` in your shell before starting Compose and use that port in the connection URL. When the API joins the Compose stack, it can use the service hostnames `postgres`, `mongo`, and `redis` with their standard container ports.

## Shared event IDs

PostgreSQL assigns event and user IDs. MongoDB uses the same numeric IDs in `event_content.eventId` and `reviews.userId`. Redis event detail keys use `event:<id>`, and the `events:trending` sorted set uses members in the same `event:<id>` format.

| Event ID | Event | Category |
| --- | --- | --- |
| `105` | AI and Data Science Conference | Conference |
| `106` | Open Source and Cloud Conference | Conference |
| `205` | Valley Sound Live | Concert |
| `206` | Jazz in the Park | Concert |

Seed users have IDs `201` through `204`. Use IDs below `1000` for shared fixtures. PostgreSQL generates IDs starting at `1000` for ordinary inserts. If you add a shared event fixture, add it to both seed files with the same ID. Keep the event title in the relational seed and the flexible content in the MongoDB seed.

The fixtures include two events at one venue, repeat customers, orders spanning three months, and an event with no sales or reviews. The relational seed records one simulated payment per order and derives starting inventory from the order items. Ticket and payment amounts are in USD.

## Verify the seed data

```sh
docker compose exec -T postgres psql -U ticketing -d ticketing -c "SELECT id, title FROM events ORDER BY id;"
docker compose exec -T mongo mongosh --quiet ticketing --eval "db.event_content.distinct('eventId').sort((a, b) => a - b)"
docker compose exec -T redis redis-cli ping
```

PostgreSQL and MongoDB should both show event IDs `105`, `106`, `205`, and `206`. Redis should return `PONG`. The application will populate Redis through event views.

## Rebuild the demo data

The numbered initialization files run when the database volumes are empty. To rerun them after changing the schema or fixtures, or to return to the original data after testing, reset your local Compose stack. This deletes any local orders, reviews, and Redis data you added since startup.

```sh
docker compose down --volumes
docker compose up -d --wait
```

Use `docker compose stop` to shut down the databases and keep your local data.
