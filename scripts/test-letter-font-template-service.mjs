import assert from 'node:assert/strict';
import { publishLetterFontTemplate, readLetterFontVersion, MAX_LETTER_FONT_BYTES } from '../backend/letterFontTemplateService.mjs';

const bytes = () => Uint8Array.from([0x77, 0x4f, 0x46, 0x32, ...Array(44).fill(1)]);
const approved = { id: 'license-1', tenantId: 'tenant-1', orgId: 'org-1', status: 'approved', family: 'B Mitra', organizationUse: true, webDistribution: true, pdfRender: false, wordEmbed: false };
const request = () => ({ sessionId: 'session-1', orgId: 'org-1', licenseId: 'license-1', expectedVersion: 0, regular: bytes(), bold: bytes() });
function makeStore() {
  const state = { version: 0, assets: [], audits: [] }, trace = [];
  let allowed = true, active = true, license = { ...approved }, auditFails = false;
  const store = {
    state, trace,
    setAllowed: v => { allowed = v; }, setActive: v => { active = v; }, setLicense: v => { license = v; }, setAuditFails: v => { auditFails = v; },
    async withTransaction(work) {
      const draft = structuredClone(state);
      const tx = {
        async findActivePrincipal(sessionId) { trace.push(['principal', sessionId]); return active && sessionId === 'session-1' ? { id: 'person-1', tenantId: 'tenant-1', active: true } : null; },
        async canManageCorrespondenceFonts(scope) { trace.push(['scope', scope]); return allowed && scope.tenantId === 'tenant-1' && scope.orgId === 'org-1'; },
        async findApprovedFontLicense(arg) { trace.push(['license', arg.lock]); return license; },
        async lockFontTemplate(scope) { trace.push(['lock', scope]); return draft.version; },
        async canViewCorrespondenceFont(scope) { return allowed && scope.tenantId === 'tenant-1' && scope.orgId === 'org-1' && scope.documentId === 'doc-1' && scope.version === 1; },
        async findFontVersion({ tenantId, orgId, version }) { return draft.assets.find(asset => asset.tenantId === tenantId && asset.orgId === orgId && asset.version === version) ?? null; },
        async insertFontVersion(data) { draft.assets.push(data); return true; },
        async activateFontVersion({ version, expectedVersion }) { assert.equal(expectedVersion, draft.version); draft.version = version; return true; },
        async appendFontAudit(data) { if (auditFails) throw new Error('audit_failed'); draft.audits.push(data); return true; },
      };
      const result = await work(tx);
      Object.assign(state, draft);
      return result;
    },
  };
  return store;
}
function makeSanitizer() {
  let calls = [];
  return { get calls() { return calls; }, async sanitize({ bytes: input, expectedFamily, expectedFace }) { calls.push({ expectedFamily, expectedFace }); return { ok: true, family: 'B Mitra', face: expectedFace, variable: false, bytes: Uint8Array.from(input) }; } };
}
const store = makeStore(), sanitizer = makeSanitizer();
assert.deepEqual(await publishLetterFontTemplate(store, sanitizer, request()), { orgId: 'org-1', version: 1, family: 'B Mitra' });
assert.deepEqual(sanitizer.calls.map(item => item.expectedFace), ['regular', 'bold']);
assert.deepEqual(store.trace.filter(item => item[0] === 'license').map(item => item[1]), [false, true]);
assert.equal(store.state.version, 1);
assert.equal(store.state.assets.length, 1);
assert.deepEqual(store.state.assets[0].licenseGrants, { organizationUse: true, webDistribution: true, pdfRender: false, wordEmbed: false });
assert.deepEqual(store.state.audits[0], { tenantId: 'tenant-1', orgId: 'org-1', principalId: 'person-1', action: 'letter_font.publish', version: 1, licenseId: 'license-1' });
assert.equal(Object.hasOwn(store.state.audits[0], 'regular'), false);
const download = await readLetterFontVersion(store, { sessionId: 'session-1', orgId: 'org-1', documentId: 'doc-1', version: 1 });
assert.equal(download.version, 1); assert.deepEqual(download.regular, bytes());
download.regular[0] = 0; // callers cannot mutate persisted bytes
assert.deepEqual(store.state.assets[0].regular, bytes());
await assert.rejects(readLetterFontVersion(store, { sessionId: 'session-1', orgId: 'org-1', documentId: 'other-doc', version: 1 }), /access_denied/);
await assert.rejects(readLetterFontVersion(store, { sessionId: 'session-1', orgId: 'org-2', documentId: 'doc-1', version: 1 }), /access_denied/);
store.setLicense({ ...approved, status: 'revoked' });
await assert.rejects(readLetterFontVersion(store, { sessionId: 'session-1', orgId: 'org-1', documentId: 'doc-1', version: 1 }), /access_denied/);
store.setLicense({ ...approved });
store.setAuditFails(true);
await assert.rejects(readLetterFontVersion(store, { sessionId: 'session-1', orgId: 'org-1', documentId: 'doc-1', version: 1 }), /audit_failed/);
store.setAuditFails(false);


await assert.rejects(publishLetterFontTemplate(store, sanitizer, request()), /template_version_conflict/);
assert.equal(store.state.assets.length, 1);
const unauthorized = makeStore(), untouched = makeSanitizer(); unauthorized.setAllowed(false);
await assert.rejects(publishLetterFontTemplate(unauthorized, untouched, request()), /access_denied/);
assert.equal(untouched.calls.length, 0);
await assert.rejects(publishLetterFontTemplate(makeStore(), makeSanitizer(), { ...request(), orgId: 'org-2' }), /access_denied/);
await assert.rejects(publishLetterFontTemplate(makeStore(), makeSanitizer(), { ...request(), regular: new Uint8Array(MAX_LETTER_FONT_BYTES + 1) }), /access_denied/);
await assert.rejects(publishLetterFontTemplate(makeStore(), makeSanitizer(), { ...request(), bold: Uint8Array.from([1, 2, 3]) }), /access_denied/);
const invalidLicense = makeStore(); invalidLicense.setLicense({ ...approved, webDistribution: false });
await assert.rejects(publishLetterFontTemplate(invalidLicense, makeSanitizer(), request()), /access_denied/);
const wrongTenant = makeStore(); wrongTenant.setLicense({ ...approved, tenantId: 'other' });
await assert.rejects(publishLetterFontTemplate(wrongTenant, makeSanitizer(), request()), /access_denied/);
const wrongFace = { async sanitize({ bytes: input }) { return { ok: true, family: 'B Mitra', face: 'regular', variable: false, bytes: input }; } };
const invalid = makeStore(); await assert.rejects(publishLetterFontTemplate(invalid, wrongFace, request()), /font_validation_failed/); assert.equal(invalid.state.version, 0);
const audit = makeStore(); audit.setAuditFails(true); await assert.rejects(publishLetterFontTemplate(audit, makeSanitizer(), request()), /audit_failed/); assert.deepEqual(audit.state, { version: 0, assets: [], audits: [] });
const revoked = makeStore(); const reauthSanitizer = { async sanitize({ bytes: input, expectedFace }) { if (expectedFace === 'bold') revoked.setActive(false); return { ok: true, family: 'B Mitra', face: expectedFace, variable: false, bytes: input }; } };
await assert.rejects(publishLetterFontTemplate(revoked, reauthSanitizer, request()), /access_denied/); assert.equal(revoked.state.version, 0);
const revokedLicense = makeStore(); const revokedLicenseSanitizer = { async sanitize({ bytes: input, expectedFace }) { if (expectedFace === 'bold') revokedLicense.setLicense({ ...approved, status: 'revoked' }); return { ok: true, family: 'B Mitra', face: expectedFace, variable: false, bytes: input }; } };
await assert.rejects(publishLetterFontTemplate(revokedLicense, revokedLicenseSanitizer, request()), /access_denied/); assert.equal(revokedLicense.state.version, 0);
const wrongFamily = makeStore(); wrongFamily.setLicense({ ...approved, family: 'Other Font' });
await assert.rejects(publishLetterFontTemplate(wrongFamily, makeSanitizer(), request()), /access_denied/);
const deniedAgain = makeStore();
const recheckScope = { async sanitize({ bytes: input, expectedFace }) { if (expectedFace === 'bold') deniedAgain.setAllowed(false); return { ok: true, family: 'B Mitra', face: expectedFace, variable: false, bytes: input }; } };
await assert.rejects(publishLetterFontTemplate(deniedAgain, recheckScope, request()), /access_denied/);
assert.equal(deniedAgain.state.version, 0);
const badSanitizer = { async sanitize() { throw new Error('internal filename must not escape'); } };
await assert.rejects(publishLetterFontTemplate(makeStore(), badSanitizer, request()), error => error.message === 'font_validation_failed');
const variableFont = { async sanitize({ bytes: input, expectedFace }) { return { ok: true, family: 'B Mitra', face: expectedFace, variable: true, bytes: input }; } };
await assert.rejects(publishLetterFontTemplate(makeStore(), variableFont, request()), /font_validation_failed/);
console.log('✓ font template boundary: scoped publication/read, licensing, sanitizer, version and audit (mocked only)');
