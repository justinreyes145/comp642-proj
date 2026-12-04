# Ticket Console - Event Ticketing Database Project

Members: Justin Reyes, Diego Arteaga

This project uses PostgreSQL, MongoDB, and Redis to support an event ticketing service. PostgreSQL owns accounts, events, inventory, orders, and payments. MongoDB stores event-specific content and reviews. Redis stores sessions, cached event details, and trending data.

Use the [feature checklist](docs/FEATURE_CHECKLIST.md) to see which parts of the outline are complete and pick the next item to work on.

## Run locally

While Docker Desktop is running, open terminal in the repo and run:

```sh
docker compose up -d --build --wait
docker compose ps
```

Open [the ticketing app](http://127.0.0.1:8000/) to browse and filter events. The [REST API docs](http://127.0.0.1:8000/docs) are available in the same app. Set `APP_PORT` before starting Compose if the default port is in use and open the corresponding localhost URL.

On fresh volumes, PostgreSQL and MongoDB run the numbered initialization files in their `init` directories. PostgreSQL 17, MongoDB 8.0, and Redis 7.4 are configured in `compose.yaml`. The published ports listen on localhost.

The `postgres-migrate` and `mongo-migrate` services apply migrations and load sample data before the app starts. Running `docker compose up -d --build --wait` applies them to existing volumes and preserves existing categories, event content, reviews, and orders. Seeded orders consume stock only when inserted. The app then creates the local admin if the account is absent.

| Service | Local connection |
| --- | --- |
| PostgreSQL | `postgresql://ticketing:ticketing_dev@127.0.0.1:15432/ticketing` |
| MongoDB | `mongodb://127.0.0.1:27017/ticketing` |
| Redis | `redis://127.0.0.1:6379/0` |

If a database port is in use, set `POSTGRES_PORT`, `MONGO_PORT`, or `REDIS_PORT` in your shell before starting Compose and use that port in the connection URL. The API uses the service hostnames `postgres`, `mongo`, and `redis` with their standard container ports.

The API connects to PostgreSQL as `ticketing_app`. That service login reads orders and runs the `purchase_tickets` function to record a sale. Migrations and the PostgreSQL connection listed above use the database owner.

## Accounts and permissions

Customers can register with an email and a password of at least eight characters. The same sign-in form serves both roles. Customers can access **My Orders**, and admins can access **Events** and **Reports**. The local admin signs in with `admin@example.test` and `TicketingAdmin2026!`.

PostgreSQL stores the role and an Argon2 password hash. The browser receives an HTTP-only session cookie, and Redis sessions expire after eight hours.

### Local test customers

| Email | Password | Customer | Seeded orders |
| --- | --- | --- | ---: |
| `a@demo.test` | `demo1234` | Ava Chen | 8 |
| `b@demo.test` | `demo1234` | Ben Ortiz | 4 |
| `m@demo.test` | `demo1234` | Mia Park | 3 |
| `n@demo.test` | `demo1234` | Noah Reed | 2 |
| `z@demo.test` | `demo1234` | Zoe Diaz | 0 |

The account API is under `/auth`. Future customer routes can use `CurrentUser` from `app.auth` to get the signed-in account. Admin page and API routes can depend on `AdminUser`, which checks the role in PostgreSQL and returns `403` for signed-in customers.

## Event management

The admin **Events** page supports partial title search and pagination. The editor manages event details, public content, and ticket types. **Reports** shows inventory, sales, revenue, and top customers.

An admin can move an upcoming event to another future start time. Once an event starts, its scheduled start is locked. A PostgreSQL trigger enforces both rules for start-time updates. Use **New event** with a new date to schedule another occurrence of the same event.

Ticket capacity includes tickets already sold. For example, if 2 tickets have sold, setting capacity to 5 leaves 3 available. Existing orders keep their recorded unit prices.

## Browse and caching

PostgreSQL handles venue and category searches. MongoDB handles event content filters such as tags, ratings, and speaker attributes. The category definition determines which additional filters Browse shows. The event details page loads a projection of the schedule when one is available.

`GET /events/{id}` combines PostgreSQL and MongoDB data and caches it in Redis for 60 seconds. It reports `X-Event-Cache: MISS` for a database load and `X-Event-Cache: HIT` for a cached response. Each detail request adds one view to the Trending ranking. Purchases, reviews, and admin edits invalidate cached details after a successful write.

### Run the Redis latency experiment

Run `python experiments/run_benchmark.py` from the repository root with Docker Desktop running. The runner starts an isolated Compose project, checks the same event with both cache settings, and prints the comparison. It saves the [results](experiments/results.md) and [raw timings](experiments/samples.csv) before it exits. Each successful run replaces both files.

The runner sets `EVENT_DETAIL_CACHE_ENABLED=0` for the baseline. In this mode, event details come from PostgreSQL and MongoDB and the response reports `X-Event-Cache: BYPASS`. The app still records Trending views. Caching is enabled by default.

## Checkout

`POST /purchases` accepts one ticket type, a quantity, and the `expected_unit_price` displayed to the customer. If the price or stock has changed, the API responds with the current values. Setting `simulate_payment_failure` exercises transaction rollback.

Ticket sales close at the scheduled start. PostgreSQL checks the cutoff after locking the ticket and event rows, then handles the order, simulated payment, and stock change together. The event details show **Ticket sales are closed for this event** when the cutoff passes.

## MongoDB event content

PostgreSQL stores each event's assigned category. MongoDB stores category definitions in `event_categories` and custom field values in `event_content.categoryData`, grouped by each definition's `storage_key`. Admins can define optional text or yes/no fields when creating a category. The event editor, Browse filters, and event details use those definitions. Text filter choices come from values saved on events in the selected category.

Changes to existing definitions are database maintenance. Renaming a category also requires updating its assignments in PostgreSQL.

Browse uses MongoDB `find()` to project matching event IDs and PostgreSQL to filter and return their summaries. Multiple content filters use `$and`. A speaker organization and topic must match within the same speaker document via `$elemMatch`.

### Verify MongoDB operations

Open the local MongoDB shell with `docker compose exec mongo mongosh --quiet ticketing`. The following smoke test inserts, updates, reads, and deletes a temporary document with a reserved negative event ID.

```javascript
{
    const {insertedId} = db.event_content.insertOne({eventId: -1, description: "Disposable MongoDB example"});
    try {
        printjson(db.event_content.updateOne({_id: insertedId}, {$set: {tags: ["Smoke test"]}}));
        printjson(db.event_content.findOne({_id: insertedId}, {_id: 0, eventId: 1, description: 1, tags: 1}));
    } finally {
        printjson(db.event_content.deleteOne({_id: insertedId, eventId: -1}));
    }
}
```

Run `db.event_content.getIndexes()` to inspect the unique `eventId_1` index. The winning plan for `db.event_content.find({eventId: 105}, {_id: 0, eventId: 1}).explain("executionStats")` uses that index.

## Shared event IDs

PostgreSQL assigns event and user IDs. MongoDB uses the same numeric IDs in `event_content.eventId` and `reviews.userId`. Redis event detail keys use `event:<id>`, and the `events:trending` sorted set uses members in the same `event:<id>` format.

| Event ID | Event | Category |
| --- | --- | --- |
| `105` | AI and Data Science Conference | Conference |
| `106` | Open Source and Cloud Conference | Conference |
| `205` | Valley Sound Live | Concert |
| `206` | Jazz in the Park | Concert |
| `305` | Valley Soccer Cup | Sporting event |
| `405` | Campus Discovery Day | University event |
| `505` | Intro to Printmaking | Workshop |
| `605` | Neighborhood Garden Day | Community event |

The original historical users have IDs `201` through `204`. Local test customers use IDs `211` through `215`, and their seed orders use `101` through `117`. Use IDs below `1000` for shared fixtures. PostgreSQL generates IDs starting at `1000` for ordinary inserts. When adding an event fixture through migrations, use the same event ID in both databases. Store the title and category in PostgreSQL and the flexible event content in MongoDB.

The fixtures include two events at one venue, repeat customers, orders spanning four months, and an event with no sales or reviews. Each seeded order buys one ticket type and records one simulated payment, including zero-dollar bookings. The seed adjusts stock for the purchased quantities. Ticket and payment amounts are in USD.

## Verify the seed data

```sh
docker compose exec -T postgres psql -U ticketing -d ticketing -c "SELECT id, title FROM events ORDER BY id;"
docker compose exec -T mongo mongosh --quiet ticketing --eval "db.event_content.distinct('eventId').sort((a, b) => a - b)"
docker compose exec -T redis redis-cli ping
```

PostgreSQL and MongoDB should both show the eight fixture IDs above, plus any events added through the app. Redis should return `PONG`. The application will populate Redis through event views.

## Reset local data

The numbered initialization files run when the database volumes are empty. To rerun them after changing the schema or fixtures, or to return to the original data after testing, reset your local Compose stack. This deletes any local orders, reviews, and Redis data you added since startup.

```sh
docker compose down --volumes
docker compose up -d --wait
```

Use `docker compose stop` to shut down the databases and keep your local data.
