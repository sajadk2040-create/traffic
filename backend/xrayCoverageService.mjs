/**
 * Coverage-report service boundary. No HTTP route or database adapter is wired here.
 * The injected store is trusted infrastructure and must implement the documented transaction
 * contract, including server-side authentication and a durable audit insert in the same transaction.
 * Never pass a caller-supplied principal, tenant, role or permission as an authority.
 */
const allowedCoverage = new Set(['submitted', 'not_submitted', 'unknown']);
const allowedReview = new Set(['received', 'needs_correction', 'approved', 'rejected', 'withdrawn', 'none', 'unknown']);
const roles = new Set(['xray_coverage_manager', 'xray_outreach_officer']);
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 200;
const validText = (value, max) => typeof value === 'string' && value.length <= max;
const denied = () => new Error('access_denied');

/**
 * The store transaction must commit before returning and roll back on error.
 * listCoverage must apply tenant, region and deterministic ordering in the database. It must
 * return a completeness-aware status, not infer absence from incomplete records. All of these
 * conditions require real-adapter integration tests before exposing an endpoint.
 */
export async function getXrayCoveragePage(store, { sessionId, regionId, offset = 0, limit = 50 } = {}) {
  if (!store || typeof store.withTransaction !== 'function' || !validId(sessionId) || !validId(regionId) ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw denied();
  return store.withTransaction(async tx => {
    // Resolves a non-revoked, unexpired authenticated session and active account server-side.
    const principal = await tx.findActivePrincipal(sessionId);
    if (!principal || principal.active !== true || !validId(principal.id) || !validId(principal.tenantId) || !roles.has(principal.role)) throw denied();
    const authorized = await tx.hasCoverageScope({ principalId: principal.id, tenantId: principal.tenantId, regionId });
    if (authorized !== true) throw denied();
    const records = await tx.listCoverage({ tenantId: principal.tenantId, regionId, offset, limit });
    if (!Array.isArray(records) || records.length > limit) throw new Error('invalid_report_data');
    const items = records.map(record => {
      // Refuse cross-scope/malformed adapter output and project only required fields.
      if (!record || record.tenantId !== principal.tenantId || record.regionId !== regionId || !validId(record.propertyId) ||
          !validText(record.address, 500) || !allowedCoverage.has(record.coverageStatus) || !allowedReview.has(record.reviewStatus) ||
          (record.coverageStatus === 'not_submitted' && record.reviewStatus !== 'none') ||
          (record.coverageStatus === 'unknown' && record.reviewStatus !== 'unknown') ||
          (record.coverageStatus === 'submitted' && record.reviewStatus === 'none')) throw new Error('invalid_report_data');
      return { propertyId: record.propertyId, address: record.address, coverageStatus: record.coverageStatus, reviewStatus: record.reviewStatus };
    });
    // The tx must fail if audit cannot be persisted, and not expose data before commit succeeds.
    await tx.appendCoverageAudit({ tenantId: principal.tenantId, principalId: principal.id, regionId, action: 'coverage.list', offset, limit, count: items.length });
    return { regionId, offset, items };
  });
}
