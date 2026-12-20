/**
 * INTEGRATION BOUNDARY ONLY — no HTTP route, database adapter, font sanitizer,
 * authentication provider or binary storage is wired here. Do not expose this
 * module as a production upload endpoint until those trusted dependencies exist.
 *
 * Required store contract: withTransaction commits before resolving, rolls back
 * all writes on failure, and every tx method applies the supplied tenant/org scope
 * in the DB. lockFontTemplate serializes publishers even for the first version.
 * The license lookup in a write transaction must lock the license against revocation
 * until commit. insertFontVersion, activateFontVersion and appendFontAudit must
 * return true only after performing their write; failure must abort all writes.
 * Stored assets must be immutable and writable only by the trusted publication
 * path; the read path cannot prove sanitation from the container signature.
 * The caller supplies only an opaque server-resolved session credential, never a
 * principal or role. The eventual HTTP layer must limit bodies before buffering,
 * enforce CSRF/session policy and avoid logging session credentials or font bytes.
 *
 * Sanitizer contract: separately isolated trusted service that parses, sanitizes and
 * validates the actual font; it MUST derive family and face from the font, enforce
 * resource limits, and reject malicious, malformed, unsupported or variable fonts.
 * A magic-byte check here is only an early reject, NOT font validation or security.
 */
export const MAX_LETTER_FONT_BYTES = 2 * 1024 * 1024;
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const validSession = value => typeof value === 'string' && value.length > 0 && value.length <= 512;
const validVersion = value => Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647;
const allowedFont = bytes => bytes instanceof Uint8Array && bytes.byteLength >= 48 && bytes.byteLength <= MAX_LETTER_FONT_BYTES && bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32;
const deny = () => new Error('access_denied');

async function authorized(tx, sessionId, orgId, licenseId, lockLicense) {
  const principal = await tx.findActivePrincipal(sessionId);
  if (!principal || principal.active !== true || !validId(principal.id) || !validId(principal.tenantId)) throw deny();
  const scope = { tenantId: principal.tenantId, orgId, principalId: principal.id };
  if (await tx.canManageCorrespondenceFonts(scope) !== true) throw deny();
  const license = await tx.findApprovedFontLicense({ ...scope, licenseId, lock: lockLicense });
  // License review is trusted server-side state, not an assertion from the upload form.
  if (!license || license.id !== licenseId || license.tenantId !== scope.tenantId || license.orgId !== orgId || license.status !== 'approved' || license.family !== 'B Mitra' || license.organizationUse !== true || license.webDistribution !== true) throw deny();
  return { scope, license };
}

/**
 * A new immutable, tenant-scoped version becomes active only after both font faces
 * pass the trusted sanitizer, repeated server-side authorization/license checks,
 * optimistic-version check and transactional storage + audit. Never embeds fonts.
 * Existing letter text and signatures are not modified by this boundary.
 */
export async function publishLetterFontTemplate(store, sanitizer, request = {}) {
  const { sessionId, orgId, licenseId, expectedVersion, regular, bold } = request;
  if (!store || typeof store.withTransaction !== 'function' || !sanitizer || typeof sanitizer.sanitize !== 'function' || !validSession(sessionId) || !validId(orgId) || !validId(licenseId) || !validVersion(expectedVersion) || !allowedFont(regular) || !allowedFont(bold)) throw deny();
  // Copy once before awaiting so a caller cannot change bytes during authorization.
  const regularCopy = Uint8Array.from(regular), boldCopy = Uint8Array.from(bold);
  await store.withTransaction(tx => authorized(tx, sessionId, orgId, licenseId, false));
  const clean = [];
  for (const [face, bytes] of [['regular', regularCopy], ['bold', boldCopy]]) {
    let result;
    try { result = await sanitizer.sanitize({ bytes, expectedFamily: 'B Mitra', expectedFace: face }); } catch { throw new Error('font_validation_failed'); }
    if (!result || result.ok !== true || result.family !== 'B Mitra' || result.face !== face || result.variable !== false || !allowedFont(result.bytes)) throw new Error('font_validation_failed');
    clean.push(Uint8Array.from(result.bytes));
  }
  return store.withTransaction(async tx => {
    // Check again after potentially slow validation; accounts and licenses can be revoked.
    const { scope, license } = await authorized(tx, sessionId, orgId, licenseId, true);
    const current = await tx.lockFontTemplate({ tenantId: scope.tenantId, orgId });
    if (!validVersion(current)) throw new Error('invalid_store_state');
    if (current !== expectedVersion) throw new Error('template_version_conflict');
    if (current === 2_147_483_647) throw new Error('template_version_exhausted');
    const nextVersion = current + 1;
    if (await tx.insertFontVersion({ tenantId: scope.tenantId, orgId, version: nextVersion, family: 'B Mitra', licenseId, regular: clean[0], bold: clean[1], licenseGrants: { organizationUse: true, webDistribution: true, pdfRender: license.pdfRender === true, wordEmbed: license.wordEmbed === true } }) !== true) throw new Error('font_storage_failed');
    if (await tx.activateFontVersion({ tenantId: scope.tenantId, orgId, version: nextVersion, expectedVersion: current }) !== true) throw new Error('font_storage_failed');
    if (await tx.appendFontAudit({ tenantId: scope.tenantId, orgId, principalId: scope.principalId, action: 'letter_font.publish', version: nextVersion, licenseId }) !== true) throw new Error('font_audit_failed');
    return { orgId, version: nextVersion, family: 'B Mitra' };
  });
}

/**
 * Retrieve a specific published version only for a document the authenticated
 * principal can currently read. The adapter MUST verify the document belongs to
 * this org and references exactly this version, not just that the user can read
 * some unrelated document. License revocation is checked on every call. The HTTP
 * integration must send private/no-store responses and reauthorize every request.
 */
export async function readLetterFontVersion(store, { sessionId, orgId, documentId, version } = {}) {
  if (!store || typeof store.withTransaction !== 'function' || !validSession(sessionId) || !validId(orgId) || !validId(documentId) || !validVersion(version) || version === 0) throw deny();
  return store.withTransaction(async tx => {
    const principal = await tx.findActivePrincipal(sessionId);
    if (!principal || principal.active !== true || !validId(principal.id) || !validId(principal.tenantId)) throw deny();
    const scope = { tenantId: principal.tenantId, orgId, principalId: principal.id, documentId, version };
    if (await tx.canViewCorrespondenceFont(scope) !== true) throw deny();
    const asset = await tx.findFontVersion({ tenantId: scope.tenantId, orgId, version });
    if (!asset || asset.tenantId !== scope.tenantId || asset.orgId !== orgId || asset.version !== version || asset.family !== 'B Mitra' || !validId(asset.licenseId) || !allowedFont(asset.regular) || !allowedFont(asset.bold)) throw deny();
    const license = await tx.findApprovedFontLicense({ tenantId: scope.tenantId, orgId, principalId: principal.id, licenseId: asset.licenseId, lock: true });
    if (!license || license.id !== asset.licenseId || license.tenantId !== scope.tenantId || license.orgId !== orgId || license.family !== 'B Mitra' || license.status !== 'approved' || license.organizationUse !== true || license.webDistribution !== true) throw deny();
    if (await tx.appendFontAudit({ ...scope, action: 'letter_font.read', licenseId: asset.licenseId }) !== true) throw new Error('font_audit_failed');
    return { version, family: asset.family, regular: Uint8Array.from(asset.regular), bold: Uint8Array.from(asset.bold) };
  });
}
