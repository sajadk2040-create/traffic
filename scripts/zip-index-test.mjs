import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const out = resolve('node_modules/.cache/zip-index-check.cjs');
mkdirSync(resolve('node_modules/.cache'), { recursive: true });
try {
  buildSync({ entryPoints: ['scripts/zip-index-check.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'silent' });
  createRequire(import.meta.url)(out);
} finally { rmSync(out, { force: true }); }
