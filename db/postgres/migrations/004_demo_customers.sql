BEGIN;

-- Local demo accounts share the password documented in the README. Each hash has its own salt.
CREATE TEMP TABLE demo_customers (
    id integer PRIMARY KEY,
    name text NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL
) ON COMMIT DROP;

INSERT INTO demo_customers VALUES
    (211, 'Ava Chen', 'a@demo.test', '$argon2id$v=19$m=65536,t=3,p=4$gGWSGYiBfUHLr9jmSiSjBg$tFR63uyEaLdok3e3nEQ8z/9MUgQKgH7JlWXir6z0S8E'),
    (212, 'Ben Ortiz', 'b@demo.test', '$argon2id$v=19$m=65536,t=3,p=4$/OAXjuJR8qrXiWYw9hYI5g$7pCEMHE4u0bDU4/Vhe3qe1hzSOl1pyOU+u+zEfoT7o0'),
    (213, 'Mia Park', 'm@demo.test', '$argon2id$v=19$m=65536,t=3,p=4$+z5f8CazSf/eaOycGgP6sg$Kgy8zzpjQLL1p/clAmtYeQmhn6NUzD/J0Z1vsByh1Jo'),
    (214, 'Noah Reed', 'n@demo.test', '$argon2id$v=19$m=65536,t=3,p=4$DCWohP77apgwOzbono4qTw$dKfRtWQ6EHnEzlVHcx41nLJcLIL7fRgd8Ezp5Q13Bcw'),
    (215, 'Zoe Diaz', 'z@demo.test', '$argon2id$v=19$m=65536,t=3,p=4$duKmTBbaUb14w2QEvYXUNQ$4ZYI843DFQeqVioCNkZ8qbLfxJVU0fRb7m5fFXlOBMs');

INSERT INTO users (id, name, email, password_hash, role, created_at)
SELECT id, name, email, password_hash, 'customer', TIMESTAMPTZ '2026-09-15 09:00:00-07'
FROM demo_customers
ON CONFLICT DO NOTHING;

-- Serialize the stock check with checkouts and ticket capacity edits.
LOCK TABLE ticket_types IN EXCLUSIVE MODE;

WITH demo_orders (id, user_id, created_at) AS (
    VALUES
        (101, 211, TIMESTAMPTZ '2026-09-24 10:00:00-07'),
        (102, 212, TIMESTAMPTZ '2026-09-28 15:00:00-07'),
        (103, 213, TIMESTAMPTZ '2026-10-04 12:30:00-07'),
        (104, 211, TIMESTAMPTZ '2026-11-10 16:00:00-08'),
        (105, 214, TIMESTAMPTZ '2026-11-12 11:00:00-08'),
        (106, 212, TIMESTAMPTZ '2026-11-20 14:00:00-08'),
        (107, 211, TIMESTAMPTZ '2026-12-01 10:00:00-08'),
        (108, 213, TIMESTAMPTZ '2026-12-02 13:00:00-08'),
        (109, 212, TIMESTAMPTZ '2026-12-02 16:00:00-08'),
        (110, 211, TIMESTAMPTZ '2026-12-03 09:00:00-08'),
        (111, 214, TIMESTAMPTZ '2026-12-03 10:00:00-08'),
        (112, 213, TIMESTAMPTZ '2026-12-03 11:00:00-08')
), demo_items (order_id, ticket_type_id, quantity, unit_price) AS (
    VALUES
        (101, 11, 2, 65.00),
        (101, 12, 1, 120.00),
        (102, 21, 2, 85.00),
        (103, 11, 4, 65.00),
        (104, 31, 3, 45.00),
        (104, 32, 1, 75.00),
        (105, 32, 1, 75.00),
        (106, 31, 2, 45.00),
        (106, 51, 1, 15.00),
        (107, 51, 2, 15.00),
        (107, 71, 1, 22.00),
        (108, 71, 3, 22.00),
        (109, 51, 2, 15.00),
        (110, 61, 1, 0.00),
        (110, 81, 1, 0.00),
        (111, 61, 3, 0.00),
        (112, 81, 4, 0.00)
), pending_orders AS (
    SELECT demo_orders.*
    FROM demo_orders
    JOIN demo_customers ON demo_customers.id = demo_orders.user_id
    JOIN users ON users.id = demo_customers.id AND users.email = demo_customers.email AND users.role = 'customer'
    WHERE NOT EXISTS (SELECT 1 FROM orders WHERE orders.id = demo_orders.id)
), planned_items AS (
    SELECT demo_items.order_id, COALESCE(ticket_types.quantity_remaining, 0) AS available,
           SUM(demo_items.quantity) OVER (
               PARTITION BY demo_items.ticket_type_id ORDER BY demo_items.order_id
           ) AS needed
    FROM demo_items
    JOIN pending_orders ON pending_orders.id = demo_items.order_id
    LEFT JOIN ticket_types ON ticket_types.id = demo_items.ticket_type_id
), inserted_orders AS (
    -- Skip a whole fixture order when any of its tickets cannot be allocated.
    INSERT INTO orders (id, user_id, created_at)
    SELECT id, user_id, created_at
    FROM pending_orders
    WHERE NOT EXISTS (
        SELECT 1 FROM planned_items
        WHERE planned_items.order_id = pending_orders.id AND needed > available
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id, created_at
), inserted_items AS (
    INSERT INTO order_items (order_id, ticket_type_id, quantity, unit_price)
    SELECT demo_items.order_id, demo_items.ticket_type_id, demo_items.quantity, demo_items.unit_price
    FROM demo_items
    JOIN inserted_orders ON inserted_orders.id = demo_items.order_id
    RETURNING order_id, ticket_type_id, quantity, unit_price
), recorded_payments AS (
    INSERT INTO payments (order_id, amount, paid_at)
    SELECT inserted_orders.id, SUM(inserted_items.quantity * inserted_items.unit_price), inserted_orders.created_at
    FROM inserted_orders
    JOIN inserted_items ON inserted_items.order_id = inserted_orders.id
    GROUP BY inserted_orders.id, inserted_orders.created_at
    RETURNING order_id
), sold AS (
    SELECT ticket_type_id, SUM(quantity) AS quantity
    FROM inserted_items
    JOIN recorded_payments USING (order_id)
    GROUP BY ticket_type_id
)
UPDATE ticket_types
SET quantity_remaining = ticket_types.quantity_remaining - sold.quantity
FROM sold
WHERE ticket_types.id = sold.ticket_type_id;

COMMIT;
