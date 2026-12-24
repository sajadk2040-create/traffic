/** Demonstration analytics only. This module does not query the server or authorize access. */
export type CoverageStatus = 'submitted' | 'not_submitted' | 'unknown';
export type ReviewStatus = 'received' | 'needs_correction' | 'approved' | 'rejected' | 'withdrawn';
export type CoverageReviewStatus = ReviewStatus | 'none' | 'unknown';
export interface CoverageRegion { id: string; name: string; registerComplete: boolean; submissionsComplete: boolean }
export interface CoverageProperty { id: string; regionId: string; label: string; address: string }
// One authoritative snapshot per version; the latest version is not necessarily the latest approved plan.
export interface CoverageSubmission { propertyId: string; version: number; status: ReviewStatus }
export interface CoverageRow extends CoverageProperty { status: CoverageStatus; reviewStatus: CoverageReviewStatus }
export interface CoverageSummary { regionId: string; name: string; total: number; submitted: number; notSubmitted: number | null; unknown: number; coveragePercent: number | null; latestApproved: number | null; awaitingReview: number | null; needsCorrection: number | null }
const validStatuses: ReviewStatus[] = ['received', 'needs_correction', 'approved', 'rejected', 'withdrawn'];

/** Count each property once; never infer absence or latest review state from an incomplete feed. */
export function buildXrayCoverage(regions: CoverageRegion[], properties: CoverageProperty[], submissions: CoverageSubmission[]): { rows: CoverageRow[]; summaries: CoverageSummary[] } {
  if (new Set(regions.map(r => r.id)).size !== regions.length || new Set(properties.map(p => p.id)).size !== properties.length) throw new Error('duplicate_id');
  const regionMap = new Map(regions.map(r => [r.id, r]));
  if (properties.some(p => !p.id || !regionMap.has(p.regionId))) throw new Error('invalid_property');
  const latest = new Map<string, CoverageSubmission>();
  const versions = new Map<string, Map<number, ReviewStatus>>();
  for (const submission of submissions) {
    if (!submission.propertyId || !Number.isSafeInteger(submission.version) || submission.version < 1 || !validStatuses.includes(submission.status)) throw new Error('invalid_submission');
    let seen = versions.get(submission.propertyId);
    if (!seen) { seen = new Map(); versions.set(submission.propertyId, seen); }
    const previous = seen.get(submission.version);
    if (previous && previous !== submission.status) throw new Error('conflicting_version');
    seen.set(submission.version, submission.status);
    if (!latest.has(submission.propertyId) || latest.get(submission.propertyId)!.version < submission.version) latest.set(submission.propertyId, submission);
  }
  const rows: CoverageRow[] = properties.map(p => {
    const r = regionMap.get(p.regionId)!; const last = latest.get(p.id);
    return { ...p, status: last ? 'submitted' : r.registerComplete && r.submissionsComplete ? 'not_submitted' : 'unknown',
      reviewStatus: !r.submissionsComplete ? 'unknown' : last ? last.status : 'none' };
  });
  const summaries: CoverageSummary[] = regions.map(r => {
    const group = rows.filter(p => p.regionId === r.id); const count = group.filter(p => p.status === 'submitted').length;
    const complete = r.registerComplete && r.submissionsComplete;
    return { regionId: r.id, name: r.name, total: group.length, submitted: count,
      notSubmitted: complete ? group.length - count : null, unknown: group.filter(p => p.status === 'unknown').length,
      coveragePercent: complete && group.length > 0 ? Math.round(count / group.length * 1000) / 10 : null,
      latestApproved: complete ? group.filter(p => p.reviewStatus === 'approved').length : null,
      awaitingReview: complete ? group.filter(p => p.reviewStatus === 'received').length : null,
      needsCorrection: complete ? group.filter(p => p.reviewStatus === 'needs_correction').length : null };
  });
  return { rows, summaries };
}
