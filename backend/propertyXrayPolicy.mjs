/**
 * Authorization decision primitive only; NOT an HTTP endpoint or an authentication layer.
 * Every argument must come from server-validated session and authoritative records, never
 * from request body/headers. Do not enable real X-Ray access until the documented integration
 * requirements in docs/property-xray-security.md are implemented and independently reviewed.
 */
const MAX_RESPONDER_GRANT_MS = 15 * 60 * 1000;
const validId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200;
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

/** Returns only an access decision, never a plan or ownership details. Denies by default. */
export function authorizePropertyXray({ actor, property, action, ownership, incident, assignment, grant, nowMs } = {}) {
  const deny = { allowed: false };
  if (!actor || actor.authenticated !== true || actor.sessionActive !== true || !validId(actor.id) || !validId(actor.tenantId) ||
      !property || !validId(property.id) || !validId(property.tenantId) || actor.tenantId !== property.tenantId ||
      !validTime(nowMs) || !['read', 'edit'].includes(action)) return deny;

  if (ownership && ownership.status === 'verified' && ownership.revoked === false &&
      ownership.subjectId === actor.id && ownership.tenantId === property.tenantId && ownership.propertyId === property.id &&
      validTime(ownership.verifiedAtMs) && ownership.verifiedAtMs <= nowMs &&
      validTime(ownership.expiresAtMs) && nowMs < ownership.expiresAtMs) {
    return { allowed: true, basis: 'verified_owner' };
  }

  // Responder access is read-only and requires an independently issued, short-lived grant.
  if (action !== 'read' || !incident || !assignment || !grant) return deny;
  if (!['fire', 'ems'].includes(incident.kind) || incident.status !== 'active' || incident.confirmed !== true ||
      !validId(incident.id) || incident.tenantId !== property.tenantId || incident.propertyId !== property.id ||
      !validTime(incident.startedAtMs) || incident.startedAtMs > nowMs ||
      actor.responderKind !== incident.kind ||
      assignment.status !== 'active' || assignment.tenantId !== property.tenantId || assignment.incidentId !== incident.id || assignment.subjectId !== actor.id ||
      grant.status !== 'active' || grant.tenantId !== property.tenantId || grant.incidentId !== incident.id || grant.propertyId !== property.id || grant.subjectId !== actor.id ||
      !validTime(grant.issuedAtMs) || !validTime(grant.expiresAtMs) || grant.issuedAtMs < incident.startedAtMs || grant.issuedAtMs > nowMs ||
      grant.expiresAtMs <= nowMs || grant.expiresAtMs <= grant.issuedAtMs || grant.expiresAtMs - grant.issuedAtMs > MAX_RESPONDER_GRANT_MS) return deny;
  return { allowed: true, basis: 'assigned_responder' };
}
