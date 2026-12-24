/** Presentation-only guidance. It never mutates document data or signing state. */
export type DemoInlineGuideRole = 'recipient' | 'sender' | 'copy';
export function demoInlineGuideVisibility(sender: string, recipientCount: number, cc: string): Record<DemoInlineGuideRole, boolean> {
  return { recipient: recipientCount === 0, sender: !sender.trim(), copy: !cc.trim() };
}
