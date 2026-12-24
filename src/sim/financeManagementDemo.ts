import { summarizeDemoFinance, type DemoContract } from './contractPortalDemo';
import { groupDemoFinanceByCompany } from './financeReportDemo';

/** Only local synthetic fixtures. For duplicate IDs withhold all versions rather than guessing. */
export function buildDemoManagementReport(contracts: DemoContract[], selectedUnits: string[]) {
  const byId = new Map<string, DemoContract | null>();
  for (const c of contracts) {
    if (!selectedUnits.includes(c.agency)) continue;
    if (byId.has(c.id)) byId.set(c.id, null);
    else byId.set(c.id, c);
  }
  const rows = Array.from(byId.values()).filter((c): c is DemoContract => c !== null);
  const withheld = Array.from(byId.values()).filter(c => c === null).length;
  return { rows, withheld, totals: summarizeDemoFinance(rows), companies: groupDemoFinanceByCompany(rows), units: selectedUnits.map(name => ({ name, totals: summarizeDemoFinance(rows.filter(c => c.agency === name)), count: rows.filter(c => c.agency === name).length })) };
}
