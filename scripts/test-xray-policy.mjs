import assert from 'node:assert/strict';
import { authorizePropertyXray as access } from '../backend/propertyXrayPolicy.mjs';

const nowMs = 1_800_000_000_000;
const actor = { id: 'user-1', tenantId: 'tenant-1', authenticated: true, sessionActive: true, responderKind: 'fire' };
const property = { id: 'property-1', tenantId: 'tenant-1' };
const ownership = { subjectId: actor.id, tenantId: actor.tenantId, propertyId: property.id, status: 'verified', revoked: false, verifiedAtMs: nowMs - 100, expiresAtMs: nowMs + 100 };
const incident = { id: 'incident-1', tenantId: actor.tenantId, propertyId: property.id, status: 'active', confirmed: true, kind: 'fire', startedAtMs: nowMs - 200 };
const assignment = { tenantId: actor.tenantId, subjectId: actor.id, incidentId: incident.id, status: 'active' };
const grant = { tenantId: actor.tenantId, subjectId: actor.id, incidentId: incident.id, propertyId: property.id, status: 'active', issuedAtMs: nowMs - 100, expiresAtMs: nowMs + 100 };
const base = { actor, property, action: 'read', nowMs };
const owner = { ...base, ownership };
const responder = { ...base, incident, assignment, grant };
assert.deepEqual(access(owner), { allowed: true, basis: 'verified_owner' });
assert.equal(access({ ...owner, action: 'edit' }).allowed, true);
for (const invalidOwnership of [
  { ...ownership, status: 'pending' }, { ...ownership, revoked: true }, { ...ownership, revoked: undefined },
  { ...ownership, expiresAtMs: nowMs }, { ...ownership, verifiedAtMs: nowMs + 1 },
  { ...ownership, subjectId: 'other' }, { ...ownership, propertyId: 'other' }, { ...ownership, tenantId: 'other' },
]) assert.equal(access({ ...owner, ownership: invalidOwnership }).allowed, false);
assert.deepEqual(access(responder), { allowed: true, basis: 'assigned_responder' });
assert.equal(access({ ...responder, action: 'edit' }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, tenantId: 'other' } }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, sessionActive: false } }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, authenticated: false } }).allowed, false);
assert.equal(access({ ...responder, actor: { ...actor, responderKind: 'ems' } }).allowed, false);
for (const bad of [
  { ...incident, status: 'closed' }, { ...incident, confirmed: false }, { ...incident, kind: 'ems' },
  { ...incident, propertyId: 'other' }, { ...incident, tenantId: 'other' }, { ...incident, startedAtMs: nowMs + 1 },
]) assert.equal(access({ ...responder, incident: bad }).allowed, false);
for (const bad of [
  { ...assignment, status: 'revoked' }, { ...assignment, subjectId: 'other' }, { ...assignment, incidentId: 'other' }, { ...assignment, tenantId: 'other' },
]) assert.equal(access({ ...responder, assignment: bad }).allowed, false);
for (const bad of [
  { ...grant, status: 'revoked' }, { ...grant, expiresAtMs: nowMs }, { ...grant, issuedAtMs: nowMs + 1 },
  { ...grant, issuedAtMs: nowMs - 300 }, { ...grant, expiresAtMs: nowMs + 15 * 60 * 1000 },
  { ...grant, subjectId: 'other' }, { ...grant, incidentId: 'other' }, { ...grant, propertyId: 'other' }, { ...grant, tenantId: 'other' },
]) assert.equal(access({ ...responder, grant: bad }).allowed, false);
assert.equal(access({ ...base, incident, grant }).allowed, false);
assert.equal(access({ ...base, ownership, nowMs: NaN }).allowed, false);
assert.equal(access().allowed, false);
console.log('✓ X-Ray policy primitive: deny-by-default, ownership, assignment, time limits and revocation');
