import React from 'react';
import { DEMO_LETTER_TEMPLATE } from '../sim/letterTemplateDemo';
import { demoSenderDisplay } from '../sim/letterSenderDemo';
/** Display only; sender is not the simulated signer or a signature. */
export function LetterSenderPreview({ value }: { value: string }) {
  if (!value.trim()) return null;
  return <div aria-label="فرستنده فرضی" className="mt-6 whitespace-pre-wrap break-words text-left font-bold" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.addressPt}pt`, lineHeight: 1.25 }}>{demoSenderDisplay(value)}</div>;
}
