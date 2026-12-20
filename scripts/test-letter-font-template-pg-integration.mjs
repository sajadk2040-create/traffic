// Explicitly restricted to a disposable loopback test database; not an auth test.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createLetterFontTemplatePgStore } from '../backend/letterFontTemplatePgStore.mjs';
import { publishLetterFontTemplate, readLetterFontVersion } from '../backend/letterFontTemplateService.mjs';

const raw = process.env.PG_TEST_DATABASE_URL;
if (!raw || process.env.LETTER_FONT_PG_TEST_CONFIRM !== 'isolated_database_only') throw new Error('Explicit isolated database confirmation required');
const url = new URL(raw);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/letter_font_integration_test') throw new Error('Only local letter_font_integration_test database is permitted');
const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { Pool } = require('pg');
const admin = new Pool({ connectionString: raw, max: 6 });
const suffix = crypto.randomBytes(8).toString('hex');
const schema = `letter_font_test_${suffix}`, role = `letter_font_app_${suffix}`, qSchema = `"${schema}"`, qRole = `"${role}"`;
let createdRole = false, createdSchema = false;
let appDbPool;
try {
  const identity = await admin.query("SELECT current_database() AS db, current_setting('is_superuser') AS superuser");
  assert.deepEqual(identity.rows[0], { db: 'letter_font_integration_test', superuser: 'on' });
  await admin.query(`CREATE ROLE ${qRole} NOLOGIN NOSUPERUSER NOBYPASSRLS`); createdRole = true;
  await admin.query(`CREATE SCHEMA ${qSchema}`); createdSchema = true;
  const setup = await admin.connect();
  try {
    await setup.query(`SET search_path TO ${qSchema}, pg_catalog`);
    await setup.query(await fs.readFile(new URL('../backend/migrations/0011_letter_font_template_storage.sql', import.meta.url), 'utf8'));
    await setup.query(`INSERT INTO letter_font_scopes (tenant_id,org_id,principal_id,can_manage,can_read,active) VALUES ('t1','o1','manager',true,false,true), ('t1','o1','reader',false,true,true), ('t1','o2','other',true,true,true), ('t2','o1','other-tenant',true,true,true)`);
    await setup.query(`INSERT INTO letter_font_licenses (tenant_id,org_id,license_id,family,status,organization_use,web_distribution) VALUES ('t1','o1','l1','B Mitra','approved',true,true), ('t1','o2','l2','B Mitra','approved',true,true), ('t2','o1','l3','B Mitra','approved',true,true)`);
    await setup.query(`INSERT INTO letter_font_heads VALUES ('t1','o1',0), ('t1','o2',0), ('t2','o1',0)`);
    await setup.query(`GRANT USAGE ON SCHEMA ${qSchema} TO ${qRole}`);
    await setup.query(`GRANT SELECT ON letter_font_scopes, letter_font_licenses, letter_font_heads, letter_font_versions TO ${qRole}`);
    await setup.query(`GRANT UPDATE (lock_guard) ON letter_font_licenses, letter_font_scopes TO ${qRole}`);
    await setup.query(`GRANT UPDATE (current_version) ON letter_font_heads TO ${qRole}`);
    await setup.query(`GRANT INSERT ON letter_font_versions, letter_font_audit TO ${qRole}`);
  } finally { setup.release(); }
  appDbPool = new Pool({ connectionString: raw, max: 6 });
  const appPool = { async connect() {
    const client = await appDbPool.connect();
    try { await client.query(`SET search_path TO ${qSchema}, pg_catalog`); await client.query(`SET ROLE ${qRole}`); return client; }
    catch (error) { client.release(); throw error; }
  } };
  // These test callbacks are deliberately synthetic, NOT real auth or ACL.
  let manageAllowed = true, documentAllowed = true;
  const store = createLetterFontTemplatePgStore({ pool: appPool,
    resolveActivePrincipal: async (_client, sid) => ['manager', 'reader', 'other'].includes(sid) ? { id: sid, tenantId: 't1', active: true } : null,
    mayManage: async (_client, scope) => manageAllowed && ((scope.principalId === 'manager' && scope.orgId === 'o1') || (scope.principalId === 'other' && scope.orgId === 'o2')),
    mayReadDocumentVersion: async (_client, scope) => documentAllowed && scope.principalId === 'reader' && scope.orgId === 'o1' && scope.documentId === 'doc-1' && scope.version >= 1,
  });
  const rawFont = Uint8Array.from([0x77, 0x4f, 0x46, 0x32, ...Array(44).fill(1)]);
  const sanitizer = { async sanitize({ bytes, expectedFace }) { return { ok: true, family: 'B Mitra', face: expectedFace, variable: false, bytes }; } };
  const req = { sessionId: 'manager', orgId: 'o1', licenseId: 'l1', expectedVersion: 0, regular: rawFont, bold: rawFont };
  const published = await publishLetterFontTemplate(store, sanitizer, req);
  assert.equal(published.version, 1);
  const found = await readLetterFontVersion(store, { sessionId: 'reader', orgId: 'o1', documentId: 'doc-1', version: 1 });
  assert.equal(found.version, 1); assert.deepEqual(found.regular, rawFont);
  await assert.rejects(publishLetterFontTemplate(store, sanitizer, { ...req, sessionId: 'reader', expectedVersion: 1 }), /access_denied/);
  await assert.rejects(publishLetterFontTemplate(store, sanitizer, { ...req, orgId: 'o2' }), /access_denied/);
  await assert.rejects(readLetterFontVersion(store, { sessionId: 'reader', orgId: 'o1', documentId: 'other-doc', version: 1 }), /access_denied/);
  documentAllowed = false;
  await assert.rejects(readLetterFontVersion(store, { sessionId: 'reader', orgId: 'o1', documentId: 'doc-1', version: 1 }), /access_denied/);
  documentAllowed = true; manageAllowed = false;
  await assert.rejects(publishLetterFontTemplate(store, sanitizer, { ...req, expectedVersion: 1 }), /access_denied/);
  manageAllowed = true;
  const control = await admin.connect();
  try {
    await control.query('RESET ROLE'); await control.query(`SET search_path TO ${qSchema}, pg_catalog`);
    let check = await control.query("SELECT current_version FROM letter_font_heads WHERE tenant_id='t1' AND org_id='o1'"); assert.equal(check.rows[0].current_version, 1);
    let audit = await control.query('SELECT count(*)::int AS n FROM letter_font_audit'); assert.equal(audit.rows[0].n, 2);
    await control.query(`REVOKE INSERT ON letter_font_audit FROM ${qRole}`);
    await assert.rejects(publishLetterFontTemplate(store, sanitizer, { ...req, expectedVersion: 1 }));
    check = await control.query("SELECT current_version FROM letter_font_heads WHERE tenant_id='t1' AND org_id='o1'"); assert.equal(check.rows[0].current_version, 1);
    audit = await control.query('SELECT count(*)::int AS n FROM letter_font_audit'); assert.equal(audit.rows[0].n, 2);
    check = await control.query("SELECT count(*)::int AS n FROM letter_font_versions WHERE tenant_id='t1' AND org_id='o1'"); assert.equal(check.rows[0].n, 1);
    await assert.rejects(readLetterFontVersion(store, { sessionId: 'reader', orgId: 'o1', documentId: 'doc-1', version: 1 }));
    await control.query(`GRANT INSERT ON letter_font_audit TO ${qRole}`);
    await control.query("UPDATE letter_font_licenses SET status='revoked' WHERE tenant_id='t1' AND org_id='o1' AND license_id='l1'");
    await assert.rejects(readLetterFontVersion(store, { sessionId: 'reader', orgId: 'o1', documentId: 'doc-1', version: 1 }), /access_denied/);
    await control.query("UPDATE letter_font_licenses SET status='approved' WHERE tenant_id='t1' AND org_id='o1' AND license_id='l1'");
  } finally { control.release(); }
  const rawClient = await appPool.connect();
  try {
    await rawClient.query('BEGIN');
    assert.equal((await rawClient.query('SELECT * FROM letter_font_versions')).rows.length, 0);
    await rawClient.query("SELECT set_config('app.tenant_id', 't1', true), set_config('app.principal_id', 'reader', true)");
    const visible = await rawClient.query('SELECT tenant_id, org_id, version FROM letter_font_versions');
    assert.deepEqual(visible.rows, [{ tenant_id: 't1', org_id: 'o1', version: 1 }]);
    await assert.rejects(rawClient.query("UPDATE letter_font_versions SET family='B Mitra'"), /permission denied/);
    await rawClient.query('ROLLBACK');
    await rawClient.query('BEGIN');
    await rawClient.query("SELECT set_config('app.tenant_id', 't1', true), set_config('app.principal_id', 'reader', true)");
    await assert.rejects(rawClient.query("UPDATE letter_font_licenses SET status='approved'"), /permission denied/);
    await rawClient.query('ROLLBACK');
    await rawClient.query('BEGIN');
    await rawClient.query("SELECT set_config('app.tenant_id', 't1', true), set_config('app.principal_id', 'reader', true)");
    await assert.rejects(rawClient.query('UPDATE letter_font_scopes SET can_manage = TRUE'), /permission denied/);
    await rawClient.query('ROLLBACK');
    await assert.rejects(rawClient.query('SELECT * FROM letter_font_audit'), /permission denied/);
  } finally { rawClient.release(); }
  // Scope/license revocation must wait until a transaction holding a read lock ends.
  const locker = await appPool.connect(), revoker = await admin.connect();
  try {
    await locker.query('BEGIN');
    await locker.query("SELECT set_config('app.tenant_id', 't1', true), set_config('app.principal_id', 'reader', true)");
    assert.equal((await locker.query("SELECT 1 FROM letter_font_scopes WHERE tenant_id='t1' AND org_id='o1' AND principal_id='reader' FOR SHARE")).rowCount, 1);
    assert.equal((await locker.query("SELECT 1 FROM letter_font_licenses WHERE tenant_id='t1' AND org_id='o1' AND license_id='l1' FOR SHARE")).rowCount, 1);
    await revoker.query('RESET ROLE'); await revoker.query(`SET search_path TO ${qSchema}, pg_catalog`);
    await revoker.query('BEGIN'); await revoker.query("SET LOCAL statement_timeout = '150ms'");
    await assert.rejects(revoker.query("UPDATE letter_font_licenses SET status='revoked' WHERE tenant_id='t1' AND org_id='o1' AND license_id='l1'"), /statement timeout/);
    await revoker.query('ROLLBACK'); await revoker.query('BEGIN'); await revoker.query("SET LOCAL statement_timeout = '150ms'");
    await assert.rejects(revoker.query("UPDATE letter_font_scopes SET active=false WHERE tenant_id='t1' AND org_id='o1' AND principal_id='reader'"), /statement timeout/);
    await revoker.query('ROLLBACK'); await locker.query('ROLLBACK');
  } finally { try { await locker.query('ROLLBACK'); } catch {} try { await revoker.query('ROLLBACK'); } catch {} locker.release(); revoker.release(); }
  // First publication also locks the pre-provisioned head, preventing a double win.
  const firstReq = { ...req, sessionId: 'other', orgId: 'o2', licenseId: 'l2', expectedVersion: 0 };
  const firstRace = await Promise.allSettled([publishLetterFontTemplate(store, sanitizer, firstReq), publishLetterFontTemplate(store, sanitizer, firstReq)]);
  assert.equal(firstRace.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(firstRace.filter(r => r.status === 'rejected').length, 1);
  const race = await Promise.allSettled([publishLetterFontTemplate(store, sanitizer, { ...req, expectedVersion: 1 }), publishLetterFontTemplate(store, sanitizer, { ...req, expectedVersion: 1 })]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(race.filter(r => r.status === 'rejected').length, 1);
  console.log('✓ Real PostgreSQL 17: font scope, version locking, rollback, RLS and audit (synthetic auth/sanitizer)');
} finally {
  if (appDbPool) await appDbPool.end();
  const cleanup = await admin.connect();
  try { await cleanup.query('RESET ROLE'); if (createdSchema) await cleanup.query(`DROP SCHEMA ${qSchema} CASCADE`); if (createdRole) await cleanup.query(`DROP ROLE ${qRole}`); }
  finally { cleanup.release(); await admin.end(); }
}
