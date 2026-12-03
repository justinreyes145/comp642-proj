BEGIN;

CREATE INDEX IF NOT EXISTS events_category_start_idx ON events (lower(btrim(category)), starts_at, id);

INSERT INTO venues (id, name, city) VALUES
    (4, 'Matador Field', 'Northridge'),
    (5, 'Campus Commons', 'Northridge'),
    (6, 'Valley Makerspace', 'Northridge'),
    (7, 'Laurel Community Center', 'San Fernando')
ON CONFLICT (id) DO NOTHING;

INSERT INTO events (id, venue_id, title, category, starts_at) VALUES
    (305, 4, 'Valley Soccer Cup', 'sporting event', '2027-02-06 14:00:00-08'),
    (405, 5, 'Campus Discovery Day', 'university event', '2027-02-13 10:00:00-08'),
    (505, 6, 'Intro to Printmaking', 'workshop', '2027-02-20 11:00:00-08'),
    (605, 7, 'Neighborhood Garden Day', 'community event', '2027-02-27 09:00:00-08')
ON CONFLICT (id) DO NOTHING;

INSERT INTO ticket_types (id, event_id, name, price, capacity, quantity_remaining) VALUES
    (51, 305, 'Sideline admission', 15.00, 120, 120),
    (61, 405, 'Campus visit', 0.00, 75, 75),
    (71, 505, 'Workshop seat', 22.00, 16, 16),
    (81, 605, 'Volunteer registration', 0.00, 40, 40)
ON CONFLICT DO NOTHING;

COMMIT;
