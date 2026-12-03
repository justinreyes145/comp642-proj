# Event Ticketing Feature Checklist

Use this list to pick the next piece of work. Add your name beside an open item when you start it. Check it off when you can demonstrate the feature or the submission is ready. Checked items reflect the current repository.

Keep item numbers stable so dependency references stay accurate.

PostgreSQL owns accounts, venues, core event fields, ticket inventory, orders, and payments. MongoDB's `event_content` collection owns flexible event content and reviews. Redis stores cached event details, trending scores, and sessions.

## Customer features

- [x] **01. Create an account and sign in.** Register a customer and return them to Browse after sign-in. Covers account creation in the application scenario.
- [x] **02. Browse events and filter by venue.** Let visitors view the event list and select a venue. Covers event browsing and Part A, SQL Query 1.
- [x] **03. View event details and availability.** Show the venue, ticket prices, remaining inventory by ticket type, and event content such as schedules, performers, and reviews. Covers event details and Part A, SQL Query 4.
- [x] **04. View trending events.** Show the top 10 ranked by views. Each detail request adds one view, including cache hits. Covers Part C, Redis Use Case 2.
- [x] **05. Add a customer role check.** Share a `CustomerUser` dependency for purchases, personal order history, and reviews. Supports the agreed customer permissions. (depends on item 01)
- [x] **06. Buy tickets.** Let a signed-in customer choose tickets and complete a simulated payment. Write the order, order items, payment, and inventory change in one transaction. Demonstrate that a failed purchase rolls back. Covers ticket purchases and the Part A transaction requirement. (depends on items 05 and 34)
- [x] **07. View My Orders.** Show the tickets purchased by the signed-in customer. Covers order history and Part A, SQL Query 2. (depends on item 05)
- [x] **08. Post an event review.** Append the rating and comment to the matching MongoDB `event_content.reviews` array, using the signed-in customer's PostgreSQL ID as `userId`. Show the saved review on the event page. Covers event reviews and a Part B update. (depends on items 05 and 34)

## Admin features

- [x] **09. Protect the admin dashboard.** Send the demo admin to `/admin` and enforce the admin role on the server. Supports the administrator workflows in the application scenario.
- [x] **10. Create and edit events.** Find events by title on the paged admin Events list and open the event editor. Create linked PostgreSQL and MongoDB records. Save title, category, Pacific start time, and venue separately from description and tags. Content edits preserve reviews and event-specific fields. Covers event management and supports Part B inserts and updates. (depends on item 34)
- [x] **11. Manage ticket types.** Create and edit an event's ticket types, prices, and capacities in PostgreSQL from the editor's Ticket types section. Capacity edits preserve tickets already sold, and checkout records the price paid on each order item. Covers ticket-type management. (depends on items 10 and 34)
- [x] **12. Monitor inventory.** Show ticket capacity and remaining stock in an admin view. Reuse the inventory data from Part A, SQL Query 4. (depends on item 03)
- [x] **13. Show tickets sold per event.** Sum paid ticket quantities by event and include events with zero sales. Covers Part A, SQL Query 3.
- [x] **14. Show revenue per event.** Sum paid ticket quantities at their recorded order-item prices by event, including events with zero revenue. Covers Part A, SQL Query 5.
- [x] **15. Show top customers.** Rank customers by the total ticket quantity across their paid orders. Covers Part A, SQL Query 6.
- [x] **16. Filter events by sales threshold.** In the Tickets sold by event tab, show events whose paid ticket counts strictly exceed a number entered by the admin. Covers Part A, SQL Query 7. (depends on item 13)
- [x] **17. Show monthly revenue.** Sum recorded ticket payments by their Pacific calendar month and show the latest month first. Covers Part A, SQL Query 8.

## PostgreSQL design and query coverage

- [x] **19. Build the relational schema and seed data.** Include the seven required entities, constraints, indexes, and relationships. `order_items` connects orders and ticket types in a many-to-many relationship. Apply schema changes through a Compose migration so existing Docker volumes receive them. Covers the Part A schema and sample-data requirements.
- [x] **20. Demonstrate at least two queries joining three or more tables.** My Orders and Tickets sold per event each join four tables. Covers the Part A SQL join requirement. (depends on items 07 and 13)

## MongoDB design and query coverage

- [x] **21. Model and seed flexible event content.** Store conferences with schedules and speakers and concerts with performers and genres in `event_content`. The seed uses `insertMany()`, and the collection has a unique `eventId` index. Covers the Part B model and provides examples for the insert and indexing demonstrations.

Use these eight query ideas to demonstrate Part B from the GUI through the REST API. Exercise `find()` across the set.

- [x] **22. Find events by tag.** Match a supplied value in the `tags` array.
- [x] **23. Find events by speaker.** Use dot notation to match a speaker's name inside a nested document.
- [x] **24. Find highly rated events.** Match events with a review at or above a supplied rating using `$gte`.
- [x] **25. Find concerts by genre.** Match a supplied value in the `genres` array.
- [x] **26. Find age-appropriate concerts.** Use `$lte` to compare an age restriction with the visitor's age.
- [ ] **27. Find events by either tag or genre.** Use `$or` to combine the two filters.
- [ ] **28. Find events by speaker organization and topic.** Use `$elemMatch` to require both conditions on the same speaker.
- [ ] **29. Show a compact event schedule.** Use projection to return only the schedule fields for a selected event.
- [ ] **30. Demonstrate writes.** Insert an event content document, update a document or embedded review, and delete a disposable demo document. Covers the Part B write operations.
- [ ] **31. Demonstrate indexing.** Show the collection's unique `eventId` index and the lookup it supports. Covers the Part B indexing demonstration. (depends on item 21)

## Redis and application integration

- [x] **32. Connect all three databases through the API.** On a cache miss, `GET /events/{id}` combines PostgreSQL ticket and venue data with MongoDB event content and stores the result in Redis. Covers application integration and the required cross-database feature.
- [x] **33. Cache event details with a TTL.** The README walkthrough shows a miss, database retrieval, cache population, and a subsequent hit. The cache expires after 60 seconds. Covers Part C, Redis Use Case 1.
- [x] **34. Add shared event-cache invalidation.** Provide an `invalidate_event(event_id)` helper that clears cached details and preserves the trending score. Purchase, review, and admin write features use it after successful writes. (depends on item 33)
- [ ] **35. Run the caching experiment.** Fetch the same event at least 10 times per condition, with and without caching. Record minimum, maximum, mean, and median latency in milliseconds. Covers the performance experiment. (depends on item 33)
- [ ] **36. Chart and interpret the results.** Compare both conditions, explain the timing difference, describe when caching helps or can cause problems, and justify the TTL. Covers the performance visualization and analysis. (depends on item 35)

## Milestones and final submission

- [ ] **37. Project proposal.** Prepare about two pages with the problem, requirements, planned data and use cases for each database, and an initial architecture diagram. Covers Milestone 1.
- [ ] **38. Database design package.** Include the full ER diagram, relational schema, MongoDB document model and samples, Redis key design, updated architecture diagram, and a brief rationale for each model. Covers Milestone 2.
- [ ] **39. Architecture analysis.** Explain why each database fits its role, why PostgreSQL and MongoDB remain the systems of record for cached data, what complexity three stores add, and what a single-database design would simplify or give up. Covers the six architecture questions.
- [ ] **40. Final report.** Assemble the design, original architecture diagram, integration, transaction rationale, experiment results, tradeoffs, challenges, and conclusions. The outline recommends 10–15 pages excluding code and appendices. (depends on items 06, 36, 38, and 39)
- [ ] **41. Presentation and live demo.** Prepare a 20-minute walkthrough plus about five minutes for questions. Show the app capabilities, queries, diagrams, design decisions, performance results, and lessons learned. (depends on the required app features and queries, plus items 36 and 38)
