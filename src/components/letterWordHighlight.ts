export const DEMO_PASTEL_HIGHLIGHTS = ['#fef08a', '#bbf7d0', '#bae6fd', '#fecdd3'] as const;
export function isDemoPastelHighlight(value: unknown): value is string { return typeof value === 'string' && (DEMO_PASTEL_HIGHLIGHTS as readonly string[]).includes(value.toLowerCase()); }

/** The explicitly supported Word highlight palette, represented as CSS colors. */
export const WORD_HIGHLIGHT_COLORS = {
  black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00ff00',
  magenta: '#ff00ff', red: '#ff0000', yellow: '#ffff00', white: '#ffffff',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080',
  darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0',
} as const;
export const WORD_HIGHLIGHT_LABELS: Record<keyof typeof WORD_HIGHLIGHT_COLORS, string> = {
  black: 'مشکی', blue: 'آبی', cyan: 'فیروزه‌ای', green: 'سبز', magenta: 'ارغوانی', red: 'قرمز', yellow: 'زرد', white: 'سفید',
  darkBlue: 'آبی تیره', darkCyan: 'فیروزه‌ای تیره', darkGreen: 'سبز تیره', darkMagenta: 'ارغوانی تیره', darkRed: 'قرمز تیره', darkYellow: 'زرد تیره', darkGray: 'خاکستری تیره', lightGray: 'خاکستری روشن',
};
export function wordHighlightToCss(value: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(WORD_HIGHLIGHT_COLORS, value) ? WORD_HIGHLIGHT_COLORS[value as keyof typeof WORD_HIGHLIGHT_COLORS] : undefined;
}
export function cssHighlightToWord(value: unknown): keyof typeof WORD_HIGHLIGHT_COLORS | undefined {
  if (typeof value !== 'string') return undefined;
  return (Object.keys(WORD_HIGHLIGHT_COLORS) as (keyof typeof WORD_HIGHLIGHT_COLORS)[]).find(key => WORD_HIGHLIGHT_COLORS[key] === value.toLowerCase());
}
