-- Migration 0005 (Expand-Only, Zero-Data-Loss): Inter-Agency Permit Referrals,
-- Owner-Isolated Budget/Tenders, Independent Per-Agency Fee Ledgers & Anti-Collusion Audits

CREATE TABLE IF NOT EXISTS permit_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  tracking_code TEXT NOT NULL UNIQUE,
  case_kind TEXT NOT NULL CHECK (case_kind IN ('citizen_connection_permit', 'agency_capital_project')),
  owner_agency_id TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  district INT,
  start_jalali TEXT NOT NULL,
  end_jalali TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'in_referral', 'approved_to_excavate', 'restoration_review', 'closed', 'rejected')),
  -- Strictly isolated private JSON (budget lines, 3-envelope tenders, contractor) readable ONLY by owner_agency_id
  owner_private_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Masked applicant metadata (PII stripped for non-owners)
  applicant_meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_permit_cases_owner ON permit_cases (tenant_id, owner_agency_id, status);
CREATE INDEX IF NOT EXISTS idx_permit_cases_edge ON permit_cases (tenant_id, edge_id);

ALTER TABLE permit_cases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS permit_cases_tenant_isolation ON permit_cases;
CREATE POLICY permit_cases_tenant_isolation ON permit_cases
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS agency_fee_ledgers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES permit_cases(id) ON DELETE CASCADE,
  agency_id TEXT NOT NULL,
  fee_kind TEXT NOT NULL,
  payer_mode TEXT NOT NULL CHECK (payer_mode IN ('direct_applicant', 'agency_clearing', 'refundable_deposit')),
  amount_toman BIGINT NOT NULL CHECK (amount_toman >= 0),
  status TEXT NOT NULL,
  treasury_ref TEXT UNIQUE,
  receipt_sha256 TEXT UNIQUE,
  bank_webhook_status TEXT NOT NULL DEFAULT 'pending',
  created_by_actor TEXT NOT NULL,
  verified_by_actor TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agency_ledger_scope ON agency_fee_ledgers (tenant_id, agency_id, status);

ALTER TABLE agency_fee_ledgers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agency_ledger_tenant_isolation ON agency_fee_ledgers;
CREATE POLICY agency_ledger_tenant_isolation ON agency_fee_ledgers
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS restoration_evidence (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES permit_cases(id) ON DELETE CASCADE,
  phase TEXT NOT NULL CHECK (phase IN ('before', 'during_backfill', 'after_asphalt')),
  photo_sha256 TEXT NOT NULL UNIQUE,
  gps_distance_m NUMERIC(8,2) NOT NULL,
  captured_at_iso TIMESTAMPTZ NOT NULL,
  uploaded_by_actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE restoration_evidence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS restoration_ev_tenant_isolation ON restoration_evidence;
CREATE POLICY restoration_ev_tenant_isolation ON restoration_evidence
  USING (tenant_id = current_setting('app.tenant_id', true));
