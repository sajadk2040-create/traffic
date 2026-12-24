import { JSDOM } from 'jsdom';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://example.test/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'MouseEvent', 'Event']) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = cb => setTimeout(cb, 0);
const out = resolve('node_modules/.cache/inline-reference-ui-check.cjs');
mkdirSync(resolve('node_modules/.cache'), { recursive: true });
try { buildSync({ entryPoints: ['scripts/inline-reference-ui-check.tsx'], outfile: out, bundle: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'silent' }); createRequire(import.meta.url)(out); }
finally { rmSync(out, { force: true }); dom.window.close(); }
