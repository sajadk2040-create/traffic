import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { LetterAttachmentsEditor } from '../src/components/LetterAttachmentsEditor';
import { inboxDemoItems } from '../src/sim/unifiedInboxDemo';
import { searchDemoAttachmentLetterResults, type DemoLetterAttachment } from '../src/sim/letterAttachmentsDemo';
import assert from 'node:assert/strict';

const host = document.getElementById('root')!;
const root = createRoot(host);
const template = inboxDemoItems.find(item => item.id === 'letter-1')!;
assert.equal(template.resource.kind, 'letter');
const manyLetters = Array.from({ length: 21 }, (_, index) => ({ ...template, id: `extra-${index}`, title: `مورد مشترک ${index}`, resource: { ...template.resource, subject: `مورد مشترک ${index}` } }));
assert.equal(searchDemoAttachmentLetterResults(manyLetters.slice(0, 20), 'letter-draft', 'مورد مشترک').truncated, false);
assert.equal(searchDemoAttachmentLetterResults(manyLetters, 'letter-draft', 'مورد مشترک').truncated, true);
assert.equal(searchDemoAttachmentLetterResults(manyLetters, 'extra-0', 'مورد مشترک').truncated, false);
assert.deepEqual(searchDemoAttachmentLetterResults(manyLetters, 'letter-draft', '  '), { items: [], truncated: false });
let selected: DemoLetterAttachment[] = [], status = false;
function App() {
  const [value, setValue] = useState<DemoLetterAttachment[]>([]), [has, setHas] = useState(false);
  selected = value; status = has;
  return <><LetterAttachmentsEditor value={value} onChange={setValue} has={has} onHasChange={setHas} items={[...inboxDemoItems, ...manyLetters]} currentId="letter-draft" /><button type="button">بیرون</button></>;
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
act(() => { search.value = 'مورد مشترک'; Simulate.change(search); });
assert.match(host.textContent ?? '', /فقط ۲۰ نتیجهٔ نخست/);
assert.equal([...host.querySelectorAll('button')].filter(el => el.textContent?.trim() === 'افزودن').length, 20);
act(() => { search.value = 'مورد مشترک 20'; Simulate.change(search); });
assert.doesNotMatch(host.textContent ?? '', /فقط ۲۰ نتیجهٔ نخست/);
act(() => { search.value = '123456'; Simulate.change(search); });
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
