/**
 * UNWIRED reference PostgreSQL adapter. It is not an auth provider and does not
 * expose an endpoint. The three injected callbacks are trusted infrastructure:
 * resolveActivePrincipal must authenticate the session in this transaction;
 * mayManage must prove the correspondence-font management permission for the
 * authenticated principal/org; mayReadDocumentVersion must verify current read
 * permission AND that this exact document references this exact font version.
 * The callbacks must protect authorization rows against revocation until commit.
 * A separate trusted process provisions scopes, heads and reviewed licenses.
 * App SQL access, RLS GUCs and the callbacks must never be exposed to clients.
 */
export function createLetterFontTemplatePgStore({ pool, resolveActivePrincipal, mayManage, mayReadDocumentVersion } = {}) {
  if (!pool || typeof pool.connect !== 'function' || typeof resolveActivePrincipal !== 'function' || typeof mayManage !== 'function' || typeof mayReadDocumentVersion !== 'function') throw new Error('invalid_dependencies');
  return {
    async withTransaction(run) {
      const client = await pool.connect(); let begun = false, principal;
      let managedOrg = null, readable = null, lockedHead = null, lockedLicense = null, insertedVersion = null, activatedVersion = null, readAsset = null;
      const assertPrincipal = scope => { if (!principal || principal.active !== true || principal.tenantId !== scope.tenantId || principal.id !== scope.principalId) throw new Error('scope_mismatch'); };
      const assertTenant = tenantId => { if (!principal || principal.active !== true || principal.tenantId !== tenantId) throw new Error('scope_mismatch'); };
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE'); begun = true;
        const tx = {
          async findActivePrincipal(sessionId) {
            if (principal !== undefined) throw new Error('principal_already_resolved');
            principal = (await resolveActivePrincipal(client, sessionId)) ?? null;
            if (principal?.active === true && typeof principal.id === 'string' && principal.id && typeof principal.tenantId === 'string' && principal.tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.principal_id', $2, true)", [principal.tenantId, principal.id]);
            return principal;
          },
          async canManageCorrespondenceFonts(scope) {
            managedOrg = null; assertPrincipal(scope);
            const rows = await client.query('SELECT 1 FROM letter_font_scopes WHERE tenant_id = $1 AND org_id = $2 AND principal_id = $3 AND active AND can_manage FOR SHARE', [scope.tenantId, scope.orgId, scope.principalId]);
            if (rows.rowCount !== 1 || await mayManage(client, scope) !== true) return false;
            managedOrg = scope.orgId; return true;
          },
          async canViewCorrespondenceFont(scope) {
            readable = null; readAsset = null; assertPrincipal(scope);
            const rows = await client.query('SELECT 1 FROM letter_font_scopes WHERE tenant_id = $1 AND org_id = $2 AND principal_id = $3 AND active AND (can_read OR can_manage) FOR SHARE', [scope.tenantId, scope.orgId, scope.principalId]);
            if (rows.rowCount !== 1 || await mayReadDocumentVersion(client, scope) !== true) return false;
            readable = { orgId: scope.orgId, documentId: scope.documentId, version: scope.version }; return true;
          },
          async findApprovedFontLicense(scope) {
            assertPrincipal(scope);
            if (managedOrg !== scope.orgId && readable?.orgId !== scope.orgId) throw new Error('scope_mismatch');
            if (scope.lock) lockedLicense = null;
            const query = `SELECT license_id AS id, tenant_id AS "tenantId", org_id AS "orgId", family, status, organization_use AS "organizationUse", web_distribution AS "webDistribution", pdf_render AS "pdfRender", word_embed AS "wordEmbed" FROM letter_font_licenses WHERE tenant_id = $1 AND org_id = $2 AND license_id = $3${scope.lock ? ' FOR SHARE' : ''}`;
            const result = await client.query(query, [scope.tenantId, scope.orgId, scope.licenseId]);
            if (scope.lock && result.rowCount === 1) lockedLicense = { orgId: scope.orgId, licenseId: scope.licenseId };
            return result.rows[0] ?? null;
          },
          async lockFontTemplate({ tenantId, orgId }) {
            assertTenant(tenantId); if (managedOrg !== orgId || lockedLicense?.orgId !== orgId) throw new Error('scope_mismatch');
            const result = await client.query('SELECT current_version FROM letter_font_heads WHERE tenant_id = $1 AND org_id = $2 FOR UPDATE', [tenantId, orgId]);
            if (result.rowCount !== 1) throw new Error('font_template_not_provisioned');
            lockedHead = { orgId, version: result.rows[0].current_version }; return lockedHead.version;
          },
          async insertFontVersion(data) {
            assertTenant(data.tenantId);
            if (managedOrg !== data.orgId || lockedHead?.orgId !== data.orgId || data.version !== lockedHead.version + 1 || lockedLicense?.orgId !== data.orgId || lockedLicense.licenseId !== data.licenseId) throw new Error('scope_mismatch');
            const r = await client.query('INSERT INTO letter_font_versions (tenant_id, org_id, version, family, license_id, regular, bold, organization_use, web_distribution, pdf_render, word_embed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [data.tenantId, data.orgId, data.version, data.family, data.licenseId, Buffer.from(data.regular), Buffer.from(data.bold), data.licenseGrants.organizationUse, data.licenseGrants.webDistribution, data.licenseGrants.pdfRender, data.licenseGrants.wordEmbed]);
            if (r.rowCount === 1) insertedVersion = data.version;
            return r.rowCount === 1;
          },
          async activateFontVersion({ tenantId, orgId, version, expectedVersion }) {
            assertTenant(tenantId);
            if (managedOrg !== orgId || lockedHead?.orgId !== orgId || lockedHead.version !== expectedVersion || insertedVersion !== version) throw new Error('scope_mismatch');
            const r = await client.query('UPDATE letter_font_heads SET current_version = $3 WHERE tenant_id = $1 AND org_id = $2 AND current_version = $4', [tenantId, orgId, version, expectedVersion]);
            if (r.rowCount === 1) activatedVersion = version;
            return r.rowCount === 1;
          },
          async findFontVersion({ tenantId, orgId, version }) {
            assertTenant(tenantId); if (readable?.orgId !== orgId || readable.version !== version) throw new Error('scope_mismatch');
            const result = await client.query(`SELECT v.tenant_id AS "tenantId", v.org_id AS "orgId", v.version, v.family, v.license_id AS "licenseId", v.regular, v.bold
              FROM letter_font_versions v JOIN letter_font_licenses l ON l.tenant_id = v.tenant_id AND l.org_id = v.org_id AND l.license_id = v.license_id
              WHERE v.tenant_id = $1 AND v.org_id = $2 AND v.version = $3 AND l.status = 'approved' AND l.organization_use AND l.web_distribution`, [tenantId, orgId, version]);
            const asset = result.rows[0] ?? null;
            readAsset = asset ? { orgId, version, licenseId: asset.licenseId } : null;
            return asset;
          },
          async appendFontAudit(data) {
            assertPrincipal(data);
            const publish = data.action === 'letter_font.publish' && managedOrg === data.orgId && activatedVersion === data.version && lockedLicense?.orgId === data.orgId && lockedLicense?.licenseId === data.licenseId;
            const read = data.action === 'letter_font.read' && readable?.orgId === data.orgId && readable.documentId === data.documentId && readable.version === data.version && readAsset?.orgId === data.orgId && readAsset.version === data.version && readAsset.licenseId === data.licenseId && lockedLicense?.orgId === data.orgId && lockedLicense?.licenseId === data.licenseId;
            if (!publish && !read) throw new Error('scope_mismatch');
            const r = await client.query('INSERT INTO letter_font_audit (tenant_id, org_id, principal_id, document_id, version, license_id, action) VALUES ($1,$2,$3,$4,$5,$6,$7)', [data.tenantId, data.orgId, data.principalId, data.documentId ?? null, data.version, data.licenseId, data.action]);
            return r.rowCount === 1;
          },
        };
        const result = await run(tx); await client.query('COMMIT'); begun = false; return result;
      } catch (error) {
        if (begun) { try { await client.query('ROLLBACK'); } catch { /* preserve original error */ } }
        throw error;
      } finally { client.release(); }
    },
  };
}
