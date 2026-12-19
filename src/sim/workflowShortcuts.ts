/** Match physical shortcut keys regardless of Persian/Latin keyboard layout. */
export function workflowShortcutKey(code: string, key: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return key.toLowerCase();
}
