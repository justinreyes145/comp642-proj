# Ticket Console - Event Ticketing Database Project

Members: Justin Reyes, Diego Arteaga

This project uses PostgreSQL, MongoDB, and Redis to support an event ticketing service. PostgreSQL owns accounts, events, inventory, orders, and payments. MongoDB stores event-specific content and reviews. Redis stores sessions, cached event details, and trending data.

Use the [feature checklist](docs/FEATURE_CHECKLIST.md) to see which parts of the outline are complete and pick the next item to work on.

## Start the local demo

While Docker Desktop is running, open terminal in the repo and run:

```sh
docker compose up -d --build --wait
docker compose ps
```

Open [the ticketing app](http://127.0.0.1:8000/) to browse and filter events. The [REST API docs](http://127.0.0.1:8000/docs) are available in the same app. Set `APP_PORT` before starting Compose if the default port is in use and open the corresponding localhost URL.

On fresh volumes, PostgreSQL and MongoDB run the numbered initialization files in their `init` directories. PostgreSQL 17, MongoDB 8.0, and Redis 7.4 are configured in `compose.yaml`. The published ports listen on localhost.

The `postgres-migrate` and `mongo-migrate` services apply migrations and add demo fixtures before the app starts. Running `docker compose up -d --build --wait` applies them to existing volumes and preserves existing categories, event content, reviews, and orders. Demo orders consume stock only when inserted. The app then creates the demo admin if the account is absent.

| Service | Local connection |
| --- | --- |
| PostgreSQL | `postgresql://ticketing:ticketing_dev@127.0.0.1:15432/ticketing` |
| MongoDB | `mongodb://127.0.0.1:27017/ticketing` |
| Redis | `redis://127.0.0.1:6379/0` |

If a database port is in use, set `POSTGRES_PORT`, `MONGO_PORT`, or `REDIS_PORT` in your shell before starting Compose and use that port in the connection URL. The API uses the service hostnames `postgres`, `mongo`, and `redis` with their standard container ports.

## Sign in and verify the roles

1. Open **Sign in → Create a customer account**. Register with a new email address and a password of at least eight characters. After signing in, you return to **Browse**.
2. While signed in as a customer, open `/admin` to see the `403` response.
3. Sign out and use the same form with `admin@example.test` and `TicketingAdmin2026!`. This local demo account opens **Events** in the admin dashboard.

Opening **My Orders** while signed out takes you to sign-in. Signing in as a customer then opens your order history.

PostgreSQL stores the role and an Argon2 password hash. The browser receives an HTTP-only session cookie, and Redis sessions expire after eight hours.

### Demo customer accounts

Use these customer accounts for local testing. Open **My Orders** after signing in. The counts below apply to a fresh seed.

| Email | Password | Customer | Seeded orders | What to show |
| --- | --- | --- | ---: | --- |
| `a@demo.test` | `demo1234` | Ava Chen | 4 | Repeat purchases and orders with multiple ticket types |
| `b@demo.test` | `demo1234` | Ben Ortiz | 3 | Conference, concert, and sports purchases |
| `m@demo.test` | `demo1234` | Mia Park | 3 | Group bookings for conferences, workshops, and community events |
| `n@demo.test` | `demo1234` | Noah Reed | 2 | A paid concert order and a free campus visit |
| `z@demo.test` | `demo1234` | Zoe Diaz | 0 | Empty order history followed by a live checkout |

The account API is under `/auth`. Future customer routes can use `CurrentUser` from `app.auth` to get the signed-in account. Admin page and API routes can depend on `AdminUser`, which checks the role in PostgreSQL and returns `403` for signed-in customers.

On **Events**, search by any part of an event name or browse 20 events at a time. Select **Edit** to open an event's details, public content, and ticket inventory. **Back to events** restores the search and page. **Reports** opens the separate SQL report tabs.

In **Ticket types**, use **Add ticket type** or select **Edit** on an existing row. Capacity includes tickets already sold. For example, if 2 tickets have sold, setting capacity to 5 leaves 3 available. Existing orders keep their recorded unit prices.

## Browse events and check the cache

**Category** filters PostgreSQL's event list. The selected category's MongoDB definition controls which additional content filters Browse shows. For example, choose **Sporting event** to reveal **Sport** and **Team**, or **Workshop** to reveal **Skill level** and **Equipment provided**. Shared tag, rating, and age filters are under **More filters**.

1. Select **Valley Conference Center** in the venue filter and select **Apply filters**. The list shows events `105` and `106`.
2. Open **AI and Data Science Conference**. Check the available ticket counts, speakers, schedule, and reviews.
3. Reload the event and open **Trending**. Both detail views count toward the ranking. Listing or filtering events leaves their view counts unchanged.

The API uses `GET /venues`, `GET /events?venue_id=1`, `GET /events/105`, and `GET /trending` for this workflow. Event details include `X-Event-Cache: MISS` when loaded from PostgreSQL and MongoDB and `X-Event-Cache: HIT` when served from Redis. Run the requests below within 60 seconds of each other and after the previous cached copy has expired to see both headers. Each request adds one view.

```sh
curl.exe -i http://127.0.0.1:8000/events/105
curl.exe -i http://127.0.0.1:8000/events/105
docker compose exec -T redis redis-cli TTL event:105
```

The 60-second TTL bounds how long cached details can lag behind the databases during local testing while leaving time to demonstrate a hit. Purchase, review, and admin edits invalidate the affected event cache after a successful write.

### Run the Redis latency experiment

Run `python experiments/run_benchmark.py` from the repository root with Docker Desktop running. The runner starts an isolated Compose project, checks the same event with both cache settings, and prints the comparison. It saves the [results](experiments/results.md) and [raw timings](experiments/samples.csv) before it exits. Each successful run replaces both files.

The runner sets `EVENT_DETAIL_CACHE_ENABLED=0` for the baseline. In this mode, event details come from PostgreSQL and MongoDB and the response reports `X-Event-Cache: BYPASS`. The app still records Trending views. The demo defaults to caching enabled.

### Verify the customer checkout

Sign in as a customer, open an event, and buy a ticket. Follow **View order** to see the recorded unit price. Open **Demo tools** on an available ticket to simulate a declined payment. The order count and remaining stock stay the same after the decline. The purchase API expects `expected_unit_price` alongside the ticket type and quantity. If the price or stock has changed, the API responds with the current values so the customer can review them before retrying.

### Verify a category end to end

1. As an admin, select **New event**, choose **Workshop** from Category, and set **Skill level** to **Intermediate**. Set a minimum age if it applies, then use **Add schedule entry** to add an activity. Create the event and add a ticket type.
2. In Browse, select **Workshop** and **Intermediate**, then apply the filters. Open the event and check its workshop details and projected schedule. Go back to Browse and switch to **Sporting event**. Sport and Team should replace the workshop filters.
3. Sign in as a customer and buy a workshop ticket to confirm the same checkout and order history work for this category.

### Create and browse a custom category

1. In Admin → Events, select **New category**. Enter **Film screening**, add a **Language** field of type **Text**, then add a **Captions** field of type **Yes or no**. Select **Create category**.
2. The new event editor opens with **Film screening** selected. Fill in the core event fields, set **Language** to **English** and **Captions** to **No**, and create the event. Both custom fields are optional.
3. In Browse, choose **Film screening**, select **English** and **No**, then apply the filters and open the event. The saved values appear in its details. The Language choices come from the values saved on events in that category.

PostgreSQL stores each event's assigned category. MongoDB stores category definitions in `event_categories` and the values for custom fields in `event_content.categoryData`, grouped by each definition's `storage_key`. The existing admin can define fields while creating a category. Changes to existing category and field definitions are direct MongoDB maintenance. Changes that rename an assigned category also need to keep PostgreSQL's category labels in sync.

## Demonstrate the MongoDB queries and operations

In **Browse**, select category **Concert** and performer **Mission Jazz Quartet** to find event `206`. Add genre **Jazz** to require both values. The custom category walkthrough above also combines **Language** and **Captions** with `$and`. Clear the filters, choose **Conference**, and enter speaker organization **Valley Analytics** and topic **Model Evaluation** to find event `105`. Changing the organization to **TechAI** excludes it because the two values belong to different speakers. Open event `105` to see its schedule. The page automatically requests the projected time, activity, and location fields.

The seeded examples run through `GET /events?category=concert&performer=Mission+Jazz+Quartet&genre=Jazz`, `GET /events?category=conference&speaker_organization=Valley+Analytics&speaker_topic=Model+Evaluation`, and `GET /events/105/schedule`. Browse uses MongoDB `find()` to project matching event IDs and PostgreSQL to apply category and venue and return the summaries. A search using only category or venue queries PostgreSQL directly.

To show MongoDB writes, create an event from the admin **Events** page and edit its public description or tags. You can also submit a review from a customer account. For a standalone insert, update, and delete demo, open `docker compose exec mongo mongosh --quiet ticketing` and run the following block. The temporary document has a negative event ID reserved for this example, and the delete targets the document created by the block.

```javascript
{
    const {insertedId} = db.event_content.insertOne({eventId: -1, description: "Disposable MongoDB example"});
    try {
        printjson(db.event_content.updateOne({_id: insertedId}, {$set: {tags: ["Demo"]}}));
        printjson(db.event_content.findOne({_id: insertedId}, {_id: 0, eventId: 1, description: 1, tags: 1}));
    } finally {
        printjson(db.event_content.deleteOne({_id: insertedId, eventId: -1}));
    }
}
```

To demonstrate indexing in the same shell, run `db.event_content.getIndexes()` and `db.event_content.find({eventId: 105}, {_id: 0, eventId: 1}).explain("executionStats")`. Look for the unique `eventId_1` index in the winning plan.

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

The original historical users have IDs `201` through `204`. The demo customer accounts use IDs `211` through `215`, and their seed orders use `101` through `112`. Use IDs below `1000` for shared fixtures. PostgreSQL generates IDs starting at `1000` for ordinary inserts. When adding an event fixture through migrations, use the same event ID in both databases. Store the title and category in PostgreSQL and the flexible event content in MongoDB.

The fixtures include two events at one venue, repeat customers, orders spanning four months, and an event with no sales or reviews. The relational seed records one simulated payment per order, including zero-dollar bookings, and adjusts stock for the seeded items. Ticket and payment amounts are in USD.

## Verify the seed data

```sh
docker compose exec -T postgres psql -U ticketing -d ticketing -c "SELECT id, title FROM events ORDER BY id;"
docker compose exec -T mongo mongosh --quiet ticketing --eval "db.event_content.distinct('eventId').sort((a, b) => a - b)"
docker compose exec -T redis redis-cli ping
```

PostgreSQL and MongoDB should both show the eight fixture IDs above, plus any events added through the app. Redis should return `PONG`. The application will populate Redis through event views.

## Rebuild the demo data

The numbered initialization files run when the database volumes are empty. To rerun them after changing the schema or fixtures, or to return to the original data after testing, reset your local Compose stack. This deletes any local orders, reviews, and Redis data you added since startup.

```sh
docker compose down --volumes
docker compose up -d --wait
```

Use `docker compose stop` to shut down the databases and keep your local data.
