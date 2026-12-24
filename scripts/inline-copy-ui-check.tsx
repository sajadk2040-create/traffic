import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import assert from 'node:assert/strict';
import { LetterInlineCopies } from '../src/components/LetterInlineCopies';
import { LetterCopyPreview } from '../src/components/LetterCopyPreview';
import { demoCopyDisplayParts } from '../src/sim/letterTemplateDemo';
import { demoDirectorySelectionValid, emptyDemoDirectorySelection, type DemoDirectorySelection } from '../src/sim/letterDirectoryDemo';
const host = document.getElementById('root')!, root = createRoot(host);
let text = '', copies: DemoDirectorySelection['copies'] = [];
function App() {
  const [value, setValue] = useState(''), [selected, setSelected] = useState<DemoDirectorySelection['copies']>([]);
  text = value; copies = selected;
  return <LetterInlineCopies value={value} copies={selected} senderId={null} recipients={[]} onChange={(v, c) => { setValue(v); setSelected(c); }} onSelect={(v, c) => { setValue(v); setSelected(old => [...old, c]); }} onDetach={id => setSelected(old => old.filter(c => c.id !== id))} />;
}
act(() => root.render(<App />));
const field = host.querySelector('textarea')!;
assert.equal(host.querySelectorAll('textarea, input').length, 1);
assert.equal(host.querySelector('[aria-hidden="true"]'), null);
assert.equal(field.getAttribute('placeholder'), 'برای افزودن رونوشت اینجا تایپ کنید');
function type(v: string) { act(() => { field.value = v; field.setSelectionRange(v.length, v.length); Simulate.change(field); }); }
function choose(text: string) { const option = [...host.querySelectorAll('[role=option]')].find(el => el.textContent?.includes(text)); assert.ok(option); act(() => Simulate.click(option)); }
type('کارمند نمونه الف'); assert.equal(host.querySelector('[aria-hidden="true"]')?.textContent, 'رونوشت:'); choose('کارمند نمونه الف');
assert.equal(copies.length, 1); assert.equal(copies[0].id, 'person-a'); assert.ok(text.includes(' — جهت استحضار\n'));
assert.ok(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), copies }, '', '', text));
type(text + 'کارمند نمونه ب'); choose('کارمند نمونه ب'); assert.equal(copies.length, 2);
type(text.replace('جهت استحضار', 'جهت اقدام')); assert.ok(copies[0].line.endsWith('جهت اقدام')); assert.ok(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), copies }, '', '', text));
type(text.replace('کارمند نمونه الف', 'نام ویرایش‌شده')); assert.equal(copies[0].id, 'person-a'); assert.ok(host.querySelector('[role=alert]')); assert.equal(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), copies }, '', '', text), false);
const detach = [...host.querySelectorAll('button')].find(el => el.textContent?.includes('فقط اتصال'))!; act(() => Simulate.click(detach)); assert.equal(copies.length, 1); assert.ok(text.includes('نام ویرایش‌شده'));
type('رونوشت: دبیرخانه'); choose('دبیرخانه فرضی');
assert.ok(text.startsWith('رونوشت:\nدبیرخانه فرضی'));
// The prior selection remains attached and becomes an explicit mismatch, not an implicit removal.
assert.equal(copies.length, 2); assert.ok(host.querySelector('[role=alert]'));
const oldCopy = 'رونوشت: گیرنده اول\nگیرنده دوم';
assert.deepEqual(demoCopyDisplayParts(oldCopy), { heading: 'رونوشت:', content: 'گیرنده اول\nگیرنده دوم' });
assert.equal(oldCopy, 'رونوشت: گیرنده اول\nگیرنده دوم');
assert.deepEqual(demoCopyDisplayParts('گیرنده دستی'), { heading: 'رونوشت:', content: 'گیرنده دستی' });
assert.equal(demoCopyDisplayParts('  '), null);
assert.equal(demoCopyDisplayParts('  رونوشت:  \n  '), null);
assert.equal(demoCopyDisplayParts('رونوشت：'), null);
act(() => root.render(<LetterCopyPreview value={oldCopy} />));
const preview = host.querySelector('[aria-label="رونوشت فرضی"]')!;
assert.equal(preview.children.length, 2); assert.equal(preview.children[0].textContent, 'رونوشت:'); assert.equal(preview.children[1].textContent, 'گیرنده اول\nگیرنده دوم');
assert.ok((preview as HTMLElement).style.fontSize === '12pt');
act(() => root.render(<LetterCopyPreview value="رونوشت:  " />)); assert.equal(host.querySelector('[aria-label="رونوشت فرضی"]'), null);
act(() => root.render(<LetterCopyPreview value="" />)); assert.equal(host.querySelector('[aria-label="رونوشت فرضی"]'), null);
act(() => root.unmount()); console.log('✓ inline copy: typed suggestions, purpose, identity warning and explicit detach (jsdom)');
