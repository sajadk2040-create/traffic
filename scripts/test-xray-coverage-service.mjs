import assert from 'node:assert/strict';
import { getXrayCoveragePage } from '../backend/xrayCoverageService.mjs';

const sessionId = 'session-1', regionId = 'region-1';
const principal = { id: 'manager-1', tenantId: 'tenant-1', role: 'xray_coverage_manager', active: true };
const row = { tenantId: principal.tenantId, regionId, propertyId: 'prop-1', address: 'نشانی فرضی', coverageStatus: 'submitted', reviewStatus: 'received', secretPlan: 'must not be returned' };
function fakeStore({ who = principal, scope = true, records = [row], auditFails = false, commitFails = false } = {}) {
  const calls = [];
  return { calls, async withTransaction(fn) {
    calls.push('begin');
    const tx = {
      async findActivePrincipal(id) { calls.push(['principal', id]); return who; },
      async hasCoverageScope(args) { calls.push(['scope', args]); return scope; },
      async listCoverage(args) { calls.push(['query', args]); return records; },
      async appendCoverageAudit(args) { calls.push(['audit', args]); if (auditFails) throw new Error('audit_unavailable'); },
    };
    try { const result = await fn(tx); if (commitFails) throw new Error('commit_failed'); calls.push('commit'); return result; }
    catch (e) { calls.push('rollback'); throw e; }
  } };
}
let store = fakeStore();
const page = await getXrayCoveragePage(store, { sessionId, regionId, limit: 10 });
assert.deepEqual(page, { regionId, offset: 0, items: [{ propertyId: 'prop-1', address: 'نشانی فرضی', coverageStatus: 'submitted', reviewStatus: 'received' }] });
assert.equal(store.calls.at(-1), 'commit');
assert.deepEqual(store.calls.find(x => x[0] === 'query')[1], { tenantId: 'tenant-1', regionId, offset: 0, limit: 10 });
assert.equal(JSON.stringify(store.calls.find(x => x[0] === 'audit')).includes('نشانی'), false);
for (const who of [null, { ...principal, active: false }, { ...principal, role: 'citizen' }, { ...principal, tenantId: '' }]) {
  store = fakeStore({ who });
  await assert.rejects(getXrayCoveragePage(store, { sessionId, regionId }), /access_denied/);
  assert.equal(store.calls.some(x => x[0] === 'query'), false);
}
store = fakeStore({ scope: false });
await assert.rejects(getXrayCoveragePage(store, { sessionId, regionId }), /access_denied/);
assert.equal(store.calls.some(x => x[0] === 'query'), false);
for (const bad of [
  { ...row, tenantId: 'other' }, { ...row, regionId: 'other' }, { ...row, reviewStatus: 'none' },
  { ...row, coverageStatus: 'not_submitted', reviewStatus: 'received' }, { ...row, coverageStatus: 'unknown', reviewStatus: 'approved' },
  { ...row, address: '<'.repeat(501) },
]) {
  store = fakeStore({ records: [bad] });
  await assert.rejects(getXrayCoveragePage(store, { sessionId, regionId }), /invalid_report_data/);
  assert.equal(store.calls.at(-1), 'rollback');
  assert.equal(store.calls.some(x => x[0] === 'audit'), false);
}
for (const options of [{ auditFails: true }, { commitFails: true }]) {
  store = fakeStore(options);
  await assert.rejects(getXrayCoveragePage(store, { sessionId, regionId }));
  assert.equal(store.calls.at(-1), 'rollback');
}
await assert.rejects(getXrayCoveragePage(fakeStore(), { sessionId, regionId, limit: 101 }), /access_denied/);
await assert.rejects(getXrayCoveragePage(fakeStore(), { sessionId, regionId, offset: -1 }), /access_denied/);
await assert.rejects(getXrayCoveragePage(fakeStore(), { sessionId: '', regionId }), /access_denied/);
console.log('✓ X-Ray coverage service contract: scope, redaction, audit and fail-closed transactions');
