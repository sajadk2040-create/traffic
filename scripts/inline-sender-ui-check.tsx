import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import assert from 'node:assert/strict';
import { LetterInlineSender } from '../src/components/LetterInlineSender';
import { demoSenderDisplay, demoSenderFromDisplay } from '../src/sim/letterSenderDemo';
import { demoDirectorySelectionValid, emptyDemoDirectorySelection } from '../src/sim/letterDirectoryDemo';
const host = document.getElementById('root')!, root = createRoot(host);
let text = '', id: string | null = null;
function App() {
  const [value, setValue] = useState('فرستنده قدیمی'), [selected, setSelected] = useState<string | null>(null);
  text = value; id = selected;
  return <LetterInlineSender value={value} senderId={selected} recipients={[]} copyIds={['person-b']} onChange={setValue} onSelect={person => { setValue(`${person.name} · ${person.role}`); setSelected(person.id); }} onDetach={() => setSelected(null)} />;
}
assert.equal(demoSenderDisplay('متن دستی قدیمی'), 'متن دستی قدیمی');
assert.equal(demoSenderDisplay('نام · سمت'), 'نام\nسمت');
assert.equal(demoSenderFromDisplay('نام\nسمت'), 'نام · سمت');
assert.equal(demoSenderFromDisplay('متن\nقدیمی\nچند خط'), 'متن\nقدیمی\nچند خط');
act(() => root.render(<App />));
const field = host.querySelector('textarea')!;
assert.equal(field.value, 'فرستنده قدیمی'); assert.equal(host.querySelectorAll('input, textarea').length, 1);
function type(v: string) { act(() => { field.value = v; field.setSelectionRange(v.length, v.length); Simulate.change(field); }); }
function choose(name: string) { const option = [...host.querySelectorAll('[role=option]')].find(el => el.textContent?.includes(name)); assert.ok(option); act(() => Simulate.click(option)); }
type('کارمند نمونه ب'); choose('کارمند نمونه ب'); assert.equal(id, null); assert.ok(host.textContent?.includes('قبلاً به عنوان گیرنده یا رونوشت'));
type('کارمند نمونه الف'); choose('کارمند نمونه الف'); assert.equal(id, 'person-a'); assert.equal(text, 'کارمند نمونه الف · مدیر واحد نمونه'); assert.equal(field.value, 'کارمند نمونه الف\nمدیر واحد نمونه');
assert.ok(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), senderId: id }, text, '', ''));
type('نام تغییر یافته\nمدیر واحد نمونه'); assert.equal(id, 'person-a'); assert.ok(host.querySelector('[role=alert]')); assert.equal(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), senderId: id }, text, '', ''), false);
const detach = [...host.querySelectorAll('button')].find(el => el.textContent?.includes('فقط اتصال'))!; act(() => Simulate.click(detach)); assert.equal(id, null); assert.equal(field.value, 'نام تغییر یافته\nمدیر واحد نمونه');
act(() => root.unmount()); console.log('✓ inline sender: conflict, editable identity, explicit detach and legacy display (jsdom)');
