-- Phase CJ: EMS / Ambulance (115) Dispatch, Capability-Based Hospital Routing & Strict PHI Isolation
-- Expand-only migration (safe zero-downtime rollout)

CREATE TABLE IF NOT EXISTS hospital_capabilities (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  capabilities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_beds INTEGER NOT NULL DEFAULT 0,
  er_queue_wait_sec INTEGER NOT NULL DEFAULT 0,
  divert_active BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ems_incidents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  tracking_code TEXT NOT NULL,
  triage_level TEXT NOT NULL CHECK (triage_level IN ('P0', 'P1', 'P2')),
  clinical_kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('dispatched', 'en_route_scene', 'on_scene', 'transporting', 'handover', 'closed')),
  edge_id TEXT NOT NULL,
  assigned_unit_id TEXT,
  backup_unit_id TEXT,
  destination_hospital_id TEXT,
  eta_scene_sec INTEGER,
  eta_hospital_sec INTEGER,
  mci_active BOOLEAN NOT NULL DEFAULT FALSE,
  indoor_access_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

-- Strictly isolated clinical / PHI stream (never exposed to traffic control, public SSE or VMS)
CREATE TABLE IF NOT EXISTS ems_vitals_stream (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  incident_id TEXT NOT NULL REFERENCES ems_incidents(id) ON DELETE CASCADE,
  patient_ref_hash TEXT NOT NULL,
  encrypted_phi_payload JSONB NOT NULL,
  recorded_by_role TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ems_incidents_tenant_status ON ems_incidents (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_ems_vitals_incident ON ems_vitals_stream (tenant_id, incident_id);

ALTER TABLE hospital_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE ems_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ems_vitals_stream ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hospital_capabilities_tenant_iso ON hospital_capabilities;
CREATE POLICY hospital_capabilities_tenant_iso ON hospital_capabilities
  USING (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS ems_incidents_tenant_iso ON ems_incidents;
CREATE POLICY ems_incidents_tenant_iso ON ems_incidents
  USING (tenant_id = current_setting('app.tenant_id', true));

-- Double isolation: tenant_id AND clinical role check (blocks traffic_control / citizen)
DROP POLICY IF EXISTS ems_vitals_phi_iso ON ems_vitals_stream;
CREATE POLICY ems_vitals_phi_iso ON ems_vitals_stream
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    AND current_setting('app.role_id', true) IN ('ems_dispatcher', 'ems_crew', 'hospital_er', 'medical_director')
  );
