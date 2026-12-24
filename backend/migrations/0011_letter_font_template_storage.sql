-- Isolated, UNWIRED font storage illustration. No HTTP route, real session resolver,
-- font sanitizer, document authorization, license review, provisioning or grants.
-- GUCs used by RLS are forgeable by a SQL user: they are not authentication.
-- Use only behind a trusted resolver and a restricted non-owner, non-BYPASSRLS role.
-- Sanitized assets must be written only by the publication service; RLS cannot
-- verify that binary data was sanitized or license rights are genuine.
CREATE TABLE IF NOT EXISTS letter_font_scopes (
  tenant_id TEXT NOT NULL, org_id TEXT NOT NULL, principal_id TEXT NOT NULL,
  can_manage BOOLEAN NOT NULL DEFAULT FALSE, can_read BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  lock_guard BOOLEAN NOT NULL DEFAULT FALSE CHECK (lock_guard = FALSE),
  PRIMARY KEY (tenant_id, org_id, principal_id)
);
CREATE TABLE IF NOT EXISTS letter_font_licenses (
  tenant_id TEXT NOT NULL, org_id TEXT NOT NULL, license_id TEXT NOT NULL,
  family TEXT NOT NULL CHECK (family = 'B Mitra'),
  status TEXT NOT NULL CHECK (status IN ('approved', 'revoked')),
  organization_use BOOLEAN NOT NULL, web_distribution BOOLEAN NOT NULL,
  pdf_render BOOLEAN NOT NULL DEFAULT FALSE, word_embed BOOLEAN NOT NULL DEFAULT FALSE,
  lock_guard BOOLEAN NOT NULL DEFAULT FALSE CHECK (lock_guard = FALSE),
  PRIMARY KEY (tenant_id, org_id, license_id)
);
-- A privileged provisioning process must create this row before any publication.
-- Locking the pre-existing row serializes competing first publications too.
CREATE TABLE IF NOT EXISTS letter_font_heads (
  tenant_id TEXT NOT NULL, org_id TEXT NOT NULL,
  current_version INTEGER NOT NULL DEFAULT 0 CHECK (current_version >= 0),
  PRIMARY KEY (tenant_id, org_id)
);
CREATE TABLE IF NOT EXISTS letter_font_versions (
  tenant_id TEXT NOT NULL, org_id TEXT NOT NULL, version INTEGER NOT NULL CHECK (version > 0),
  family TEXT NOT NULL CHECK (family = 'B Mitra'), license_id TEXT NOT NULL,
  regular BYTEA NOT NULL CHECK (octet_length(regular) BETWEEN 48 AND 2097152 AND substring(regular FROM 1 FOR 4) = decode('774f4632','hex')),
  bold BYTEA NOT NULL CHECK (octet_length(bold) BETWEEN 48 AND 2097152 AND substring(bold FROM 1 FOR 4) = decode('774f4632','hex')),
  organization_use BOOLEAN NOT NULL, web_distribution BOOLEAN NOT NULL,
  pdf_render BOOLEAN NOT NULL, word_embed BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, org_id, version),
  FOREIGN KEY (tenant_id, org_id, license_id) REFERENCES letter_font_licenses (tenant_id, org_id, license_id),
  FOREIGN KEY (tenant_id, org_id) REFERENCES letter_font_heads (tenant_id, org_id)
);
CREATE TABLE IF NOT EXISTS letter_font_audit (
  audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL, org_id TEXT NOT NULL, principal_id TEXT NOT NULL,
  document_id TEXT, version INTEGER NOT NULL CHECK (version > 0), license_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('letter_font.publish', 'letter_font.read')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((action = 'letter_font.publish' AND document_id IS NULL) OR (action = 'letter_font.read' AND document_id IS NOT NULL))
);
ALTER TABLE letter_font_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_font_scopes FORCE ROW LEVEL SECURITY;
ALTER TABLE letter_font_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_font_licenses FORCE ROW LEVEL SECURITY;
ALTER TABLE letter_font_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_font_heads FORCE ROW LEVEL SECURITY;
ALTER TABLE letter_font_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_font_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE letter_font_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_font_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY letter_font_scope_read ON letter_font_scopes FOR SELECT USING (
  tenant_id = current_setting('app.tenant_id', true) AND principal_id = current_setting('app.principal_id', true)
);
-- Only UPDATE(lock_guard) may be granted to the application, enabling FOR SHARE
-- to serialize scope revocation; broad UPDATE would permit privilege escalation.
CREATE POLICY letter_font_scope_lock ON letter_font_scopes FOR UPDATE USING (
  tenant_id = current_setting('app.tenant_id', true) AND principal_id = current_setting('app.principal_id', true)
) WITH CHECK (
  tenant_id = current_setting('app.tenant_id', true) AND principal_id = current_setting('app.principal_id', true)
);
CREATE POLICY letter_font_license_read ON letter_font_licenses FOR SELECT USING (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_licenses.tenant_id AND s.org_id = letter_font_licenses.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND (s.can_manage OR s.can_read))
);
-- PostgreSQL applies UPDATE RLS to SELECT FOR SHARE. The app role may be
-- granted UPDATE(lock_guard) only (never UPDATE on license rights/status); the
-- CHECK constraint fixes lock_guard at FALSE. This policy permits the row lock,
-- not license provisioning or revision. Broad UPDATE grants are unsafe.
CREATE POLICY letter_font_license_lock ON letter_font_licenses FOR UPDATE USING (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_licenses.tenant_id AND s.org_id = letter_font_licenses.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND (s.can_manage OR s.can_read))
) WITH CHECK (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_licenses.tenant_id AND s.org_id = letter_font_licenses.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND (s.can_manage OR s.can_read))
);
CREATE POLICY letter_font_head_read ON letter_font_heads FOR SELECT USING (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_heads.tenant_id AND s.org_id = letter_font_heads.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND s.can_manage)
);
CREATE POLICY letter_font_head_update ON letter_font_heads FOR UPDATE USING (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_heads.tenant_id AND s.org_id = letter_font_heads.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND s.can_manage)
) WITH CHECK (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_heads.tenant_id AND s.org_id = letter_font_heads.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND s.can_manage)
);
CREATE POLICY letter_font_version_read ON letter_font_versions FOR SELECT USING (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_versions.tenant_id AND s.org_id = letter_font_versions.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND (s.can_manage OR s.can_read))
);
CREATE POLICY letter_font_version_insert ON letter_font_versions FOR INSERT WITH CHECK (
  tenant_id = current_setting('app.tenant_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_versions.tenant_id AND s.org_id = letter_font_versions.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND s.can_manage)
);
CREATE POLICY letter_font_audit_append ON letter_font_audit FOR INSERT WITH CHECK (
  tenant_id = current_setting('app.tenant_id', true) AND principal_id = current_setting('app.principal_id', true) AND EXISTS (SELECT 1 FROM letter_font_scopes s WHERE s.tenant_id = letter_font_audit.tenant_id AND s.org_id = letter_font_audit.org_id AND s.principal_id = current_setting('app.principal_id', true) AND s.active AND (s.can_manage OR s.can_read))
);
-- No scope/license provisioning or rights changes, font UPDATE/DELETE, audit SELECT/UPDATE/DELETE,
-- or head INSERT policy for the app. RLS is defense in depth, not identity or ACL.
