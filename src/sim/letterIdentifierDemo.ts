/** Existing, synthetic internal identifiers only; this is not a registration number. */
export function demoLetterIdentifier(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9۰-۹٠-٩]{1,32}$/.test(value) ? value : null;
}
