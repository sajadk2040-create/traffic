-- Migration 0003 (Expand-Only, Zero-Data-Loss): Tow-Away Impound Records & Urban Structures
-- Uses IF NOT EXISTS so existing deployments upgrade seamlessly with zero downtime.

CREATE TABLE IF NOT EXISTS tow_away_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  release_code TEXT NOT NULL UNIQUE,
  plate TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  street_name TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'impounded',
  tow_sign_present BOOLEAN NOT NULL DEFAULT FALSE,
  photo_evidence_attached BOOLEAN NOT NULL DEFAULT FALSE,
  owner_sms_sent BOOLEAN NOT NULL DEFAULT FALSE,
  grace_wait_min INT NOT NULL DEFAULT 10,
  impound_lot_id TEXT NOT NULL,
  impound_lot_name TEXT NOT NULL,
  distance_km NUMERIC(6,2) NOT NULL DEFAULT 0,
  days_stored INT NOT NULL DEFAULT 1,
  base_fine_toman BIGINT NOT NULL DEFAULT 0,
  tow_fee_toman BIGINT NOT NULL DEFAULT 0,
  storage_fee_toman BIGINT NOT NULL DEFAULT 0,
  total_due_toman BIGINT NOT NULL DEFAULT 0,
  dispute_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tow_tenant_plate ON tow_away_records (tenant_id, plate);
CREATE INDEX IF NOT EXISTS idx_tow_tenant_status ON tow_away_records (tenant_id, status);

ALTER TABLE tow_away_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tow_tenant_isolation ON tow_away_records;
CREATE POLICY tow_tenant_isolation ON tow_away_records
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS urban_structures (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ped_overpass', 'billboard', 'urban_led_wall', 'vms_sign')),
  title TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  area_m2 NUMERIC(8,2) NOT NULL DEFAULT 0,
  clearance_m NUMERIC(5,2) NOT NULL DEFAULT 5.5,
  weight_ton NUMERIC(7,2) NOT NULL DEFAULT 0,
  has_escalator BOOLEAN NOT NULL DEFAULT FALSE,
  escalator_operational BOOLEAN NOT NULL DEFAULT TRUE,
  has_elevator BOOLEAN NOT NULL DEFAULT FALSE,
  elevator_operational BOOLEAN NOT NULL DEFAULT TRUE,
  night_brightness_pct INT,
  distance_to_signal_m INT,
  monthly_ad_revenue_toman BIGINT NOT NULL DEFAULT 0,
  monthly_power_maint_toman BIGINT NOT NULL DEFAULT 0,
  install_cost_toman BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_structures_tenant_edge ON urban_structures (tenant_id, edge_id);

ALTER TABLE urban_structures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS structures_tenant_isolation ON urban_structures;
CREATE POLICY structures_tenant_isolation ON urban_structures
  USING (tenant_id = current_setting('app.tenant_id', true));
