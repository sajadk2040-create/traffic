/** The explicitly supported Word highlight palette, represented as CSS colors. */
export const WORD_HIGHLIGHT_COLORS = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff',
} as const;
export function wordHighlightToCss(value: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(WORD_HIGHLIGHT_COLORS, value) ? WORD_HIGHLIGHT_COLORS[value as keyof typeof WORD_HIGHLIGHT_COLORS] : undefined;
}
export function cssHighlightToWord(value: unknown): keyof typeof WORD_HIGHLIGHT_COLORS | undefined {
  if (typeof value !== 'string') return undefined;
  return (Object.keys(WORD_HIGHLIGHT_COLORS) as (keyof typeof WORD_HIGHLIGHT_COLORS)[]).find(key => WORD_HIGHLIGHT_COLORS[key] === value.toLowerCase());
}
