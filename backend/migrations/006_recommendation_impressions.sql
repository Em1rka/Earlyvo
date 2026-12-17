CREATE TABLE recommendation_impressions (
    id uuid PRIMARY KEY,
    guest_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    venue_id uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position BETWEEN 1 AND 20),
    features double precision[] NOT NULL CHECK (cardinality(features) = 4),
    model_version text NOT NULL,
    served_at timestamptz NOT NULL DEFAULT now(),
    shown_at timestamptz
);

CREATE INDEX recommendation_impressions_shown ON recommendation_impressions (shown_at) WHERE shown_at IS NOT NULL;
ALTER TABLE bookings
    ADD COLUMN recommendation_impression_id uuid REFERENCES recommendation_impressions(id) ON DELETE SET NULL,
    ADD COLUMN status_changed_at timestamptz;
CREATE INDEX bookings_recommendation_impression ON bookings (recommendation_impression_id)
    WHERE recommendation_impression_id IS NOT NULL;
