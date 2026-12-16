/**
 * Phase BM: Zero-Data-Loss Transactional PostgreSQL Migration Runner.
 * - Tracks applied migrations + SHA-256 checksums inside `schema_migrations`.
 * - Refuses to re-apply modified historical migrations (prevents silent drift).
 * - Blocks destructive SQL statements (`DROP TABLE`, `TRUNCATE`) unless ALLOW_DESTRUCTIVE=true.
 * - Supports `--dry-run` with zero external packages installed!
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIG_DIR = path.join(__dirname, 'migrations');
const DRY_RUN = process.argv.includes('--dry-run');
const ALLOW_DESTRUCTIVE = process.env.ALLOW_DESTRUCTIVE === 'true';

const DESTRUCTIVE_RE = /\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DROP\s+DATABASE)\b/i;

function listMigrations() {
  if (!fs.existsSync(MIG_DIR)) return [];
  return fs
    .readdirSync(MIG_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((file) => {
      const fullPath = path.join(MIG_DIR, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const sha256 = crypto.createHash('sha256').update(sql).digest('hex');
      const destructive = DESTRUCTIVE_RE.test(sql);
      return { version: file.replace(/\.sql$/, ''), file, fullPath, sql, sha256, destructive };
    });
}

async function main() {
  const migrations = listMigrations();
  for (const m of migrations) {
    if (m.destructive && !ALLOW_DESTRUCTIVE) {
      throw new Error(`Blocked destructive SQL in ${m.file}. Use Expand->Migrate->Contract or set ALLOW_DESTRUCTIVE=true.`);
    }
  }

  if (DRY_RUN || !process.env.DATABASE_URL) {
    console.log(
      JSON.stringify({
        ok: true,
        mode: DRY_RUN ? 'dry-run' : 'no-database-url-dry-run',
        count: migrations.length,
        migrations: migrations.map((m) => ({ version: m.version, sha256: m.sha256.slice(0, 12), destructive: m.destructive })),
      }),
    );
    return;
  }

  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        sha256 TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    const existingRes = await client.query('SELECT version, sha256 FROM schema_migrations');
    const applied = new Map(existingRes.rows.map((r) => [r.version, r.sha256]));

    for (const m of migrations) {
      if (applied.has(m.version)) {
        if (applied.get(m.version) !== m.sha256) {
          throw new Error(`Checksum mismatch on already-applied migration ${m.version}! Do not edit applied migrations.`);
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, sha256) VALUES ($1, $2)', [m.version, m.sha256]);
        await client.query('COMMIT');
        console.log(`Applied migration: ${m.version}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
    console.log(JSON.stringify({ ok: true, mode: 'applied', total: migrations.length }));
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(String(err?.message ?? err));
  process.exit(1);
});
