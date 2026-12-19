// Explicitly targets a disposable, local test database; creates and removes a random schema/role.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createXrayCoveragePgStore } from '../backend/xrayCoveragePgStore.mjs';
import { getXrayCoveragePage } from '../backend/xrayCoverageService.mjs';

const raw = process.env.PG_TEST_DATABASE_URL;
if (!raw || process.env.XRAY_PG_TEST_CONFIRM !== 'isolated_database_only') throw new Error('Set PG_TEST_DATABASE_URL and XRAY_PG_TEST_CONFIRM=isolated_database_only');
const url = new URL(raw);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/xray_integration_test') throw new Error('Only local xray_integration_test database is permitted');
const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { Pool } = require('pg');
const admin = new Pool({ connectionString: raw, max: 4 });
const suffix = crypto.randomBytes(8).toString('hex');
const schema = `xray_test_${suffix}`, role = `xray_reader_${suffix}`;
const qSchema = `"${schema}"`, qRole = `"${role}"`;
let createdRole = false, createdSchema = false;
try {
  const check = await admin.query("SELECT current_database() AS db, current_setting('is_superuser') AS superuser");
  assert.deepEqual(check.rows[0], { db: 'xray_integration_test', superuser: 'on' });
  await admin.query(`CREATE ROLE ${qRole} NOLOGIN NOSUPERUSER NOBYPASSRLS`); createdRole = true;
  await admin.query(`CREATE SCHEMA ${qSchema}`); createdSchema = true;
  const setup = await admin.connect();
  try {
    await setup.query(`SET search_path TO ${qSchema}, pg_catalog`);
    await setup.query(await fs.readFile(new URL('../backend/migrations/0010_xray_coverage_reporting.sql', import.meta.url), 'utf8'));
    await setup.query(`INSERT INTO xray_coverage_regions VALUES
      ('t1','r1',true,true,now() + interval '1 day'),
      ('t1','r2',true,true,now() - interval '1 second'),
      ('t1','r3',true,true,now() + interval '1 day'),
      ('t2','r1',true,true,now() + interval '1 day')`);
    await setup.query(`INSERT INTO xray_coverage_region_scopes VALUES ('t1','u1','r1',true), ('t1','u1','r2',true), ('t2','u2','r1',true)`);
    await setup.query(`INSERT INTO xray_coverage_projection VALUES
      ('t1','r1','p1','address-1',true,'approved'), ('t1','r1','p2','address-2',false,NULL),
      ('t1','r2','p3','address-3',false,NULL), ('t1','r2','p4','address-4',true,'approved'),
      ('t1','r3','secret-region','other-region',true,'approved'),
      ('t2','r1','secret','other-tenant',true,'approved')`);
    await setup.query(`GRANT USAGE ON SCHEMA ${qSchema} TO ${qRole}`);
    await setup.query(`GRANT SELECT ON xray_coverage_regions, xray_coverage_region_scopes, xray_coverage_projection TO ${qRole}`);
    await setup.query(`GRANT INSERT ON xray_coverage_access_audit TO ${qRole}`);
  } finally { setup.release(); }

  const appPool = { async connect() {
    const client = await admin.connect();
    try { await client.query(`SET search_path TO ${qSchema}, pg_catalog`); await client.query(`SET ROLE ${qRole}`); return client; }
    catch (error) { client.release(); throw error; }
  } };
  const principal = { id: 'u1', tenantId: 't1', role: 'xray_coverage_manager', active: true };
  // The resolver is intentionally synthetic; this test does not verify real authentication.
  const store = createXrayCoveragePgStore({ pool: appPool, resolveActivePrincipal: async (_client, sid) => sid === 'good' ? principal : null });
  const page = await getXrayCoveragePage(store, { sessionId: 'good', regionId: 'r1', limit: 10 });
  assert.deepEqual(page.items, [
    { propertyId: 'p1', address: 'address-1', coverageStatus: 'submitted', reviewStatus: 'approved' },
    { propertyId: 'p2', address: 'address-2', coverageStatus: 'not_submitted', reviewStatus: 'none' },
  ]);
  const second = await getXrayCoveragePage(store, { sessionId: 'good', regionId: 'r1', offset: 1, limit: 1 });
  assert.equal(second.items[0].propertyId, 'p2');
  const stale = await getXrayCoveragePage(store, { sessionId: 'good', regionId: 'r2' });
  assert.deepEqual(stale.items.map(i => [i.propertyId, i.coverageStatus, i.reviewStatus]), [['p3','unknown','unknown'], ['p4','submitted','unknown']]);
  await assert.rejects(getXrayCoveragePage(store, { sessionId: 'bad', regionId: 'r1' }), /access_denied/);
  await assert.rejects(getXrayCoveragePage(store, { sessionId: 'good', regionId: 'missing' }), /access_denied/);
  await assert.rejects(getXrayCoveragePage(store, { sessionId: 'good', regionId: 'r3' }), /access_denied/);
  const rawClient = await appPool.connect();
  try {
    // A fresh transaction with no trusted settings must see no rows, even with SELECT privilege.
    await rawClient.query('BEGIN');
    const empty = await rawClient.query('SELECT property_id FROM xray_coverage_projection');
    assert.equal(empty.rows.length, 0);
    await rawClient.query("SELECT set_config('app.tenant_id', 't1', true), set_config('app.principal_id', 'u1', true)");
    const rows = await rawClient.query('SELECT property_id FROM xray_coverage_projection ORDER BY property_id');
    assert.deepEqual(rows.rows.map(x => x.property_id), ['p1','p2','p3','p4']);
    await assert.rejects(rawClient.query("UPDATE xray_coverage_projection SET address = 'changed' WHERE property_id = 'p1'"), /permission denied/);
    await rawClient.query('ROLLBACK');
    await assert.rejects(rawClient.query('SELECT * FROM xray_coverage_access_audit'), /permission denied/);
  } finally { rawClient.release(); }
  // Use a separate superuser connection so role and local settings are not inherited from the app pool.
  const control = await admin.connect();
  try {
    await control.query('RESET ROLE'); await control.query(`SET search_path TO ${qSchema}, pg_catalog`);
    let audits = await control.query('SELECT count(*)::int AS n FROM xray_coverage_access_audit'); assert.equal(audits.rows[0].n, 3);
    await control.query(`REVOKE INSERT ON xray_coverage_access_audit FROM ${qRole}`);
    await assert.rejects(getXrayCoveragePage(store, { sessionId: 'good', regionId: 'r1' }));
    audits = await control.query('SELECT count(*)::int AS n FROM xray_coverage_access_audit'); assert.equal(audits.rows[0].n, 3);
    await control.query(`GRANT INSERT ON xray_coverage_access_audit TO ${qRole}`);
    await control.query("UPDATE xray_coverage_region_scopes SET active = false WHERE tenant_id = 't1' AND principal_id = 'u1' AND region_id = 'r1'");
    await assert.rejects(getXrayCoveragePage(store, { sessionId: 'good', regionId: 'r1' }), /access_denied/);
  } finally { control.release(); }
  console.log('✓ Real PostgreSQL: migration, FORCE RLS, scoped reads, freshness, auditing and rollback');
} finally {
  // Pooled clients may retain SET ROLE; reset before administrative cleanup.
  const cleanup = await admin.connect();
  try {
    await cleanup.query('RESET ROLE');
    if (createdSchema) await cleanup.query(`DROP SCHEMA ${qSchema} CASCADE`);
    if (createdRole) await cleanup.query(`DROP ROLE ${qRole}`);
  } finally { cleanup.release(); await admin.end(); }
}
