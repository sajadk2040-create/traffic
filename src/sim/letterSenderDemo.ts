/** Convert only the explicit name/role delimiter for display; loading does not mutate stored text. */
export function demoSenderDisplay(value: string): string {
  const parts = value.split(' · ');
  return parts.length === 2 && !value.includes('\n') ? `${parts[0]}\n${parts[1]}` : value;
}
export function demoSenderFromDisplay(value: string): string {
  const parts = value.split('\n');
  return parts.length === 2 && !value.includes(' · ') ? `${parts[0]} · ${parts[1]}` : value;
}
