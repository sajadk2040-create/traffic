/** Demonstration analytics only. This module does not query the server or authorize access. */
export type CoverageStatus = 'submitted' | 'not_submitted' | 'unknown';
export interface CoverageRegion { id: string; name: string; registerComplete: boolean; submissionsComplete: boolean }
export interface CoverageProperty { id: string; regionId: string; label: string }
export interface CoverageSubmission { propertyId: string; status: 'received' | 'rejected' | 'withdrawn' }
export interface CoverageRow extends CoverageProperty { status: CoverageStatus }
export interface CoverageSummary { regionId: string; name: string; total: number; submitted: number; notSubmitted: number | null; unknown: number; coveragePercent: number | null }

/** A submission is counted once per property. An incomplete register cannot establish absence. */
export function buildXrayCoverage(regions: CoverageRegion[], properties: CoverageProperty[], submissions: CoverageSubmission[]): { rows: CoverageRow[]; summaries: CoverageSummary[] } {
  if (new Set(regions.map(r => r.id)).size !== regions.length || new Set(properties.map(p => p.id)).size !== properties.length) throw new Error('duplicate_id');
  const regionMap = new Map(regions.map(r => [r.id, r]));
  if (properties.some(p => !p.id || !regionMap.has(p.regionId))) throw new Error('invalid_property');
  // Rejected / withdrawn versions still represent an attempted self-declaration, not approval.
  const submitted = new Set(submissions.filter(s => ['received', 'rejected', 'withdrawn'].includes(s.status)).map(s => s.propertyId));
  const rows: CoverageRow[] = properties.map(p => ({ ...p, status: submitted.has(p.id) ? 'submitted' : regionMap.get(p.regionId)!.registerComplete && regionMap.get(p.regionId)!.submissionsComplete ? 'not_submitted' : 'unknown' }));
  const summaries: CoverageSummary[] = regions.map(r => {
    const group = rows.filter(p => p.regionId === r.id);
    const count = group.filter(p => p.status === 'submitted').length;
    return { regionId: r.id, name: r.name, total: group.length, submitted: count,
      notSubmitted: r.registerComplete && r.submissionsComplete ? group.length - count : null, unknown: group.filter(p => p.status === 'unknown').length,
      coveragePercent: r.registerComplete && r.submissionsComplete && group.length > 0 ? Math.round(count / group.length * 1000) / 10 : null };
  });
  return { rows, summaries };
}
