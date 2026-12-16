-- Migration 0001: Baseline Schema Tracking + Expand-and-Contract Marker
-- Apply full initial tables from ../schema.sql on a clean PostGIS database.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
