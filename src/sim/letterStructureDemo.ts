/** Structured letter fields for the in-memory illustration, not an official template. */
export type DemoLetterStructure = {
  enabled: boolean;
  organization: string;
  motto: string;
  salutation: string;
  recipientRole: string;
  signerName: string;
  signerRole: string;
};
export function normalizeDemoLetterStructure(input: unknown): DemoLetterStructure {
  const obj = input && typeof input === 'object' ? input as Partial<DemoLetterStructure> : {};
  const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 120) : '';
  return { enabled: obj.enabled === true, organization: text(obj.organization), motto: text(obj.motto), salutation: text(obj.salutation), recipientRole: text(obj.recipientRole), signerName: text(obj.signerName), signerRole: text(obj.signerRole) };
}
