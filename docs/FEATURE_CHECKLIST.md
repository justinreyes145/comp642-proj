# Event Ticketing Feature Checklist

Use this list to pick the next piece of work. Add your name beside an open item when you start it. Check it off when you can demonstrate the feature or the submission is ready. Checked items reflect the current repository.

## Customer features

- [x] **Create an account and sign in.** Register a customer and return them to Browse after sign-in. Covers account creation in the application scenario.
- [x] **Browse events and filter by venue.** Let visitors view the event list and select a venue. Covers event browsing and Part A, SQL Query 1.
- [x] **View event details and availability.** Show the venue, ticket prices, remaining inventory by ticket type, and event content such as schedules, performers, and reviews. Covers event details and Part A, SQL Query 4.
- [x] **View trending events.** Show the top 10 ranked by views. Each detail request adds one view, including cache hits. Covers Part C, Redis Use Case 2.
- [ ] **Buy tickets.** Let a signed-in customer choose tickets and complete a simulated payment. Write the order, order items, payment, and inventory change in one transaction. Demonstrate that a failed purchase rolls back. Covers ticket purchases and the Part A transaction requirement.
- [ ] **View My Orders.** Show the tickets purchased by the signed-in customer. Covers order history and Part A, SQL Query 2.
- [ ] **Post an event review.** Let a signed-in customer submit a rating and comment and see the result on the event page. Covers event reviews and can demonstrate a Part B update.

## Admin features

- [x] **Protect the admin dashboard.** Send the demo admin to `/admin` and enforce the admin role on the server. Supports the administrator workflows in the application scenario.
- [ ] **Create and edit events.** Manage core event fields in PostgreSQL and flexible event content in MongoDB. Covers event management and supports Part B insert and update demonstrations.
- [ ] **Manage ticket types.** Create and edit an event's ticket types, prices, and capacities. Covers ticket-type management.
- [ ] **Monitor inventory.** Show ticket capacity and remaining stock in an admin view. Reuse the inventory data from Part A, SQL Query 4.
- [ ] **Show tickets sold per event.** Sum purchased quantities by event. Covers Part A, SQL Query 3.
- [ ] **Show revenue per event.** Calculate ticket revenue by event. Covers Part A, SQL Query 5.
- [ ] **Show top customers.** Rank customers by the number of tickets they bought. Covers Part A, SQL Query 6.
- [ ] **Filter events by sales threshold.** Show events whose ticket sales exceed a value entered by the admin. Covers Part A, SQL Query 7.
- [ ] **Show monthly revenue.** Group ticket revenue by month. Covers Part A, SQL Query 8.
- [ ] **Analyze event activity.** Give admins an overview of event views and sales. Covers event activity analysis in the application scenario.

## PostgreSQL design and query coverage

- [x] **Build the relational schema and seed data.** Include the seven required entities, constraints, indexes, and relationships. `order_items` connects orders and ticket types in a many-to-many relationship. Covers the Part A schema and sample-data requirements.
- [ ] **Demonstrate at least two queries joining three or more tables.** Purchase history and event revenue are good candidates. Covers the Part A SQL join requirement.

## MongoDB design and query coverage

- [x] **Model and seed flexible event content.** Store conferences with schedules and speakers and concerts with performers and genres in `event_content`. The seed uses `insertMany()`, and the collection has a unique `eventId` index. Covers the Part B model and provides examples for the insert and indexing demonstrations.

Use these eight query ideas to demonstrate Part B from the GUI through the REST API. Exercise `find()` across the set.

- [ ] **Find events by tag.** Match a supplied value in the `tags` array.
- [ ] **Find events by speaker.** Use dot notation to match a speaker's name inside a nested document.
- [ ] **Find highly rated events.** Match events with a review at or above a supplied rating using `$gte`.
- [ ] **Find concerts by genre.** Match a supplied value in the `genres` array.
- [ ] **Find age-appropriate concerts.** Use `$lte` to compare an age restriction with the visitor's age.
- [ ] **Find events by either tag or genre.** Use `$or` to combine the two filters.
- [ ] **Find events by speaker organization and topic.** Use `$elemMatch` to require both conditions on the same speaker.
- [ ] **Show a compact event schedule.** Use projection to return only the schedule fields for a selected event.
- [ ] **Demonstrate writes.** Insert an event content document, update a document or embedded review, and delete a disposable demo document. Covers the Part B write operations.
- [ ] **Demonstrate indexing.** Show the collection's unique `eventId` index and the lookup it supports. Covers the Part B indexing demonstration.

## Redis and application integration

- [x] **Connect all three databases through the API.** On a cache miss, `GET /events/{id}` combines PostgreSQL ticket and venue data with MongoDB event content and stores the result in Redis. Covers application integration and the required cross-database feature.
- [x] **Cache event details with a TTL.** The README walkthrough shows a miss, database retrieval, cache population, and a subsequent hit. The cache expires after 60 seconds. Covers Part C, Redis Use Case 1.
- [ ] **Invalidate cached details after writes.** Clear the affected event's cache after a successful purchase, review, or admin edit so the next view loads fresh data. Supports the agreed application behavior for updates.
- [ ] **Run the caching experiment.** Fetch the same event at least 10 times per condition, with and without caching. Record minimum, maximum, mean, and median latency in milliseconds. Covers the performance experiment.
- [ ] **Chart and interpret the results.** Compare both conditions, explain the timing difference, describe when caching helps or can cause problems, and justify the TTL. Covers the performance visualization and analysis.

## Milestones and final submission

- [ ] **Project proposal.** Prepare about two pages with the problem, requirements, planned data and use cases for each database, and an initial architecture diagram. Covers Milestone 1.
- [ ] **Database design package.** Include the full ER diagram, relational schema, MongoDB document model and samples, Redis key design, updated architecture diagram, and a brief rationale for each model. Covers Milestone 2.
- [ ] **Architecture analysis.** Explain why each database fits its role, why PostgreSQL and MongoDB remain the systems of record for cached data, what complexity three stores add, and what a single-database design would simplify or give up. Covers the six architecture questions.
- [ ] **Final report.** Assemble the design, original architecture diagram, integration, transaction rationale, experiment results, tradeoffs, challenges, and conclusions. The outline recommends 10–15 pages excluding code and appendices.
- [ ] **Presentation and live demo.** Prepare a 20-minute walkthrough plus about five minutes for questions. Show the app capabilities, queries, diagrams, design decisions, performance results, and lessons learned.
