CREATE TABLE recommendation_activity (
    guest_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    venue_id uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('menu_view', 'time_select')),
    period text NOT NULL DEFAULT 'none',
    event_day date NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'menu_view' AND period = 'none')
        OR (kind = 'time_select' AND period IN ('morning', 'afternoon', 'evening', 'night'))),
    PRIMARY KEY (guest_id, event_day, venue_id, kind, period)
);
