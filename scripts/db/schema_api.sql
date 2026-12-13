CREATE TABLE IF NOT EXISTS public.api_snapshots (
    dashboard TEXT PRIMARY KEY CHECK (dashboard IN ('overview', 'impact', 'sustainability', 'security', 'organizations')),
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);