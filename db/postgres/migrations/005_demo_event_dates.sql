BEGIN;

-- Move the original past-dated fixtures to upcoming dates for the December demo.
UPDATE events
SET starts_at = demo_dates.starts_at
FROM (VALUES
    (105, TIMESTAMPTZ '2026-12-12 09:00:00-08'),
    (106, TIMESTAMPTZ '2027-01-16 09:00:00-08'),
    (205, TIMESTAMPTZ '2027-01-17 19:00:00-08')
) AS demo_dates (id, starts_at)
WHERE events.id = demo_dates.id
  AND events.starts_at < TIMESTAMPTZ '2026-12-05 00:00:00-08';

COMMIT;
