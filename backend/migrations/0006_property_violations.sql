-- Migration 0006 (Expand-Only, Zero-Data-Loss): Unified Property Dossiers
-- (Renovation Code + Cadastral Plate), Encroachment Patrol Ladder, Construction Stop-Work,
-- Article 100 Commission Rulings & Regional-Zoning Revenue / Debt Collection Ledger

CREATE TABLE IF NOT EXISTS property_dossiers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  renovation_code TEXT NOT NULL,
  cadastral_plate TEXT NOT NULL,
  edge_id TEXT,
  district INT NOT NULL,
  regional_zone_code TEXT NOT NULL CHECK (regional_zone_code IN ('Z1', 'Z2', 'Z3', 'Z4', 'Z5')),
  usage_kind TEXT NOT NULL CHECK (usage_kind IN ('residential', 'commercial', 'office', 'industrial', 'mixed')),
  permitted_floors INT NOT NULL DEFAULT 2,
  approved_area_m2 NUMERIC(10,2) NOT NULL DEFAULT 150,
  owner_meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  clearance_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, renovation_code),
  UNIQUE (tenant_id, cadastral_plate)
);

CREATE INDEX IF NOT EXISTS idx_prop_district_zone ON property_dossiers (tenant_id, district, regional_zone_code);

ALTER TABLE property_dossiers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS prop_tenant_isolation ON property_dossiers;
CREATE POLICY prop_tenant_isolation ON property_dossiers
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS property_violations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  property_id TEXT NOT NULL REFERENCES property_dossiers(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('sidewalk_encroachment', 'unpermitted_construction', 'change_of_use', 'setback_violation')),
  escalation_stage TEXT NOT NULL,
  inspector_actor_id TEXT NOT NULL,
  evidence_hashes TEXT[] NOT NULL DEFAULT '{}',
  gps_distance_m NUMERIC(8,2) NOT NULL,
  notice_qr_code TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_viol_prop ON property_violations (tenant_id, property_id, category);

ALTER TABLE property_violations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS viol_tenant_isolation ON property_violations;
CREATE POLICY viol_tenant_isolation ON property_violations
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS revenue_receivables (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  property_id TEXT NOT NULL REFERENCES property_dossiers(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('article_100_fine', 'encroachment_fine', 'construction_dues', 'change_of_use_fee', 'towing_storage')),
  source_ref_id TEXT,
  regional_zone_code TEXT NOT NULL,
  base_zone_rate_toman BIGINT NOT NULL,
  principal_toman BIGINT NOT NULL CHECK (principal_toman >= 0),
  penalty_toman BIGINT NOT NULL DEFAULT 0,
  paid_toman BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('referred', 'invoiced', 'installment_active', 'partial_collected', 'treasury_verified', 'overdue', 'sent_to_article77', 'disputed')),
  treasury_ref TEXT UNIQUE,
  receipt_sha256 TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rev_status ON revenue_receivables (tenant_id, status);

ALTER TABLE revenue_receivables ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rev_tenant_isolation ON revenue_receivables;
CREATE POLICY rev_tenant_isolation ON revenue_receivables
  USING (tenant_id = current_setting('app.tenant_id', true));
