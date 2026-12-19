/**
 * Unwired PostgreSQL adapter for getXrayCoveragePage. resolveActivePrincipal must verify
 * the server-side session, principal and role from authoritative state using this transaction;
 * it must never trust request headers or unverified client claims. This adapter is not deployed.
 */
export function createXrayCoveragePgStore({ pool, resolveActivePrincipal } = {}) {
  if (!pool || typeof pool.connect !== 'function' || typeof resolveActivePrincipal !== 'function') throw new Error('invalid_dependencies');
  return {
    async withTransaction(run) {
      const client = await pool.connect();
      let begun = false;
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        begun = true;
        let principal;
        const tx = {
          async findActivePrincipal(sessionId) {
            if (principal !== undefined) throw new Error('principal_already_resolved');
            principal = (await resolveActivePrincipal(client, sessionId)) ?? null;
            if (principal?.active === true && typeof principal.id === 'string' && principal.id && typeof principal.tenantId === 'string' && principal.tenantId) {
              await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.principal_id', $2, true)", [principal.tenantId, principal.id]);
            }
            return principal;
          },
          async hasCoverageScope({ principalId, tenantId, regionId }) {
            if (!principal || principal.id !== principalId || principal.tenantId !== tenantId) return false;
            const r = await client.query('SELECT 1 FROM xray_coverage_region_scopes WHERE tenant_id = $1 AND principal_id = $2 AND region_id = $3 AND active = TRUE', [tenantId, principalId, regionId]);
            return r.rows.length === 1;
          },
          async listCoverage({ tenantId, regionId, offset, limit }) {
            if (!principal || principal.tenantId !== tenantId) throw new Error('scope_mismatch');
            const result = await client.query(`
              SELECT p.tenant_id AS "tenantId", p.region_id AS "regionId", p.property_id AS "propertyId", p.address,
                CASE WHEN p.submission_seen THEN 'submitted'
                     WHEN r.inventory_complete AND r.submissions_complete AND r.valid_until > now() THEN 'not_submitted'
                     ELSE 'unknown' END AS "coverageStatus",
                CASE WHEN NOT (r.submissions_complete AND r.valid_until > now()) THEN 'unknown'
                     WHEN p.submission_seen THEN p.latest_review_status
                     WHEN r.inventory_complete THEN 'none'
                     ELSE 'unknown' END AS "reviewStatus"
              FROM xray_coverage_projection p
              JOIN xray_coverage_regions r ON r.tenant_id = p.tenant_id AND r.region_id = p.region_id
              WHERE p.tenant_id = $1 AND p.region_id = $2
              ORDER BY p.property_id ASC LIMIT $3 OFFSET $4`, [tenantId, regionId, limit, offset]);
            return result.rows;
          },
          async appendCoverageAudit({ tenantId, principalId, regionId, action, offset, limit, count }) {
            if (!principal || principal.tenantId !== tenantId || principal.id !== principalId) throw new Error('scope_mismatch');
            await client.query('INSERT INTO xray_coverage_access_audit (tenant_id, principal_id, region_id, action, page_offset, page_limit, result_count) VALUES ($1, $2, $3, $4, $5, $6, $7)', [tenantId, principalId, regionId, action, offset, limit, count]);
          },
        };
        const result = await run(tx);
        await client.query('COMMIT');
        begun = false;
        return result;
      } catch (error) {
        if (begun) { try { await client.query('ROLLBACK'); } catch { /* preserve original error */ } }
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
