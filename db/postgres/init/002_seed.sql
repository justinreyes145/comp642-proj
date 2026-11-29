BEGIN;

INSERT INTO users (id, name, email, created_at) VALUES
    (201, 'Jordan Kim', 'jordan@example.test', '2026-09-01 10:00:00-07'),
    (202, 'Sam Rivera', 'sam@example.test', '2026-09-02 10:00:00-07'),
    (203, 'Taylor Patel', 'taylor@example.test', '2026-09-03 10:00:00-07'),
    (204, 'Morgan Lee', 'morgan@example.test', '2026-09-04 10:00:00-07');

INSERT INTO venues (id, name, city) VALUES
    (1, 'Valley Conference Center', 'Northridge'),
    (2, 'Granada Music Hall', 'Granada Hills'),
    (3, 'Mission Park Amphitheater', 'San Fernando');

INSERT INTO events (id, venue_id, title, category, starts_at) VALUES
    (105, 1, 'AI and Data Science Conference', 'conference', '2026-10-17 09:00:00-07'),
    (106, 1, 'Open Source and Cloud Conference', 'conference', '2026-11-21 09:00:00-08'),
    (205, 2, 'Valley Sound Live', 'concert', '2026-11-22 19:00:00-08'),
    (206, 3, 'Jazz in the Park', 'concert', '2026-12-19 16:00:00-08');

INSERT INTO ticket_types (id, event_id, name, price, capacity, quantity_remaining) VALUES
    (11, 105, 'General admission', 65.00, 80, 80),
    (12, 105, 'Workshop pass', 120.00, 20, 20),
    (21, 106, 'General admission', 85.00, 60, 60),
    (31, 205, 'General admission', 45.00, 120, 120),
    (32, 205, 'Premium seating', 75.00, 30, 30),
    (41, 206, 'General admission', 30.00, 90, 90);

INSERT INTO orders (id, user_id, created_at) VALUES
    (1, 201, '2026-09-14 13:00:00-07'),
    (2, 202, '2026-10-02 15:00:00-07'),
    (3, 201, '2026-11-05 11:00:00-08'),
    (4, 203, '2026-11-06 12:00:00-08'),
    (5, 202, '2026-11-08 14:00:00-08'),
    (6, 204, '2026-11-09 16:00:00-08');

INSERT INTO order_items (order_id, ticket_type_id, quantity, unit_price) VALUES
    (1, 11, 2, 65.00),
    (1, 12, 1, 120.00),
    (2, 11, 1, 65.00),
    (3, 31, 3, 45.00),
    (4, 32, 2, 75.00),
    (5, 21, 2, 85.00),
    (6, 31, 1, 45.00);

INSERT INTO payments (order_id, amount, paid_at)
SELECT orders.id, SUM(order_items.quantity * order_items.unit_price), orders.created_at
FROM orders
JOIN order_items ON order_items.order_id = orders.id
GROUP BY orders.id;

UPDATE ticket_types
SET quantity_remaining = ticket_types.capacity - sales.quantity
FROM (
    SELECT ticket_type_id, SUM(quantity) AS quantity
    FROM order_items
    GROUP BY ticket_type_id
) AS sales
WHERE ticket_types.id = sales.ticket_type_id;

COMMIT;
