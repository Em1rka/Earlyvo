CREATE TABLE bookings (
    id uuid PRIMARY KEY,
    guest_id uuid NOT NULL REFERENCES accounts(id),
    venue_id uuid NOT NULL REFERENCES venues(id),
    request_id uuid NOT NULL,
    slot_id text NOT NULL,
    visit_date date NOT NULL,
    visit_time time NOT NULL,
    duration integer NOT NULL CHECK (duration BETWEEN 15 AND 360),
    venue_name text NOT NULL,
    address text NOT NULL,
    guest_name text NOT NULL,
    phone text NOT NULL,
    guests integer NOT NULL CHECK (guests BETWEEN 1 AND 50),
    discount integer NOT NULL CHECK (discount BETWEEN 1 AND 100),
    terms text NOT NULL,
    status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'arrived', 'noShow')),
    cancellation_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (guest_id, request_id)
);

CREATE INDEX bookings_guest_visits ON bookings (guest_id, visit_date, visit_time);
CREATE INDEX bookings_venue_visits ON bookings (venue_id, visit_date, visit_time);
CREATE UNIQUE INDEX bookings_one_active_per_guest ON bookings (venue_id, slot_id, guest_id)
    WHERE status <> 'cancelled';
