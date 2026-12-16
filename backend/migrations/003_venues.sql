CREATE TABLE venues (
    id uuid PRIMARY KEY,
    partner_id uuid NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
    profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object'),
    menu jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(menu) = 'array'),
    slots jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(slots) = 'array'),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);
