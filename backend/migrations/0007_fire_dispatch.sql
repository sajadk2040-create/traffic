-- Migration 0007 (Expand-Only, Zero-Data-Loss): Fire Incidents, Hydrant Registry,
-- Signal Preemption (EVP) Telemetry Log & Time-Boxed Property X-Ray Access Audit

CREATE TABLE IF NOT EXISTS fire_incidents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  tracking_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('preliminary', 'confirmed_p0', 'en_route', 'on_scene', 'closed', 'false_alarm')),
  incident_kind TEXT NOT NULL CHECK (incident_kind IN ('structure_fire', 'highrise_fire', 'chemical_fuel', 'vehicle_fire')),
  renovation_code TEXT,
  edge_id TEXT NOT NULL,
  reporter_count INT NOT NULL DEFAULT 1,
  assigned_station_id TEXT,
  backup_station_id TEXT,
  eta_sec INT,
  xray_access_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fire_status ON fire_incidents (tenant_id, status);

ALTER TABLE fire_incidents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fire_tenant_isolation ON fire_incidents;
CREATE POLICY fire_tenant_isolation ON fire_incidents
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS fire_hydrants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  edge_id TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  flow_lpm INT NOT NULL,
  pressure_bar NUMERIC(5,2) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('healthy', 'low_pressure', 'broken', 'maintenance')),
  last_tested_jalali TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE fire_hydrants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hydrant_tenant_isolation ON fire_hydrants;
CREATE POLICY hydrant_tenant_isolation ON fire_hydrants
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS evp_preemption_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  incident_id TEXT NOT NULL REFERENCES fire_incidents(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  saved_phase_index INT NOT NULL,
  held_duration_sec INT NOT NULL,
  rollback_reason TEXT NOT NULL CHECK (rollback_reason IN ('vehicle_passed', 'watchdog_timeout', 'manual_cancel', 'incident_closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE evp_preemption_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS evp_tenant_isolation ON evp_preemption_log;
CREATE POLICY evp_tenant_isolation ON evp_preemption_log
  USING (tenant_id = current_setting('app.tenant_id', true));
