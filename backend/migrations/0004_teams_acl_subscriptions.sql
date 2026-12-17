-- Migration 0004 (Expand-Only, Zero-Data-Loss): Dynamic Teams, Resource Sharing ACL & Jalali Subscriptions

CREATE TABLE IF NOT EXISTS org_teams (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  unit_kind TEXT NOT NULL CHECK (unit_kind IN ('engineering', 'police', 'deputy', 'district', 'consultant', 'committee')),
  district_scope INT[] NOT NULL DEFAULT '{}',
  max_classification TEXT NOT NULL CHECK (max_classification IN ('public', 'internal_shared', 'restricted_org', 'secret_pii')),
  anonymization_mode TEXT NOT NULL CHECK (anonymization_mode IN ('raw_pii', 'masked_pii', 'aggregated_only')),
  min_k_anonymity INT NOT NULL DEFAULT 5,
  module_scope TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE org_teams ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS teams_tenant_isolation ON org_teams;
CREATE POLICY teams_tenant_isolation ON org_teams
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS resource_shares (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_title TEXT NOT NULL,
  owner_team_id TEXT NOT NULL REFERENCES org_teams(id) ON DELETE CASCADE,
  target_team_id TEXT NOT NULL REFERENCES org_teams(id) ON DELETE CASCADE,
  classification TEXT NOT NULL CHECK (classification IN ('public', 'internal_shared', 'restricted_org', 'secret_pii')),
  permission TEXT NOT NULL CHECK (permission IN ('view', 'comment', 'propose', 'edit')),
  redact_pii BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at_jalali TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shares_target_team ON resource_shares (tenant_id, target_team_id);

ALTER TABLE resource_shares ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shares_tenant_isolation ON resource_shares;
CREATE POLICY shares_tenant_isolation ON resource_shares
  USING (tenant_id = current_setting('app.tenant_id', true));

CREATE TABLE IF NOT EXISTS jalali_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('individual', 'team_group', 'organization', 'academic_cohort')),
  cycle TEXT NOT NULL CHECK (cycle IN ('daily_event', 'monthly_jalali', 'quarterly_jalali', 'annual_jalali')),
  seats INT NOT NULL CHECK (seats >= 1),
  start_jalali TEXT NOT NULL,
  end_jalali TEXT NOT NULL,
  auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
  grace_days INT NOT NULL DEFAULT 7,
  subtotal_toman BIGINT NOT NULL,
  vat_toman BIGINT NOT NULL,
  total_toman BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'grace', 'read_only', 'expired', 'canceled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subs_tenant_status ON jalali_subscriptions (tenant_id, status);

ALTER TABLE jalali_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subs_tenant_isolation ON jalali_subscriptions;
CREATE POLICY subs_tenant_isolation ON jalali_subscriptions
  USING (tenant_id = current_setting('app.tenant_id', true));
