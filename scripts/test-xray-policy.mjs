import assert from 'node:assert/strict';
import { authorizePropertyXray as access } from '../backend/propertyXrayPolicy.mjs';

const nowMs = 1_800_000_000_000;
const actor = { id: 'user-1', tenantId: 'tenant-1', authenticated: true, sessionActive: true, responderKind: 'fire' };
const property = { id: 'property-1', tenantId: 'tenant-1' };
const incident = { id: 'incident-1', tenantId: actor.tenantId, propertyId: property.id, status: 'active', confirmed: true, kind: 'fire', startedAtMs: nowMs - 3_600_000 };
const teamAssignment = { tenantId: actor.tenantId, teamId: 'team-1', incidentId: incident.id, status: 'active', service: 'fire' };
const membership = { tenantId: actor.tenantId, subjectId: actor.id, teamId: teamAssignment.teamId, status: 'active' };
const grant = { tenantId: actor.tenantId, teamId: teamAssignment.teamId, incidentId: incident.id, propertyId: property.id, status: 'active', issuedAtMs: nowMs - 3_500_000, expiresAtMs: nowMs + 3_600_000 };
const areaProperty = { status: 'active', tenantId: actor.tenantId, incidentId: incident.id, propertyId: property.id };
const base = { actor, property, action: 'read', nowMs };
const responder = { ...base, incident, areaProperty, teamAssignment, membership, grant };
assert.deepEqual(access(responder), { allowed: true, basis: 'assigned_team_member' });
// A second authenticated, active member has the same team grant, not a shared identity.
assert.equal(access({ ...responder, actor: { ...actor, id: 'user-2' }, membership: { ...membership, subjectId: 'user-2' } }).allowed, true);
assert.equal(access({ ...responder, actor: { ...actor, id: 'user-2' } }).allowed, false);
assert.equal(access({ ...responder, action: 'review' }).allowed, false);
assert.equal(access({ ...responder, action: 'edit' }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, tenantId: 'other' } }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, sessionActive: false } }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, authenticated: false } }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, responderKind: 'ems' } }).allowed, false);
// EMS may be assigned to a fire incident as a separate team.
assert.equal(access({ ...responder, actor: { ...actor, responderKind: 'ems' }, teamAssignment: { ...teamAssignment, service: 'ems' } }).allowed, true);
for (const bad of [
  { ...incident, status: 'closed' }, { ...incident, confirmed: false }, { ...incident, kind: 'other' },
  { ...incident, tenantId: 'other' }, { ...incident, startedAtMs: nowMs + 1 },
]) assert.equal(access({ ...responder, incident: bad }).allowed, false);
// Each additional property needs its own independently approved area record and team grant.
const adjacentProperty = { id: 'property-2', tenantId: actor.tenantId };
const adjacent = { ...responder, property: adjacentProperty, areaProperty: { ...areaProperty, propertyId: adjacentProperty.id }, grant: { ...grant, propertyId: adjacentProperty.id } };
assert.equal(access(adjacent).allowed, true);
assert.equal(access({ ...adjacent, areaProperty: { ...areaProperty, propertyId: adjacentProperty.id, status: 'revoked' } }).allowed, false);
assert.equal(access({ ...adjacent, areaProperty }).allowed, false);
assert.equal(access({ ...adjacent, grant }).allowed, false);
assert.equal(access({ ...adjacent, areaProperty: { ...adjacent.areaProperty, tenantId: 'other' } }).allowed, false);
assert.equal(access({ ...adjacent, areaProperty: { ...adjacent.areaProperty, incidentId: 'other' } }).allowed, false);
assert.equal(access({ ...responder, areaProperty: undefined }).allowed, false);
for (const bad of [
  { ...teamAssignment, status: 'revoked' }, { ...teamAssignment, teamId: 'other' }, { ...teamAssignment, incidentId: 'other' }, { ...teamAssignment, tenantId: 'other' },
]) assert.equal(access({ ...responder, teamAssignment: bad }).allowed, false);
for (const bad of [
  { ...membership, status: 'revoked' }, { ...membership, subjectId: 'other' }, { ...membership, teamId: 'other' }, { ...membership, tenantId: 'other' },
]) assert.equal(access({ ...responder, membership: bad }).allowed, false);
for (const bad of [
  { ...grant, status: 'revoked' }, { ...grant, expiresAtMs: nowMs }, { ...grant, issuedAtMs: nowMs + 1 },
  { ...grant, issuedAtMs: incident.startedAtMs - 1 }, { ...grant, teamId: 'other' },
  { ...grant, incidentId: 'other' }, { ...grant, propertyId: 'other' }, { ...grant, tenantId: 'other' },
]) assert.equal(access({ ...responder, grant: bad }).allowed, false);
assert.equal(access({ ...base, incident, grant }).allowed, false);
assert.equal(access({ ...base, ownership: { status: 'verified', subjectId: actor.id, propertyId: property.id } }).allowed, false);
const reviewer = { id: 'expert-1', tenantId: actor.tenantId, authenticated: true, sessionActive: true, role: 'xray_reviewer' };
const reviewAssignment = { status: 'active', tenantId: actor.tenantId, propertyId: property.id, subjectId: reviewer.id, submissionId: 'submission-1', expiresAtMs: nowMs + 1 };
const review = { actor: reviewer, property, action: 'review', targetSubmissionId: 'submission-1', reviewAssignment, nowMs };
assert.deepEqual(access(review), { allowed: true, basis: 'assigned_reviewer', submissionId: 'submission-1' });
assert.equal(access({ ...review, action: 'read' }).allowed, true);
assert.equal(access({ ...review, targetSubmissionId: 'submission-2' }).allowed, false);
assert.equal(access({ ...review, reviewAssignment: { ...reviewAssignment, status: 'revoked' } }).allowed, false);
assert.equal(access({ ...review, reviewAssignment: { ...reviewAssignment, expiresAtMs: nowMs } }).allowed, false);
assert.equal(access({ ...review, actor: { ...reviewer, role: 'citizen' } }).allowed, false);
assert.equal(access({ ...review, actor: { ...reviewer, id: 'other' } }).allowed, false);
assert.equal(access({ ...base, nowMs: NaN }).allowed, false);
assert.equal(access().allowed, false);
console.log('✓ X-Ray policy primitive: team membership, incident lifecycle, reviewer scope and no submitter read');
