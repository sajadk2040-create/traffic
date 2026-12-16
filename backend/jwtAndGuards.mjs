/**
 * Zero-dependency HS256 JWT, audience isolation, HttpOnly cookie & Shaparak HMAC helpers.
 * Production deployments should load a >=32-byte random JWT_SECRET (or RS256 JWKS for SSO).
 */
import crypto from 'node:crypto';

function b64urlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function b64urlDecode(str) {
  return Buffer.from(str, 'base64url');
}

export function signJwtHs256(payload, secret, ttlSec = 8 * 3600) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const fullPayload = { ...payload, iat: nowSec, exp: nowSec + ttlSec };
  const h = b64urlEncode(JSON.stringify(header));
  const p = b64urlEncode(JSON.stringify(fullPayload));
  const sig = crypto.createHmac('sha256', String(secret)).update(`${h}.${p}`).digest();
  return `${h}.${p}.${b64urlEncode(sig)}`;
}

export function verifyJwtHs256(token, secret, expectedAud) {
  if (!token || typeof token !== 'string') return { ok: false, error: 'missing_token' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'malformed_token' };
  const [h, p, s] = parts;
  const expectedSig = crypto.createHmac('sha256', String(secret)).update(`${h}.${p}`).digest();
  const actualSig = b64urlDecode(s);
  if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
    return { ok: false, error: 'bad_signature' };
  }
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(p).toString('utf8'));
  } catch {
    return { ok: false, error: 'bad_payload' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp < nowSec) {
    return { ok: false, error: 'token_expired' };
  }
  if (expectedAud) {
    const allowed = Array.isArray(expectedAud) ? expectedAud : [expectedAud];
    if (!allowed.includes(payload.aud)) {
      return { ok: false, error: 'audience_mismatch' };
    }
  }
  return { ok: true, payload };
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

export function buildSessionCookie(name, token, maxAgeSec, isProd) {
  const flags = [`${name}=${encodeURIComponent(token)}`, 'Path=/', `Max-Age=${maxAgeSec}`, 'HttpOnly', 'SameSite=Lax'];
  if (isProd) flags.push('Secure');
  return flags.join('; ');
}

export function clearSessionCookie(name) {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

/** Blueprint verification helper for Shaparak/PSP payment callback integrity */
export function verifyShaparakCallbackHmac(rawBody, signatureHex, merchantSecret) {
  if (!rawBody || !signatureHex || !merchantSecret) return false;
  const expected = crypto.createHmac('sha256', String(merchantSecret)).update(String(rawBody)).digest();
  let actual;
  try {
    actual = Buffer.from(String(signatureHex), 'hex');
  } catch {
    return false;
  }
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
