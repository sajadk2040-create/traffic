import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { Document, ImageRun, Paragraph, Packer, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType } from 'docx';
import { unzipSync, strFromU8 } from 'fflate';
const out = resolve('node_modules/.cache/floating-geometry-test.cjs');
mkdirSync(resolve('node_modules/.cache'), { recursive: true });
try {
  buildSync({ entryPoints: ['src/components/letterFloatingImageGeometry.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
  const { demoFloatingGeometry, demoFloatingPositionFromPoint, demoFloatingWordOffsets, demoFloatingResizeLimit, isDemoFloatingPosition } = createRequire(import.meta.url)(out);
  const layout = { size: 'A4', orientation: 'portrait', margins: { top: 20, left: 20, right: 20, bottom: 20 } };
  const pos = { x: 2500, y: 2000 };
  const geometry = demoFloatingGeometry(layout, pos, 100, 100);
  assert.equal(geometry.xMm, 52.5); assert.ok(Math.abs(geometry.yMm - 59.4) < 1e-9);
  assert.deepEqual(demoFloatingPositionFromPoint({ left: 100, top: 50, width: 400, height: 800 }, 200, 210), pos);
  assert.deepEqual(demoFloatingPositionFromPoint({ left: 100, top: 50, width: 400, height: 800 }, -1, 2000), { x: 0, y: 10000 });
  assert.equal(demoFloatingPositionFromPoint({ left: 0, top: 0, width: 0, height: 100 }, 0, 0), null);
  for (const value of [null, {}, { x: NaN, y: 0 }, { x: 1.1, y: 0 }, { x: -1, y: 0 }, { x: 10001, y: 0 }]) assert.equal(isDemoFloatingPosition(value), false);
  assert.equal(demoFloatingGeometry(layout, pos, Infinity, 100), null);
  for (const size of ['A4', 'A5']) for (const orientation of ['portrait', 'landscape']) {
    const testLayout = { ...layout, size, orientation }, dims = size === 'A4' ? [210, 297] : [148, 210];
    const [w, h] = orientation === 'portrait' ? dims : dims.reverse();
    for (const [iw, ih] of [[100, 100], [3000, 50], [50, 3000], [3000, 3000]]) {
      const result = demoFloatingGeometry(testLayout, { x: 10000, y: 10000 }, iw, ih);
      assert.ok(result.xMm >= 0 && result.yMm >= 0);
      assert.ok(result.xMm + result.widthPx * 25.4 / 96 <= w + 1e-9);
      assert.ok(result.yMm + result.heightPx * 25.4 / 96 <= h + 1e-9);
      assert.ok(Math.abs(result.widthPx / result.heightPx - iw / ih) < 1e-8);
    }
  }
  assert.equal(demoFloatingResizeLimit(layout, { x: 0, y: 0 }, 1), 480);
  assert.equal(demoFloatingResizeLimit(layout, { x: 0, y: 0 }, 4), 200);
  assert.equal(demoFloatingResizeLimit(layout, { x: 10000, y: 0 }, 1), 0);
  assert.equal(demoFloatingResizeLimit(layout, { x: 0, y: 0 }, 0), 0);
  for (const orientation of ['portrait', 'landscape']) {
    const testLayout = { ...layout, size: 'A5', orientation }, position = { x: 5000, y: 3000 };
    const max = demoFloatingResizeLimit(testLayout, position, 1.5);
    const fit = demoFloatingGeometry(testLayout, position, max, max * 1.5);
    assert.deepEqual(fit.position, position);
  }
  const offsets = demoFloatingWordOffsets(layout, pos, 100, 100);
  assert.deepEqual(offsets, { x: 1890000, y: 2138400, widthPx: 100, heightPx: 100 });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const document = new Document({ sections: [{ children: [new Paragraph({ children: [new ImageRun({ type: 'png', data: png, transformation: { width: offsets.widthPx, height: offsets.heightPx }, floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: offsets.x }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: offsets.y }, wrap: { type: TextWrappingType.NONE }, behindDocument: false, layoutInCell: false } })] })] }] });
  const zip = unzipSync(await Packer.toBuffer(document)), xml = strFromU8(zip['word/document.xml']);
  assert.ok(xml.includes('<wp:anchor') && xml.includes('<wp:wrapNone'));
  assert.ok(xml.includes('<wp:positionH relativeFrom="page"><wp:posOffset>1890000</wp:posOffset>'));
  assert.ok(xml.includes('<wp:positionV relativeFrom="page"><wp:posOffset>2138400</wp:posOffset>'));
  console.log('✓ experimental floating image geometry: bounds, aspect ratio and page-relative Word anchor XML');
} finally { rmSync(out, { force: true }); }
