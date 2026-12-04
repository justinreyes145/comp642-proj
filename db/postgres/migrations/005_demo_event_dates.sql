BEGIN;

-- Keep fixture dates stable while checking for purchases against the new cutoff.
SELECT id FROM events WHERE id IN (105, 106, 205) ORDER BY id FOR UPDATE;

-- Keep the AI conference upcoming and restore the two past-event examples on older volumes.
WITH fixture_dates (id, previous_start, demo_start) AS (
    VALUES
        (105, TIMESTAMPTZ '2026-10-17 09:00:00-07', TIMESTAMPTZ '2026-12-12 09:00:00-08'),
        (106, TIMESTAMPTZ '2027-01-16 09:00:00-08', TIMESTAMPTZ '2026-11-21 09:00:00-08'),
        (205, TIMESTAMPTZ '2027-01-17 19:00:00-08', TIMESTAMPTZ '2026-11-22 19:00:00-08')
)
UPDATE events
SET starts_at = fixture_dates.demo_start
FROM fixture_dates
WHERE events.id = fixture_dates.id AND events.starts_at = fixture_dates.previous_start
  AND NOT EXISTS (
      SELECT 1
      FROM ticket_types
      JOIN order_items ON order_items.ticket_type_id = ticket_types.id
      JOIN orders ON orders.id = order_items.order_id
      LEFT JOIN payments ON payments.order_id = orders.id
      WHERE ticket_types.event_id = events.id
        AND (orders.created_at >= fixture_dates.demo_start OR payments.paid_at >= fixture_dates.demo_start)
  );

COMMIT;
