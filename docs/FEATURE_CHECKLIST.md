# Event Ticketing Feature Checklist

Use this list to pick the next piece of work. Add your name beside an open item when you start it. Check it off when you can demonstrate the feature or the submission is ready. Checked items reflect the current repository.

Keep item numbers stable so dependency references stay accurate.

PostgreSQL owns accounts, venues, category assignments and other core event fields, ticket inventory, orders, and payments. MongoDB's `event_content` collection owns shared and category-specific event content and reviews. Its `event_categories` collection stores the field definitions for each category. Redis stores cached event details, trending scores, and sessions.

## Customer features

- [x] **01. Create an account and sign in.** Register a customer and return them to Browse after sign-in. Covers account creation in the application scenario.
- [x] **02. Browse events and filter by venue.** Let visitors view the event list and select a venue. Covers event browsing and Part A, SQL Query 1.
- [x] **03. View event details and availability.** Show the venue, ticket prices, remaining inventory by ticket type, and event content such as schedules, performers, and reviews. Covers event details and Part A, SQL Query 4.
- [x] **04. View trending events.** Show the top 10 ranked by views. Each detail request adds one view, including cache hits. Covers Part C, Redis Use Case 2.
- [x] **05. Add a customer role check.** Share a `CustomerUser` dependency for purchases, personal order history, and reviews. Supports the agreed customer permissions. (depends on item 01)
- [x] **06. Buy tickets.** Let a signed-in customer choose tickets and complete a simulated payment before the event starts. Use a PostgreSQL function to enforce the cutoff and write the order, order items, payment, and inventory change in one transaction. Demonstrate that a failed purchase rolls back. Covers ticket purchases and the Part A transaction requirement. (depends on items 05 and 34)
- [x] **07. View My Orders.** Show the tickets purchased by the signed-in customer. Covers order history and Part A, SQL Query 2. (depends on item 05)
- [x] **08. Post an event review.** Append the rating and comment to the matching MongoDB `event_content.reviews` array, using the signed-in customer's PostgreSQL ID as `userId`. Show the saved review on the event page. Covers event reviews and a Part B update. (depends on items 05 and 34)
- [x] **43. Filter Browse by event category.** Put Category beside Venue and load category choices from PostgreSQL. Keep tag, minimum review rating, and age eligibility available across categories. Use the selected category's MongoDB definition to show its extra filters. Clear filters that do not apply when the category changes, keep the shared selections, and restore the applied search when returning from an event. Combine the SQL category and venue with MongoDB content matches through the REST API. Covers browsing the event types in the application scenario. (depends on items 02 and 42)
- [x] **44. Show details for different event types.** Display shared information and the fields defined for the category when populated. Show a projected schedule when an event has one, regardless of category. An unconfigured category uses shared content, tickets, and reviews. Covers event details across the application scenario. (depends on items 03, 29, and 42)

## Admin features

- [x] **09. Protect the admin dashboard.** Send the demo admin to `/admin` and enforce the admin role on the server. Supports the administrator workflows in the application scenario.
- [x] **10. Create and edit events.** Find events by title on the paged admin Events list and open the event editor. Create linked PostgreSQL and MongoDB records. Save title, category, Pacific start time, and venue separately from description and tags. A PostgreSQL trigger restricts rescheduling to events and new start times in the future. Content edits preserve reviews and event-specific fields. Covers event management and supports Part B inserts and updates. (depends on item 34)
- [x] **11. Manage ticket types.** Create and edit an event's ticket types, prices, and capacities in PostgreSQL from the editor's Ticket types section. Capacity edits preserve tickets already sold, and checkout records the price paid on each order item. Covers ticket-type management. (depends on items 10 and 34)
- [x] **12. Monitor inventory.** Show ticket capacity and remaining stock in an admin view. Reuse the inventory data from Part A, SQL Query 4. (depends on item 03)
- [x] **13. Show tickets sold per event.** Sum paid ticket quantities by event and include events with zero sales. Covers Part A, SQL Query 3.
- [x] **14. Show revenue per event.** Sum paid ticket quantities at their recorded order-item prices by event, including events with zero revenue. Covers Part A, SQL Query 5.
- [x] **15. Show top customers.** Rank customers by the total ticket quantity across their paid orders. Covers Part A, SQL Query 6.
- [x] **16. Filter events by sales threshold.** In the Tickets sold by event tab, show events whose paid ticket counts strictly exceed a number entered by the admin. Covers Part A, SQL Query 7. (depends on item 13)
- [x] **17. Show monthly revenue.** Sum recorded ticket payments by their Pacific calendar month and show the latest month first. Covers Part A, SQL Query 8.
- [x] **45. Edit category-specific event content.** Show shared fields and those from the category's MongoDB definition when an admin creates or edits an event. Store the category in PostgreSQL and its searchable content in MongoDB. Preserve reviews and existing content when saving or switching categories, and invalidate cached event details after successful writes. Covers management of the event types in the application scenario. (depends on items 10, 34, and 42)
- [x] **46. Create a category with optional fields.** Let an admin add a category and its initial text or yes/no field definitions in one step. Select the new category when opening the event editor. Use the definitions for event editing, Browse filters, and event details. Keep changes to existing definitions as direct database maintenance. Extends event management and demonstrates the flexible document model. (depends on items 42, 43, 44, and 45)

## PostgreSQL design and query coverage

- [x] **19. Build the relational schema and seed data.** Include the seven required entities, constraints, indexes, and relationships. `order_items` connects orders and ticket types in a many-to-many relationship. Apply schema changes through a Compose migration so existing Docker volumes receive them. Covers the Part A schema and sample-data requirements.
- [x] **20. Demonstrate at least two queries joining three or more tables.** My Orders and Tickets sold per event each join four tables. Covers the Part A SQL join requirement. (depends on items 07 and 13)

## MongoDB design and query coverage

- [x] **21. Model and seed flexible event content.** Store conferences with schedules and speakers and concerts with performers and genres in `event_content`. The seed uses `insertMany()`, and the collection has a unique `eventId` index. Covers the Part B model and provides examples for the insert and indexing demonstrations.
- [x] **42. Extend the event content model and fixtures.** Seed MongoDB category definitions and linked PostgreSQL and MongoDB examples for concerts, conferences, sporting events, university events, workshops, and community events. Apply the migrations on existing Docker volumes while preserving existing event IDs and reviews. Covers the range of event types in the application scenario and the Part B document model. (depends on items 19 and 21)

### Category-specific content

Look up the selected PostgreSQL category in MongoDB's `event_categories` collection to determine which fields to show in Browse and the admin editor. The same fields can appear on the event detail page when populated. **All categories** and unconfigured categories use the shared filters. Descriptions, tags, reviews, and optional schedules remain available across categories. Age eligibility uses an explicitly recorded minimum age. A value of zero means all ages. An omitted value means the event's age policy is unlisted. The table lists the built-in definitions.

| Event category | Additional searchable content |
| --- | --- |
| Concert | Genre, performer |
| Conference | Speaker, organization, topic |
| Sporting event | Sport, team |
| Workshop | Skill level, equipment provided |
| University event | Host organization, audience |
| Community event | Host organization, audience |

Verify the built-in definitions by creating a workshop, finding it by category and skill level in Browse, and opening its details. Switch to Sporting event and verify the workshop filters clear. Verify a custom category by adding a field at creation, saving a value on an event, and filtering Browse by that value.

### MongoDB query and operation coverage

Part B requires at least eight meaningful MongoDB queries and demonstration of the listed operations. The outline's query ideas are examples. The items below track the current coverage from the GUI through the REST API. Keep the required operator coverage as the category filters evolve. The PostgreSQL category filter supports discovery separately from the MongoDB queries.

- [x] **22. Find events by tag.** Match a supplied value in the `tags` array.
- [x] **23. Find events by speaker.** Use dot notation to match a speaker's name inside a nested document.
- [x] **24. Find highly rated events.** Match events with a review at or above a supplied rating using `$gte`.
- [x] **25. Find concerts by genre.** Match a supplied value in the `genres` array.
- [x] **26. Find age-appropriate events.** Use `$lte` to compare an event's stated minimum age with the visitor's age.
- [x] **28. Find events by speaker organization and topic.** Use `$elemMatch` to require both conditions on the same speaker.
- [x] **29. Show a compact event schedule.** Automatically load the schedule table when an event has one. Use projection to return only the time, session, and room fields.
- [x] **47. Find concerts by performer.** Match a selected performer in the `performers` array to find events featuring that artist. (depends on items 42 and 43)
- [x] **48. Find events by custom category fields.** Offer distinct text values from events in the selected category. Use MongoDB `$and` to require matches for all supplied values, such as language and captions for a film screening. Covers the Part B Boolean operator requirement. (depends on items 43 and 46)
- [x] **30. Demonstrate writes.** Use the event editor and customer reviews to demonstrate insert and update operations. The README shows a disposable MongoDB document that can be inserted, updated, and deleted in one demonstration. Covers the Part B write operations.
- [x] **31. Demonstrate indexing.** Use the README lookup and explain plan to show the collection's unique `eventId` index. Covers the Part B indexing demonstration. (depends on item 21)

## Redis and application integration

- [x] **32. Connect all three databases through the API.** On a cache miss, `GET /events/{id}` combines PostgreSQL ticket and venue data with MongoDB event content and stores the result in Redis. Covers application integration and the required cross-database feature.
- [x] **33. Cache event details with a TTL.** An event detail request loads and caches the data on a miss. A subsequent request reads the cached response, and `X-Event-Cache` shows which path was used. The cache expires after 60 seconds. Covers Part C, Redis Use Case 1.
- [x] **34. Add shared event-cache invalidation.** Provide an `invalidate_event(event_id)` helper that clears cached details and preserves the trending score. Purchase, review, and admin write features use it after successful writes. (depends on item 33)
- [x] **35. Run the caching experiment.** Measure 30 requests per condition for one seeded event with the cache disabled and with Redis hits. Record minimum, maximum, mean, and median latency in milliseconds and keep the raw measurements. Covers the performance experiment. (depends on item 33)
- [x] **36. Compare and interpret the results.** Use the table and median bars in the [experiment results](../experiments/results.md) to explain the timing difference, when caching helps or can cause problems, and why the app uses a 60-second TTL. Covers the performance visualization and analysis. (depends on item 35)

## Milestones and final submission

- [ ] **37. Problem statement and proposed solution.** Fold the Milestone 1 problem, requirements, proposed data and use cases for each database, and initial architecture diagram into the final report's introduction and architecture discussion.
- [ ] **38. Database design.** Include the Milestone 2 ER diagram, relational schema, MongoDB document model with samples from different categories, Redis key design, updated architecture diagram, and rationale in the final report's design sections.
- [ ] **39. Architecture analysis.** Explain why each database fits its role, why PostgreSQL and MongoDB remain the systems of record for cached data, what complexity three stores add, and what a single-database design would simplify or give up. Covers the six architecture questions.
- [ ] **40. Final report.** Assemble the submitted report with the milestone content, integration, transaction rationale, experiment results, tradeoffs, challenges, and conclusions. The outline recommends 10–15 pages excluding code and appendices. (depends on items 06, 36, 37, 38, and 39)
- [ ] **41. Presentation and live demo.** Prepare a 20-minute walkthrough plus about five minutes for questions. Show the app capabilities across categories, queries, diagrams, design decisions, performance results, and lessons learned. (depends on the required app features and queries, plus items 36, 38, and 46)
