import { JSDOM } from 'jsdom';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'MouseEvent', 'Event']) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
const out = resolve('node_modules/.cache/image-resize-ui-check.cjs');
mkdirSync(resolve('node_modules/.cache'), { recursive: true });
try { buildSync({ entryPoints: ['scripts/image-resize-ui-check.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'silent' }); createRequire(import.meta.url)(out); }
finally { rmSync(out, { force: true }); dom.window.close(); }
