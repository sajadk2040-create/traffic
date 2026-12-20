import React from 'react';
import { demoCopyDisplayParts, DEMO_LETTER_TEMPLATE } from '../sim/letterTemplateDemo';
/** Read-only rendering; never updates or removes legacy copy text. */
export function LetterCopyPreview({ value }: { value: string }) {
  const parts = demoCopyDisplayParts(value);
  if (!parts) return null;
  return <div aria-label="رونوشت فرضی" className="mt-5 whitespace-pre-wrap break-words leading-6" style={{ fontFamily: `"${DEMO_LETTER_TEMPLATE.font}", Tahoma, sans-serif`, fontSize: `${DEMO_LETTER_TEMPLATE.copyPt}pt` }}><div>{parts.heading}</div>{parts.content && <div>{parts.content}</div>}</div>;
}
