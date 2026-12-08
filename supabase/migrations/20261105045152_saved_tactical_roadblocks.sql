-- Server-managed operational closures. The administrator HTTP boundary verifies
-- current roles; browser roles cannot write this table directly.
CREATE TABLE public.camp_roadblocks (
  id text PRIMARY KEY CHECK (id ~ '^roadblock-[a-zA-Z0-9-]{1,100}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  reason text NOT NULL CHECK (reason IN ('ceremony','motorcade','tactical','maintenance')),
  location_name text NOT NULL CHECK (length(btrim(location_name)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  latitude double precision NOT NULL CHECK (latitude BETWEEN 14.604571 AND 14.610760),
  longitude double precision NOT NULL CHECK (longitude BETWEEN 121.050085 AND 121.056697),
  radius_meters double precision NOT NULL CHECK (radius_meters BETWEEN 5 AND 200),
  is_active boolean NOT NULL DEFAULT false,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by uuid NOT NULL,
  updated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT roadblock_expiry CHECK (expires_at > starts_at AND expires_at <= starts_at + interval '7 days')
);
ALTER TABLE public.camp_roadblocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.camp_roadblocks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.camp_roadblocks TO service_role;
CREATE INDEX camp_roadblocks_active_expiry_idx ON public.camp_roadblocks (expires_at) WHERE is_active;
COMMENT ON TABLE public.camp_roadblocks IS 'Saved operational closure circles; public access is projected by the server. No seeded or simulated closures.';
