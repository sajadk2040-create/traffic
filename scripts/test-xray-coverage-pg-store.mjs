import assert from 'node:assert/strict';
import { createXrayCoveragePgStore } from '../backend/xrayCoveragePgStore.mjs';
import { getXrayCoveragePage } from '../backend/xrayCoverageService.mjs';
const principal = { id: 'manager-1', tenantId: 'tenant-1', role: 'xray_coverage_manager', active: true };
const row = { tenantId: 'tenant-1', regionId: 'r1', propertyId: 'p1', address: 'نشانی نمونه', coverageStatus: 'submitted', reviewStatus: 'received' };
function fixture({ scope = true, auditFailure = false, commitFailure = false, auth = principal } = {}) {
  const calls = []; let released = false;
  const client = {
    async query(sql, args = []) {
      calls.push({ sql, args });
      if (sql.startsWith('SELECT 1 FROM xray_coverage_region_scopes')) return { rows: scope ? [{ '?column?': 1 }] : [] };
      if (sql.includes('FROM xray_coverage_projection p')) return { rows: [row] };
      if (sql.startsWith('INSERT INTO xray_coverage_access_audit') && auditFailure) throw new Error('audit_failure');
      if (sql === 'COMMIT' && commitFailure) throw new Error('commit_failure');
      return { rows: [] };
    },
    release() { released = true; },
  };
  const pool = { async connect() { return client; } };
  const store = createXrayCoveragePgStore({ pool, async resolveActivePrincipal(c, sid) { assert.equal(c, client); assert.equal(sid, 'sid'); return auth; } });
  return { calls, store, isReleased: () => released };
}
const request = { sessionId: 'sid', regionId: 'r1', limit: 10 };
let f = fixture();
assert.deepEqual(await getXrayCoveragePage(f.store, request), { regionId: 'r1', offset: 0, items: [{ propertyId: 'p1', address: 'نشانی نمونه', coverageStatus: 'submitted', reviewStatus: 'received' }] });
assert.equal(f.calls[0].sql, 'BEGIN ISOLATION LEVEL SERIALIZABLE');
assert.deepEqual(f.calls.find(c => c.sql.includes('set_config')).args, ['tenant-1', 'manager-1']);
assert.deepEqual(f.calls.find(c => c.sql.includes('FROM xray_coverage_projection p')).args, ['tenant-1', 'r1', 10, 0]);
assert.deepEqual(f.calls.find(c => c.sql.startsWith('INSERT INTO xray_coverage_access_audit')).args, ['tenant-1', 'manager-1', 'r1', 'coverage.list', 0, 10, 1]);
assert.equal(f.calls.at(-1).sql, 'COMMIT'); assert.equal(f.isReleased(), true);
for (const opts of [{ auth: null }, { scope: false }, { auditFailure: true }, { commitFailure: true }]) {
  f = fixture(opts);
  await assert.rejects(getXrayCoveragePage(f.store, request));
  assert.equal(f.calls.at(-1).sql, 'ROLLBACK'); assert.equal(f.isReleased(), true);
  if (opts.scope === false || opts.auth === null) assert.equal(f.calls.some(c => c.sql.includes('FROM xray_coverage_projection p')), false);
}
assert.throws(() => createXrayCoveragePgStore({}), /invalid_dependencies/);
console.log('✓ X-Ray PostgreSQL adapter contract with mocked client (not real PostgreSQL)');
