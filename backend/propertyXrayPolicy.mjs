/**
 * Isolated decision primitive only, not an authentication or authorization boundary.
 * All arguments must come from authoritative, server-validated records, never the client.
 * No X-Ray storage or real operational access uses this code; see security prerequisites.
 */
const validId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200;
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

/** Submitted plans are never readable or editable merely by virtue of being the submitter or owner. */
export function authorizePropertyXray({ actor, property, action, targetSubmissionId, reviewAssignment, incident, areaProperty, teamAssignment, membership, grant, nowMs } = {}) {
  const deny = { allowed: false };
  if (!actor || actor.authenticated !== true || actor.sessionActive !== true || !validId(actor.id) || !validId(actor.tenantId) ||
      !property || !validId(property.id) || !validId(property.tenantId) || actor.tenantId !== property.tenantId ||
      !validTime(nowMs) || !['read', 'review'].includes(action)) return deny;

  // An independently authorized, assigned reviewer may inspect the submitted version.
  if (actor.role === 'xray_reviewer' && reviewAssignment && reviewAssignment.status === 'active' &&
      reviewAssignment.tenantId === property.tenantId && reviewAssignment.propertyId === property.id &&
      reviewAssignment.subjectId === actor.id && validId(targetSubmissionId) && reviewAssignment.submissionId === targetSubmissionId &&
      validTime(reviewAssignment.expiresAtMs) && nowMs < reviewAssignment.expiresAtMs) {
    return { allowed: true, basis: 'assigned_reviewer', submissionId: reviewAssignment.submissionId };
  }

  // Each individually authenticated team member has read-only access while all records remain active.
  if (action !== 'read' || !incident || !teamAssignment || !membership || !grant) return deny;
  if (!['fire', 'ems'].includes(incident.kind) || incident.status !== 'active' || incident.confirmed !== true ||
      !validId(incident.id) || incident.tenantId !== property.tenantId ||
      !areaProperty || areaProperty.status !== 'active' || areaProperty.tenantId !== property.tenantId || areaProperty.incidentId !== incident.id || areaProperty.propertyId !== property.id ||
      !validTime(incident.startedAtMs) || incident.startedAtMs > nowMs ||
      !['fire', 'ems'].includes(actor.responderKind) || !validId(teamAssignment.teamId) ||
      teamAssignment.status !== 'active' || teamAssignment.tenantId !== property.tenantId || teamAssignment.incidentId !== incident.id || teamAssignment.service !== actor.responderKind ||
      membership.status !== 'active' || membership.tenantId !== property.tenantId || membership.teamId !== teamAssignment.teamId || membership.subjectId !== actor.id ||
      grant.status !== 'active' || grant.tenantId !== property.tenantId || grant.incidentId !== incident.id || grant.propertyId !== property.id || grant.teamId !== teamAssignment.teamId ||
      !validTime(grant.issuedAtMs) || !validTime(grant.expiresAtMs) || grant.issuedAtMs < incident.startedAtMs || grant.issuedAtMs > nowMs ||
      grant.expiresAtMs <= nowMs || grant.expiresAtMs <= grant.issuedAtMs) return deny;
  return { allowed: true, basis: 'assigned_team_member' };
}
