-- Isolated reporting projections only. No actual auth, ingestion or API is wired by this migration.
-- Apply with a migration role; use a separate non-superuser, non-BYPASSRLS app role.
CREATE TABLE IF NOT EXISTS xray_coverage_regions (
  tenant_id TEXT NOT NULL,
  region_id TEXT NOT NULL,
  inventory_complete BOOLEAN NOT NULL DEFAULT FALSE,
  submissions_complete BOOLEAN NOT NULL DEFAULT FALSE,
  valid_until TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, region_id)
);

CREATE TABLE IF NOT EXISTS xray_coverage_region_scopes (
  tenant_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  region_id TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (tenant_id, principal_id, region_id),
  FOREIGN KEY (tenant_id, region_id) REFERENCES xray_coverage_regions (tenant_id, region_id)
);

CREATE TABLE IF NOT EXISTS xray_coverage_projection (
  tenant_id TEXT NOT NULL,
  region_id TEXT NOT NULL,
  property_id TEXT NOT NULL,
  address TEXT NOT NULL CHECK (length(address) <= 500),
  submission_seen BOOLEAN NOT NULL DEFAULT FALSE,
  latest_review_status TEXT CHECK (latest_review_status IN ('received', 'needs_correction', 'approved', 'rejected', 'withdrawn')),
  PRIMARY KEY (tenant_id, region_id, property_id),
  FOREIGN KEY (tenant_id, region_id) REFERENCES xray_coverage_regions (tenant_id, region_id),
  CHECK ((submission_seen AND latest_review_status IS NOT NULL) OR (NOT submission_seen AND latest_review_status IS NULL))
);

CREATE TABLE IF NOT EXISTS xray_coverage_access_audit (
  audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  region_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action = 'coverage.list'),
  page_offset INT NOT NULL CHECK (page_offset >= 0),
  page_limit INT NOT NULL CHECK (page_limit BETWEEN 1 AND 100),
  result_count INT NOT NULL CHECK (result_count BETWEEN 0 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE xray_coverage_regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_regions FORCE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_region_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_region_scopes FORCE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_projection ENABLE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_projection FORCE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_access_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE xray_coverage_access_audit FORCE ROW LEVEL SECURITY;

-- No write policies for reporting projections or scopes: a separately controlled ingestion role
-- and explicit, reviewed grants/policies are required. Tenant GUCs are not an identity provider.
CREATE POLICY xray_scope_read ON xray_coverage_region_scopes FOR SELECT
  USING (tenant_id = current_setting('app.tenant_id', true) AND principal_id = current_setting('app.principal_id', true));
CREATE POLICY xray_region_read ON xray_coverage_regions FOR SELECT
  USING (tenant_id = current_setting('app.tenant_id', true) AND EXISTS (
    SELECT 1 FROM xray_coverage_region_scopes s WHERE s.tenant_id = xray_coverage_regions.tenant_id
      AND s.region_id = xray_coverage_regions.region_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active));
CREATE POLICY xray_projection_read ON xray_coverage_projection FOR SELECT
  USING (tenant_id = current_setting('app.tenant_id', true) AND EXISTS (
    SELECT 1 FROM xray_coverage_region_scopes s WHERE s.tenant_id = xray_coverage_projection.tenant_id
      AND s.region_id = xray_coverage_projection.region_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active));
CREATE POLICY xray_audit_append ON xray_coverage_access_audit FOR INSERT
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true) AND principal_id = current_setting('app.principal_id', true));
