CREATE TABLE recommendation_clicks (
    guest_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    venue_id uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    clicked_on date NOT NULL,
    PRIMARY KEY (guest_id, clicked_on, venue_id)
);
