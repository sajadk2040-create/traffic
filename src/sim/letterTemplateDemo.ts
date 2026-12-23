/** Shared immutable sample defaults; not an authenticated or centrally managed template. */
export const DEMO_LETTER_TEMPLATE = Object.freeze({ font: 'B Mitra', bodyPt: 13.5, addressPt: 14, copyPt: 12, addressBold: true });
export const DEMO_FONT_NOTICE = 'قلم B Mitra همراه نمونه ارائه نمی‌شود؛ برای نمایش و خروجی صحیح، نسخه مجاز آن باید روی دستگاه نصب باشد. در غیر این صورت قلم جایگزین استفاده می‌شود.';
/** Display an existing heading verbatim rather than creating a duplicate. */
export function demoCopyHasHeading(value: string): boolean { return /^\s*رونوشت\s*[:：]/u.test(value); }
/** Display/export only: preserve the source; place an existing initial heading on its own line. */
export function demoCopyDisplayParts(value: string): { heading: string; content: string } | null {
  if (!value.trim()) return null;
  const text = value.replace(/\r\n?/g, '\n');
  const match = text.match(/^\s*(رونوشت\s*[:：])/u);
  const content = match ? text.slice(match[0].length).replace(/^[ \t]*\n?/, '') : text;
  if (!content.trim()) return null;
  return { heading: match ? match[1] : 'رونوشت:', content };
}
