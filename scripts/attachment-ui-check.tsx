import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { LetterAttachmentsEditor } from '../src/components/LetterAttachmentsEditor';
import { inboxDemoItems } from '../src/sim/unifiedInboxDemo';
import type { DemoLetterAttachment } from '../src/sim/letterAttachmentsDemo';
import assert from 'node:assert/strict';

const host = document.getElementById('root')!;
const root = createRoot(host);
let selected: DemoLetterAttachment[] = [], status = false;
function App() {
  const [value, setValue] = useState<DemoLetterAttachment[]>([]), [has, setHas] = useState(false);
  selected = value; status = has;
  return <><LetterAttachmentsEditor value={value} onChange={setValue} has={has} onHasChange={setHas} items={inboxDemoItems} currentId="letter-draft" /><button type="button">بیرون</button></>;
}
function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find(el => el.textContent?.trim() === text);
  assert.ok(found, `Missing button: ${text}`); return found;
}
function click(target: Element) { act(() => { target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); }

act(() => root.render(<App />));
click(button('ندارد')); click(button('دارد'));
assert.equal(status, true);
assert.ok(button('فایل از سیستم'));
click(button('جست‌وجوی نامه'));
const search = host.querySelector('input:not([type=file])') as HTMLInputElement;
assert.ok(search);
act(() => { search.value = '123456'; Simulate.change(search); });
click(button('افزودن'));
assert.equal(selected.length, 1);
assert.equal(selected[0].linkedLetterId, 'letter-1');
assert.ok(button('انتخاب شد ✓').disabled);
// A click in the document outside closes without deleting selections.
click(button('بیرون'));
assert.equal(host.querySelector('[aria-label="ویرایش پیوست‌های نامه"]'), null);
assert.equal(selected.length, 1);
click(button('دارد'));
assert.ok(button('انتخاب شد ✓').disabled);
const close = host.querySelector('[aria-label="بستن ویرایش پیوست‌ها"]')!;
click(close);
assert.equal(host.querySelector('[aria-label="ویرایش پیوست‌های نامه"]'), null);
assert.equal(selected.length, 1);
click(button('دارد'));
const file = new File(['sample'], 'example.pdf', { type: 'application/pdf' });
const input = host.querySelector('input[type=file]') as HTMLInputElement;
act(() => { Object.defineProperty(input, 'files', { configurable: true, value: [file] }); Simulate.change(input); });
assert.equal(selected.length, 2);
assert.equal(selected[1].file, file);
assert.ok(host.querySelector('[aria-label="ویرایش پیوست‌های نامه"]'));
click(host.querySelector('[aria-label="بستن ویرایش پیوست‌ها"]')!);
assert.equal(selected.length, 2);
click(button('دارد'));
click(host.querySelector('[aria-label="حذف example.pdf"]')!);
assert.equal(selected.length, 1);
window.confirm = () => false;
click(button('تغییر وضعیت به ندارد'));
assert.equal(status, true); assert.equal(selected.length, 1);
window.confirm = () => true;
click(button('تغییر وضعیت به ندارد'));
assert.equal(status, false); assert.equal(selected.length, 0);
act(() => root.unmount());
console.log('✓ attachment panel: selection, reopening, outside close, file and confirmation (jsdom)');
