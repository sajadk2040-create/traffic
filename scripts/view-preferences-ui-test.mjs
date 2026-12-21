import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/' });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.window.localStorage });
const out = resolve('node_modules/.cache/view-preferences-ui-check.cjs');
mkdirSync(resolve('node_modules/.cache'), { recursive: true });
try {
  buildSync({ entryPoints: ['src/components/letterEditorViewPreferences.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
  const { readLetterViewPreferences, writeLetterViewPreferences, parseLetterViewPreferences, LETTER_VIEW_PREFERENCES_KEY } = createRequire(import.meta.url)(out);
  assert.deepEqual(readLetterViewPreferences(), { rulers: true, margins: true, grid: false, insertionMarker: true });
  writeLetterViewPreferences({ rulers: false, margins: true, grid: true, insertionMarker: true });
  assert.deepEqual(readLetterViewPreferences(), { rulers: false, margins: true, grid: true, insertionMarker: true });
  assert.deepEqual(parseLetterViewPreferences({ rulers: 'false', margins: false, grid: 'yes' }), { rulers: true, margins: false, grid: false, insertionMarker: true });
  writeLetterViewPreferences({ rulers: true, margins: true, grid: false, insertionMarker: false });
  assert.deepEqual(readLetterViewPreferences(), { rulers: true, margins: true, grid: false, insertionMarker: false });
  assert.equal(parseLetterViewPreferences({ insertionMarker: 'off' }).insertionMarker, true);
  localStorage.setItem(LETTER_VIEW_PREFERENCES_KEY, JSON.stringify({ rulers: false, margins: true }));
  assert.deepEqual(readLetterViewPreferences(), { rulers: false, margins: true, grid: false, insertionMarker: true });
  localStorage.setItem(LETTER_VIEW_PREFERENCES_KEY, '{broken');
  assert.deepEqual(readLetterViewPreferences(), { rulers: true, margins: true, grid: false, insertionMarker: true });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  assert.deepEqual(readLetterViewPreferences(), { rulers: true, margins: true, grid: false, insertionMarker: true });
  assert.doesNotThrow(() => writeLetterViewPreferences({ rulers: false, margins: false, grid: false, insertionMarker: true }));
  console.log('✓ letter view preferences: independent settings, invalid data and blocked storage (jsdom)');
} finally { rmSync(out, { force: true }); dom.window.close(); delete globalThis.localStorage; }
