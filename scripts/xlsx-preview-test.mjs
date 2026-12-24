import { JSDOM } from 'jsdom';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const dom = new JSDOM('');
Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: dom.window.DOMParser });
const out = resolve('node_modules/.cache/xlsx-preview-check.cjs');
mkdirSync(resolve('node_modules/.cache'), { recursive: true });
try {
  buildSync({ entryPoints: ['scripts/xlsx-preview-check.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'silent' });
  createRequire(import.meta.url)(out);
} finally { rmSync(out, { force: true }); dom.window.close(); }
