-- Phase CK: Remote Crisis Media, Bridge/Asset Inspection, Telestration & Dual-Signature Risk Decisions
-- Expand-only migration (safe zero-downtime rollout)

CREATE TABLE IF NOT EXISTS crisis_media_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  asset_kind TEXT NOT NULL CHECK (asset_kind IN ('bridge', 'riverbank', 'culvert', 'tunnel', 'retaining_wall', 'roadway')),
  edge_id TEXT NOT NULL,
  capture_source TEXT NOT NULL CHECK (capture_source IN ('live_camera', 'gallery')),
  media_kind TEXT NOT NULL CHECK (media_kind IN ('keyframe', 'video_chunk', 'live_snapshot')),
  sha256_hash TEXT NOT NULL UNIQUE,
  gps_distance_m DOUBLE PRECISION NOT NULL,
  bearing_deg DOUBLE PRECISION,
  expert_id TEXT NOT NULL,
  expert_safety_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('green', 'yellow', 'orange', 'red')),
  redacted_for_public BOOLEAN NOT NULL DEFAULT FALSE,
  object_storage_key TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crisis_annotations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_id TEXT NOT NULL REFERENCES crisis_media_assets(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  author_role TEXT NOT NULL,
  x_pct DOUBLE PRECISION NOT NULL CHECK (x_pct >= 0 AND x_pct <= 100),
  y_pct DOUBLE PRECISION NOT NULL CHECK (y_pct >= 0 AND y_pct <= 100),
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crisis_media_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  requested_angle TEXT NOT NULL,
  requested_by_role TEXT NOT NULL,
  fulfilled_media_id TEXT REFERENCES crisis_media_assets(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'fulfilled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crisis_decisions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_id TEXT NOT NULL REFERENCES crisis_media_assets(id) ON DELETE CASCADE,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('green', 'yellow', 'orange', 'red')),
  action_code TEXT NOT NULL CHECK (action_code IN ('monitor', 'speed_tonnage_limit', 'partial_closure', 'full_closure_reroute')),
  field_expert_id TEXT NOT NULL,
  duty_manager_id TEXT,
  notes TEXT,
  rollback_requires_reinspection BOOLEAN NOT NULL DEFAULT TRUE,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crisis_media_tenant_asset ON crisis_media_assets (tenant_id, asset_id);
CREATE INDEX IF NOT EXISTS idx_crisis_annotations_media ON crisis_annotations (tenant_id, media_id);

ALTER TABLE crisis_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE crisis_annotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE crisis_media_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE crisis_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crisis_media_tenant_iso ON crisis_media_assets;
CREATE POLICY crisis_media_tenant_iso ON crisis_media_assets
  USING (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS crisis_annotations_tenant_iso ON crisis_annotations;
CREATE POLICY crisis_annotations_tenant_iso ON crisis_annotations
  USING (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS crisis_requests_tenant_iso ON crisis_media_requests;
CREATE POLICY crisis_requests_tenant_iso ON crisis_media_requests
  USING (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS crisis_decisions_tenant_iso ON crisis_decisions;
CREATE POLICY crisis_decisions_tenant_iso ON crisis_decisions
  USING (tenant_id = current_setting('app.tenant_id', true));
