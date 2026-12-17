/**
 * Zero-dependency Node.js API server blueprint for Municipal Traffic Platform.
 * Mirrors backend/schema.sql (tenant_id RLS, strict ANPR guard, licensing/seat quotas,
 * concurrent-session anti-sharing guard, self-service password reset & actionable audit logs).
 * Swap memStore with `pg` Pool executing `SET LOCAL app.tenant_id / app.role_id`.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { URL } from 'node:url';
import {
  buildSessionCookie,
  clearSessionCookie,
  parseCookies,
  signJwtHs256,
  verifyJwtHs256,
} from './jwtAndGuards.mjs';
import { createStorageAdapter } from './dbAdapter.mjs';

const storage = await createStorageAdapter();

const PORT = Number(process.env.PORT ?? 4000);
const IS_PROD = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-only-ephemeral-secret-change-in-prod';
const ALLOW_DEV_HEADERS = !IS_PROD && process.env.ALLOW_DEV_HEADERS !== 'false';
const ANPR_ALLOWED_ROLES = new Set(['control_center', 'police']);
const ADMIN_ROLES = new Set(['super_admin', 'deputy', 'org_admin']);

function hashSecret(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifySecret(plain, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(plain), salt, 32);
  const storedBuf = Buffer.from(keyHex, 'hex');
  return storedBuf.length === derived.length && crypto.timingSafeEqual(derived, storedBuf);
}

function sha256(val) {
  return crypto.createHash('sha256').update(String(val)).digest('hex');
}

const memStore = {
  crashes: [],
  anprCases: [],
  anprAuditLog: [],
  payments: [],
  frictionCases: [],
  frictionTickets: [],
  parkingLots: [],
  parkingReservations: [],
  wallets: {},
  walletLedger: [],
  towRecords: [],
  urbanStructures: [],
  teams: [],
  resourceShares: [],
  emergencyOverrides: [],
  permitCases: [],
  propertyDossiers: [],
  fireIncidents: [],
  emsIncidents: [],
  crisisMedia: [],
  usedTreasuryRefs: new Set(),
  usedReceiptHashes: new Set(),
  usedPhotoHashes: new Set(),
  systemPolicy: {
    publicReportRateLimitPerHour: Number(process.env.PUBLIC_RATE_LIMIT_PER_HOUR ?? 30),
    publicReportBurstPerMin: 10,
    academicDiscountPct: 65,
    vatPct: 10,
  },
  publicReportBuckets: new Map(),
  orgPolicies: {
    org_deputy: {
      id: 'org_deputy',
      tenantId: 'tenant_shiraz',
      orgLabel: 'معاونت حمل‌ونقل و ترافیک',
      seatLimit: 10,
      enabledFeatures: ['core_map', 'simulation', 'transit_designer', 'freight_compliance', 'grade_loops', 'tis_finance', 'service_facilities'],
      sessionPolicy: 'reject_new',
      maxConcurrentSessions: 1,
      monthlyDeviceSwapLimit: 4,
    },
  },
  users: [
    {
      id: 'u_demo_1',
      tenantId: 'tenant_shiraz',
      orgId: 'org_deputy',
      username: 'deputy.mgr',
      fullName: 'مدیر معاونت حمل‌ونقل',
      phone: '09170000001',
      email: 'deputy@example.invalid',
      roleId: 'deputy',
      passwordHash: hashSecret('DemoPass!2026'),
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntilMs: 0,
      featureOverrides: {},
      knownDevices: [],
      deviceSwapCountMonth: 0,
      sharingRiskScore: 0,
      active: true,
    },
  ],
  resetTokens: [],
  sessions: [],
  auditLogs: [],
};

function sanitizeUser(u) {
  const { passwordHash, ...safe } = u;
  void passwordHash;
  return safe;
}

const SERVER_STARTED_AT_MS = Date.now();
const metricsState = {
  httpRequestsTotal: 0,
  http4xxTotal: 0,
  http5xxTotal: 0,
};

function computeAuditEntryHash(rec) {
  const payload = [
    rec.prevHash ?? 'GENESIS',
    rec.id ?? '',
    rec.createdAtIso ?? '',
    rec.tenantId ?? '',
    rec.actorRole ?? '',
    rec.action ?? '',
    rec.severity ?? '',
    rec.category ?? '',
    rec.detail ?? '',
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function pushAudit(entry) {
  const prevHash = memStore.auditLogs[0]?.entryHash ?? 'GENESIS';
  const rec = {
    id: `log_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
    remediationStatus: 'open',
    remediatedBy: null,
    remediatedAtIso: null,
    createdAtIso: new Date().toISOString(),
    ...entry,
    prevHash,
  };
  rec.entryHash = computeAuditEntryHash(rec);
  memStore.auditLogs.unshift(rec);
  return rec;
}

function verifyAuditHashChain(logs) {
  // memStore.auditLogs is newest-first; walk oldest-first from GENESIS
  const chronological = [...logs].reverse();
  let expectedPrev = 'GENESIS';
  for (const rec of chronological) {
    if (!rec.entryHash) {
      // Legacy pre-BM seed record before hash-chain activation: anchor chain forward
      expectedPrev = 'GENESIS';
      continue;
    }
    if ((rec.prevHash ?? 'GENESIS') !== expectedPrev) {
      return { ok: false, checked: chronological.length, brokenAtId: rec.id, reason: 'prev_hash_mismatch' };
    }
    const recomputed = computeAuditEntryHash(rec);
    if (recomputed !== rec.entryHash) {
      return { ok: false, checked: chronological.length, brokenAtId: rec.id, reason: 'entry_hash_tampered' };
    }
    expectedPrev = rec.entryHash;
  }
  return { ok: true, checked: chronological.length, brokenAtId: null, headHash: logs[0]?.entryHash ?? null };
}

function buildPrometheusMetrics() {
  const uptimeSec = Math.floor((Date.now() - SERVER_STARTED_AT_MS) / 1000);
  const activeSessions = memStore.sessions.filter((s) => !s.revoked).length;
  const activeRes = (memStore.parkingReservations ?? []).filter((r) => r.status === 'active' || r.status === 'checked_in').length;
  const rss = process.memoryUsage().rss;
  return [
    '# HELP traffic_http_requests_total Total HTTP requests served.',
    '# TYPE traffic_http_requests_total counter',
    `traffic_http_requests_total ${metricsState.httpRequestsTotal}`,
    '# HELP traffic_http_errors_4xx_total Total HTTP 4xx responses.',
    '# TYPE traffic_http_errors_4xx_total counter',
    `traffic_http_errors_4xx_total ${metricsState.http4xxTotal}`,
    '# HELP traffic_http_errors_5xx_total Total HTTP 5xx responses.',
    '# TYPE traffic_http_errors_5xx_total counter',
    `traffic_http_errors_5xx_total ${metricsState.http5xxTotal}`,
    '# HELP traffic_uptime_seconds Backend process uptime in seconds.',
    '# TYPE traffic_uptime_seconds gauge',
    `traffic_uptime_seconds ${uptimeSec}`,
    '# HELP traffic_active_sessions Active non-revoked user sessions.',
    '# TYPE traffic_active_sessions gauge',
    `traffic_active_sessions ${activeSessions}`,
    '# HELP traffic_audit_logs_total Total audit log records in memory.',
    '# TYPE traffic_audit_logs_total gauge',
    `traffic_audit_logs_total ${memStore.auditLogs.length}`,
    '# HELP traffic_friction_cases_total Total urban friction cases.',
    '# TYPE traffic_friction_cases_total gauge',
    `traffic_friction_cases_total ${(memStore.frictionCases ?? []).length}`,
    '# HELP traffic_parking_reservations_active Active or checked-in parking reservations.',
    '# TYPE traffic_parking_reservations_active gauge',
    `traffic_parking_reservations_active ${activeRes}`,
    '# HELP traffic_wallet_accounts_total Total wallet accounts.',
    '# TYPE traffic_wallet_accounts_total gauge',
    `traffic_wallet_accounts_total ${Object.keys(memStore.wallets ?? {}).length}`,
    '# HELP traffic_process_resident_memory_bytes Process RSS memory in bytes.',
    '# TYPE traffic_process_resident_memory_bytes gauge',
    `traffic_process_resident_memory_bytes ${rss}`,
    '',
  ].join('\n');
}

const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? process.env.ALLOWED_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '*'),
);
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES ?? 1024 * 1024); // 1 MB hard cap

function buildSecurityHeaders(req) {
  const origin = String(req?.headers?.origin ?? '');
  const hdrs = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Tenant-Id, X-Org-Role, X-Device-Id',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    Vary: 'Origin',
  };
  if (IS_PROD) {
    hdrs['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    hdrs['Access-Control-Allow-Origin'] = origin;
    hdrs['Access-Control-Allow-Credentials'] = 'true';
  }
  return hdrs;
}

function sendJson(res, status, payload, extraHeaders = {}, req = null) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...buildSecurityHeaders(req),
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;
    req.on('data', (c) => {
      if (aborted) return;
      total += c.length;
      if (total > maxBytes) {
        aborted = true;
        const err = new Error(`Payload exceeds limit (${maxBytes} bytes)`);
        err.statusCode = 413;
        return reject(err);
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (aborted) return;
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function extractContext(req) {
  const ipAddr = String(req.socket.remoteAddress ?? '127.0.0.1');
  const authHdr = String(req.headers.authorization ?? '');
  const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : '';
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = bearer || cookies.mt_session || '';
  const authSource = bearer ? 'bearer' : cookies.mt_session ? 'cookie' : 'none';

  if (rawToken) {
    const ver = verifyJwtHs256(rawToken, JWT_SECRET, ['org_portal', 'super_admin', 'public_guest']);
    if (ver.ok) {
      const sid = ver.payload.sid;
      const activeSess = sid ? memStore.sessions.find((s) => s.sessionId === sid && !s.revoked) : null;
      if (sid && !activeSess) {
        return { tenantId: 'tenant_shiraz', roleId: 'guest', aud: 'public_guest', authSource, ipAddr, authOk: false, sessionRevoked: true };
      }
      return {
        tenantId: String(ver.payload.tenantId ?? 'tenant_shiraz'),
        roleId: String(ver.payload.roleId ?? 'guest'),
        aud: String(ver.payload.aud ?? 'org_portal'),
        sessionId: sid ?? null,
        authSource,
        ipAddr,
        authOk: true,
      };
    }
    return { tenantId: 'tenant_shiraz', roleId: 'guest', aud: 'public_guest', authSource, ipAddr, authOk: false };
  }

  // Dev/sandbox backward compatibility only when NODE_ENV !== 'production' and ALLOW_DEV_HEADERS !== 'false'
  if (ALLOW_DEV_HEADERS) {
    const tenantId = String(req.headers['x-tenant-id'] ?? 'tenant_shiraz');
    const roleId = String(req.headers['x-org-role'] ?? 'deputy');
    return { tenantId, roleId, aud: roleId === 'super_admin' ? 'super_admin' : 'org_portal', sessionId: null, authSource: 'dev_header', ipAddr, authOk: true };
  }

  return { tenantId: 'tenant_shiraz', roleId: 'guest', aud: 'public_guest', sessionId: null, authSource: 'none', ipAddr, authOk: false };
}

// Phase CB: Zero-dep Server-Sent Events (SSE) Live Push Hub for Citizen Navigators
const sseClients = new Set();
let liveSeq = 0;
function broadcastLiveEvent(evt) {
  liveSeq += 1;
  const payload = JSON.stringify({
    id: `srv_${Date.now().toString(36)}_${liveSeq}`,
    rev: liveSeq,
    atIso: new Date().toISOString(),
    ...evt,
    message: evt.confidential
      ? 'محدودیت موقت ترافیکی — مسیر جایگزین در مسیریاب فعال است.'
      : evt.message,
  });
  for (const clientRes of sseClients) {
    try {
      clientRes.write(`data: ${payload}\n\n`);
    } catch {
      sseClients.delete(clientRes);
    }
  }
}

const server = http.createServer(async (req, res) => {
  metricsState.httpRequestsTotal += 1;
  res.on('finish', () => {
    if (res.statusCode >= 500) metricsState.http5xxTotal += 1;
    else if (res.statusCode >= 400) metricsState.http4xxTotal += 1;
  });

  // Attach security + strict allowlist CORS headers consistently (including preflight)
  const _origWriteHead = res.writeHead.bind(res);
  res.writeHead = (status, hdrs) => _origWriteHead(status, { ...buildSecurityHeaders(req), ...(hdrs ?? {}) });

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const { tenantId, roleId, ipAddr, sessionId: ctxSessionId, authSource } = extractContext(req);

  if (url.pathname === '/metrics' && req.method === 'GET') {
    const metricsToken = process.env.METRICS_TOKEN;
    if (IS_PROD && metricsToken && req.headers.authorization !== `Bearer ${metricsToken}`) {
      return sendJson(res, 403, { error: 'METRICS_TOKEN required' }, {}, req);
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
    return res.end(buildPrometheusMetrics());
  }

  // CSRF Origin guard for cookie-authenticated mutating requests
  if (
    authSource === 'cookie' &&
    ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method ?? '') &&
    req.headers.origin &&
    !ALLOWED_ORIGINS.has(String(req.headers.origin))
  ) {
    return sendJson(res, 403, { error: 'CSRF guard: foreign Origin rejected for cookie-authenticated mutation' }, {}, req);
  }

  if (url.pathname === '/ready') {
    return sendJson(res, 200, {
      ready: true,
      storage: storage.health(),
      schemaVersion: '0009_crisis_media',
      maxBodyBytes: MAX_BODY_BYTES,
    });
  }

  try {
    if (url.pathname === '/health') {
      return sendJson(res, 200, { ok: true, service: 'municipal-traffic-api', tenantId, storage: await storage.health() });
    }

    // Admin-configurable system policies (including publicReportRateLimitPerHour = 30 default)
    if (url.pathname === '/api/admin/policies' && req.method === 'GET') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      return sendJson(res, 200, { tenantId, policy: memStore.systemPolicy });
    }
    if (url.pathname === '/api/admin/policies' && req.method === 'PATCH') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const before = { ...memStore.systemPolicy };
      const body = await readBody(req);
      if (body.publicReportRateLimitPerHour !== undefined) {
        memStore.systemPolicy.publicReportRateLimitPerHour = Math.max(5, Math.min(500, Number(body.publicReportRateLimitPerHour)));
      }
      if (body.publicReportBurstPerMin !== undefined) {
        memStore.systemPolicy.publicReportBurstPerMin = Math.max(2, Math.min(120, Number(body.publicReportBurstPerMin)));
      }
      if (body.academicDiscountPct !== undefined) {
        memStore.systemPolicy.academicDiscountPct = Math.max(0, Math.min(100, Number(body.academicDiscountPct)));
      }
      if (body.vatPct !== undefined) {
        memStore.systemPolicy.vatPct = Math.max(0, Math.min(30, Number(body.vatPct)));
      }
      pushAudit({ tenantId, actorRole: roleId, category: 'admin', severity: 'info', action: 'policy.updated', detail: `تغییر نرخ‌گذاری / Rate Limit به ${memStore.systemPolicy.publicReportRateLimitPerHour} گزارش در ساعت`, ipAddr, beforeJson: before, afterJson: memStore.systemPolicy });
      return sendJson(res, 200, { ok: true, policy: memStore.systemPolicy });
    }

    // Unified Crash Registry (with configurable public rate limit)
    if (url.pathname === '/api/crashes' && req.method === 'GET') {
      const list = memStore.crashes.filter((c) => c.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }
    if (url.pathname === '/api/crashes' && req.method === 'POST') {
      const bucketKey = `${tenantId}:${ipAddr}`;
      const rl = await storage.checkHourlyRateLimit(bucketKey, memStore.systemPolicy.publicReportRateLimitPerHour);
      if (!rl.allowed) {
        return sendJson(res, 429, { error: 'rate_limit_exceeded', limitPerHour: rl.limitPerHour, store: rl.store });
      }
      const body = await readBody(req);
      const rec = {
        id: `cr_${Date.now().toString(36)}`,
        tenantId,
        source: body.source ?? (roleId === 'police' ? 'police_official' : 'crowd_nav'),
        severity: body.severity ?? 'pdo',
        edgeId: body.edgeId ?? '',
        causes: Array.isArray(body.causes) ? body.causes : ['driver_inattention'],
        estimatedDamageMillionToman: Number(body.estimatedDamageMillionToman ?? 0),
        reportedByRole: roleId,
        createdAtIso: new Date().toISOString(),
      };
      memStore.crashes.unshift(rec);
      pushAudit({ tenantId, actorRole: roleId, category: 'crash', severity: 'info', action: 'crash.created', detail: `ثبت تصادف ${rec.id} روی معبر ${rec.edgeId}`, ipAddr, afterJson: rec });
      return sendJson(res, 201, rec);
    }

    // Strictly Isolated ANPR Watch
    if (url.pathname.startsWith('/api/anpr/')) {
      if (!ANPR_ALLOWED_ROLES.has(roleId)) {
        if (url.pathname === '/api/anpr/summary' && req.method === 'GET') {
          const openCount = memStore.anprCases.filter((c) => c.tenantId === tenantId && c.status === 'open').length;
          return sendJson(res, 200, { tenantId, anonymized: true, openCases: openCount });
        }
        pushAudit({ tenantId, actorRole: roleId, category: 'security', severity: 'security', action: 'anpr.access_denied', detail: `تلاش غیرمجاز نقش ${roleId} برای دسترسی به ${url.pathname}`, ipAddr });
        return sendJson(res, 403, { error: 'ANPR watch is restricted to control_center and police roles' });
      }
      if (url.pathname === '/api/anpr/cases' && req.method === 'GET') {
        return sendJson(res, 200, {
          tenantId,
          cases: memStore.anprCases.filter((c) => c.tenantId === tenantId),
          auditLog: memStore.anprAuditLog.filter((a) => a.tenantId === tenantId).slice(0, 50),
        });
      }
      if (url.pathname === '/api/anpr/cases' && req.method === 'POST') {
        const body = await readBody(req);
        const item = {
          id: `wc_${Date.now().toString(36)}`,
          tenantId,
          caseRefCode: String(body.caseRefCode ?? 'REF'),
          plateMasked: String(body.plateMasked ?? '****'),
          status: 'open',
          createdAtIso: new Date().toISOString(),
        };
        memStore.anprCases.unshift(item);
        memStore.anprAuditLog.unshift({ id: `aud_${Date.now().toString(36)}`, tenantId, actorRole: roleId, action: 'create_case', caseId: item.id, atIso: new Date().toISOString() });
        return sendJson(res, 201, item);
      }
    }

    // Permit Payment Ledger
    if (url.pathname === '/api/payments' && req.method === 'GET') {
      const list = memStore.payments.filter((p) => p.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }
    if (url.pathname === '/api/payments' && req.method === 'POST') {
      const body = await readBody(req);
      const item = {
        id: `pay_${Date.now().toString(36)}`,
        tenantId,
        permitId: String(body.permitId ?? ''),
        amountToman: Number(body.amountToman ?? 0),
        status: 'pending',
        trackingCode: `SHZP-${Date.now().toString(36).toUpperCase().slice(-6)}`,
        createdAtIso: new Date().toISOString(),
      };
      memStore.payments.unshift(item);
      pushAudit({ tenantId, actorRole: roleId, category: 'finance', severity: 'info', action: 'payment.created', detail: `ایجاد تراکنش مجوز ${item.trackingCode}`, ipAddr, afterJson: item });
      return sendJson(res, 201, item);
    }

    // Phase AS: Licensing State & Seat Quotas
    if (url.pathname === '/api/licensing/state' && req.method === 'GET') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const users = memStore.users.filter((u) => u.tenantId === tenantId).map(sanitizeUser);
      const orgs = Object.values(memStore.orgPolicies).filter((o) => o.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, orgs, users, activeSessions: memStore.sessions.filter((s) => s.tenantId === tenantId && !s.revoked) });
    }

    if (url.pathname === '/api/licensing/users' && req.method === 'POST') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const body = await readBody(req);
      const org = memStore.orgPolicies[String(body.orgId ?? 'org_deputy')];
      if (!org || org.tenantId !== tenantId) return sendJson(res, 404, { error: 'Org policy not found' });
      const used = memStore.users.filter((u) => u.orgId === org.id && u.active).length;
      if (used >= org.seatLimit) {
        pushAudit({ tenantId, actorRole: roleId, category: 'licensing', severity: 'warn', action: 'seat.limit_reached', detail: `سقف ${org.seatLimit} کاربر در «${org.orgLabel}» تکمیل شده است`, ipAddr });
        return sendJson(res, 403, { error: 'seat_limit_reached', seatLimit: org.seatLimit, used });
      }
      const tempPass = String(body.tempPassword ?? crypto.randomBytes(6).toString('base64url'));
      const newUser = {
        id: `u_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        tenantId,
        orgId: org.id,
        username: String(body.username ?? `user_${Date.now().toString(36).slice(-4)}`),
        fullName: String(body.fullName ?? 'کاربر جدید'),
        phone: body.phone ? String(body.phone) : null,
        email: body.email ? String(body.email) : null,
        roleId: String(body.roleId ?? 'studies_dir'),
        passwordHash: hashSecret(tempPass),
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntilMs: 0,
        featureOverrides: body.featureOverrides ?? {},
        knownDevices: [],
        deviceSwapCountMonth: 0,
        sharingRiskScore: 0,
        active: true,
      };
      memStore.users.push(newUser);
      pushAudit({ tenantId, actorRole: roleId, targetUserId: newUser.id, category: 'admin', severity: 'info', action: 'user.created', detail: `ایجاد کاربر ${newUser.username} با رمز موقت (تغییر اجباری در اولین ورود)`, ipAddr, afterJson: sanitizeUser(newUser) });
      return sendJson(res, 201, { user: sanitizeUser(newUser), ...(IS_PROD ? {} : { tempPassword: tempPass }) });
    }

    // Admin edit user / unlock / force password reset / feature override
    const userPatchMatch = url.pathname.match(/^\/api\/licensing\/users\/([^/]+)$/);
    if (userPatchMatch && req.method === 'PATCH') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const u = memStore.users.find((x) => x.id === userPatchMatch[1] && x.tenantId === tenantId);
      if (!u) return sendJson(res, 404, { error: 'User not found' });
      const before = sanitizeUser(u);
      const body = await readBody(req);
      if (body.fullName !== undefined) u.fullName = String(body.fullName);
      if (body.phone !== undefined) u.phone = body.phone ? String(body.phone) : null;
      if (body.email !== undefined) u.email = body.email ? String(body.email) : null;
      if (body.roleId !== undefined) u.roleId = String(body.roleId);
      if (body.active !== undefined) u.active = Boolean(body.active);
      if (body.featureOverrides && typeof body.featureOverrides === 'object') u.featureOverrides = { ...u.featureOverrides, ...body.featureOverrides };
      if (body.unlock === true) { u.lockedUntilMs = 0; u.failedLoginAttempts = 0; }
      if (body.resetRisk === true) { u.sharingRiskScore = 0; u.deviceSwapCountMonth = 0; }
      let tempPassword;
      if (body.forcePasswordReset === true) {
        tempPassword = crypto.randomBytes(6).toString('base64url');
        u.passwordHash = hashSecret(tempPassword);
        u.mustChangePassword = true;
        for (const s of memStore.sessions) {
          if (s.userId === u.id && !s.revoked) { s.revoked = true; s.revokedReason = 'password_reset'; }
        }
      }
      pushAudit({ tenantId, actorRole: roleId, targetUserId: u.id, category: 'admin', severity: body.forcePasswordReset ? 'warn' : 'info', action: 'user.updated', detail: `ویرایش مشخصات/دسترسی کاربر ${u.username}`, ipAddr, beforeJson: before, afterJson: sanitizeUser(u) });
      return sendJson(res, 200, { user: sanitizeUser(u), ...(tempPassword && !IS_PROD ? { tempPassword } : {}) });
    }

    // Auth Login with concurrent-session anti-sharing guard & lockout
    if (url.pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await readBody(req);
      const u = memStore.users.find((x) => x.username === String(body.username ?? '') && x.tenantId === tenantId);
      if (!u || !u.active) return sendJson(res, 401, { error: 'invalid_credentials' });
      const nowMs = Date.now();
      if (u.lockedUntilMs > nowMs) {
        return sendJson(res, 423, { error: 'account_locked', lockedUntilIso: new Date(u.lockedUntilMs).toISOString() });
      }
      if (!verifySecret(body.password ?? '', u.passwordHash)) {
        u.failedLoginAttempts += 1;
        if (u.failedLoginAttempts >= 5) {
          u.lockedUntilMs = nowMs + 15 * 60_000;
          pushAudit({ tenantId, actorRole: u.roleId, targetUserId: u.id, category: 'security', severity: 'critical', action: 'auth.account_locked', detail: `قفل موقت حساب ${u.username} پس از ۵ تلاش ناموفق`, ipAddr, actionableKind: 'unlock_user', actionableRef: u.id });
        }
        return sendJson(res, 401, { error: 'invalid_credentials', failedAttempts: u.failedLoginAttempts });
      }
      u.failedLoginAttempts = 0;

      const deviceFp = String(body.deviceFingerprint ?? req.headers['x-device-id'] ?? 'unknown_dev');
      const deviceLabel = String(body.deviceLabel ?? 'مرورگر وب');
      const org = memStore.orgPolicies[u.orgId];
      const maxSess = org?.maxConcurrentSessions ?? 1;
      const activeOther = memStore.sessions.filter((s) => s.userId === u.id && !s.revoked && s.deviceFingerprint !== deviceFp);

      let kickedSessionId = null;
      if (activeOther.length >= maxSess) {
        if ((org?.sessionPolicy ?? 'reject_new') === 'reject_new') {
          u.sharingRiskScore = Math.min(100, u.sharingRiskScore + 20);
          pushAudit({
            tenantId, actorRole: u.roleId, targetUserId: u.id, category: 'security', severity: 'security',
            action: 'auth.concurrent_blocked',
            detail: `تلاش ورود هم‌زمان ${u.username} از «${deviceLabel}» مسدود شد (نشست فعال روی «${activeOther[0].deviceLabel}»)`,
            ipAddr, deviceLabel, actionableKind: 'kick_session', actionableRef: activeOther[0].sessionId,
          });
          return sendJson(res, 409, { error: 'concurrent_session_blocked', activeDevice: activeOther[0].deviceLabel, sharingRiskScore: u.sharingRiskScore });
        }
        activeOther[0].revoked = true;
        activeOther[0].revokedReason = 'kicked_by_new_login';
        kickedSessionId = activeOther[0].sessionId;
        u.sharingRiskScore = Math.min(100, u.sharingRiskScore + 15);
      }

      if (!u.knownDevices.includes(deviceFp)) {
        if (u.knownDevices.length > 0) u.deviceSwapCountMonth += 1;
        u.knownDevices.push(deviceFp);
      }
      const sess = {
        sessionId: `sid_${crypto.randomUUID()}`,
        tenantId, userId: u.id, deviceFingerprint: deviceFp, deviceLabel, ipAddr,
        startedAtIso: new Date(nowMs).toISOString(), lastSeenMs: nowMs, revoked: false,
      };
      memStore.sessions.push(sess);
      const tokenAud = u.roleId === 'super_admin' ? 'super_admin' : 'org_portal';
      const accessToken = signJwtHs256(
        { sub: u.id, sid: sess.sessionId, tenantId, roleId: u.roleId, aud: tokenAud },
        JWT_SECRET,
        8 * 3600,
      );
      pushAudit({ tenantId, actorRole: u.roleId, targetUserId: u.id, category: 'auth', severity: 'info', action: 'auth.login_ok', detail: `ورود موفق ${u.username} از «${deviceLabel}»`, ipAddr, deviceLabel, actionableKind: 'kick_session', actionableRef: sess.sessionId });
      return sendJson(
        res,
        200,
        { ok: true, sessionId: sess.sessionId, accessToken, aud: tokenAud, mustChangePassword: u.mustChangePassword, kickedSessionId, user: sanitizeUser(u) },
        { 'Set-Cookie': buildSessionCookie('mt_session', accessToken, 8 * 3600, IS_PROD) },
      );
    }

    // Logout: revokes the active session cleanly, clears HttpOnly cookie & logs audit event
    if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
      const body = await readBody(req);
      const sid = String(body.sessionId ?? ctxSessionId ?? '').trim();
      if (!sid) return sendJson(res, 400, { error: 'sessionId_required' });
      const sess = memStore.sessions.find((s) => s.sessionId === sid && s.tenantId === tenantId);
      if (!sess) return sendJson(res, 404, { error: 'session_not_found' });
      if (!sess.revoked) {
        sess.revoked = true;
        sess.revokedReason = 'user_logout';
        sess.revokedAtIso = new Date().toISOString();
      }
      pushAudit({ tenantId, actorRole: roleId, targetUserId: sess.userId, category: 'auth', severity: 'info', action: 'auth.logout', detail: `خروج عادی کاربر و ابطال نشست ${sess.sessionId}`, ipAddr, deviceLabel: sess.deviceLabel });
      return sendJson(res, 200, { ok: true, revokedSessionId: sess.sessionId }, { 'Set-Cookie': clearSessionCookie('mt_session') });
    }

    // Self-service Forgot Password (generates single-use hashed 6-digit OTP, 10-min TTL)
    if (url.pathname === '/api/auth/forgot-password' && req.method === 'POST') {
      const body = await readBody(req);
      const identifier = String(body.identifier ?? '').trim();
      const u = memStore.users.find((x) => x.tenantId === tenantId && (x.username === identifier || x.email === identifier || x.phone === identifier));
      if (!u) {
        // Always return generic 200 to prevent username enumeration
        return sendJson(res, 200, { ok: true, message: 'اگر حساب موجود باشد کد یک‌بارمصرف ارسال می‌شود' });
      }
      const otp = String(crypto.randomInt(100000, 999999));
      const rec = {
        id: `rst_${crypto.randomUUID()}`,
        tenantId, userId: u.id,
        tokenHash: sha256(otp),
        channel: u.phone ? 'sms_otp' : 'email_link',
        expiresAtMs: Date.now() + 10 * 60_000,
        usedAtIso: null,
      };
      memStore.resetTokens.unshift(rec);
      pushAudit({ tenantId, actorRole: u.roleId, targetUserId: u.id, category: 'auth', severity: 'info', action: 'auth.password_reset_requested', detail: `درخواست بازیابی رمز عبور برای ${u.username} (${rec.channel})`, ipAddr });
      return sendJson(res, 200, {
        ok: true,
        channel: rec.channel,
        maskedTarget: u.phone ? `${u.phone.slice(0, 4)}***${u.phone.slice(-2)}` : u.email,
        ...(IS_PROD ? {} : { debugOtp: otp }),
      });
    }

    // Complete Self-Service Password Reset (revokes all prior sessions)
    if (url.pathname === '/api/auth/reset-password' && req.method === 'POST') {
      const body = await readBody(req);
      const u = memStore.users.find((x) => x.tenantId === tenantId && x.username === String(body.username ?? ''));
      const newPass = String(body.newPassword ?? '');
      if (!u || newPass.length < 8) return sendJson(res, 400, { error: 'invalid_reset_request' });
      const tokHash = sha256(body.otp ?? '');
      const tok = memStore.resetTokens.find((t) => t.userId === u.id && !t.usedAtIso && t.expiresAtMs > Date.now() && t.tokenHash === tokHash);
      if (!tok) return sendJson(res, 400, { error: 'invalid_or_expired_otp' });

      tok.usedAtIso = new Date().toISOString();
      u.passwordHash = hashSecret(newPass);
      u.mustChangePassword = false;
      u.failedLoginAttempts = 0;
      u.lockedUntilMs = 0;
      for (const s of memStore.sessions) {
        if (s.userId === u.id && !s.revoked) { s.revoked = true; s.revokedReason = 'password_reset'; }
      }
      pushAudit({ tenantId, actorRole: u.roleId, targetUserId: u.id, category: 'auth', severity: 'warn', action: 'auth.password_reset_done', detail: `تغییر رمز عبور ${u.username} و قطع همه نشست‌های قبلی`, ipAddr });
      return sendJson(res, 200, { ok: true, message: 'رمز عبور تغییر کرد و تمامی نشست‌های قبلی بسته شدند' });
    }

    // Queryable & Actionable System Audit Logs
    if (url.pathname === '/api/audit-logs/verify' && req.method === 'GET') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const tenantLogs = memStore.auditLogs.filter((l) => l.tenantId === tenantId);
      // Verify global chain (since prevHash links consecutive pushAudit calls across memory store)
      const result = verifyAuditHashChain(memStore.auditLogs);
      return sendJson(res, 200, { tenantId, tenantCount: tenantLogs.length, ...result });
    }

    if (url.pathname === '/api/audit-logs' && req.method === 'GET') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const sev = url.searchParams.get('severity');
      const cat = url.searchParams.get('category');
      const status = url.searchParams.get('remediationStatus');
      let list = memStore.auditLogs.filter((l) => l.tenantId === tenantId);
      if (sev) list = list.filter((l) => l.severity === sev);
      if (cat) list = list.filter((l) => l.category === cat);
      if (status) list = list.filter((l) => l.remediationStatus === status);
      return sendJson(res, 200, { tenantId, count: list.length, items: list.slice(0, 200) });
    }

    const remMatch = url.pathname.match(/^\/api\/audit-logs\/([^/]+)\/remediate$/);
    if (remMatch && req.method === 'POST') {
      if (!ADMIN_ROLES.has(roleId)) return sendJson(res, 403, { error: 'Admin role required' });
      const log = memStore.auditLogs.find((l) => l.id === remMatch[1] && l.tenantId === tenantId);
      if (!log) return sendJson(res, 404, { error: 'Audit log not found' });
      const body = await readBody(req);
      const act = String(body.action ?? log.actionableKind ?? 'resolve');
      let outcome = 'resolved';
      if (act === 'kick_session' && log.actionableRef) {
        const s = memStore.sessions.find((x) => x.sessionId === log.actionableRef);
        if (s) { s.revoked = true; s.revokedReason = 'admin_revoke'; outcome = `نشست ${s.sessionId} قطع شد`; }
      } else if (act === 'lock_user' && log.targetUserId) {
        const u = memStore.users.find((x) => x.id === log.targetUserId);
        if (u) { u.active = false; outcome = `کاربر ${u.username} مسدود شد`; }
      } else if (act === 'unlock_user' && log.targetUserId) {
        const u = memStore.users.find((x) => x.id === log.targetUserId);
        if (u) { u.lockedUntilMs = 0; u.failedLoginAttempts = 0; u.active = true; outcome = `قفل حساب ${u.username} باز شد`; }
      } else if (act === 'reset_risk' && log.targetUserId) {
        const u = memStore.users.find((x) => x.id === log.targetUserId);
        if (u) { u.sharingRiskScore = 0; u.deviceSwapCountMonth = 0; outcome = `ریسک اشتراک ${u.username} صفر شد`; }
      }
      log.remediationStatus = 'resolved';
      log.remediatedBy = roleId;
      log.remediatedAtIso = new Date().toISOString();
      pushAudit({ tenantId, actorRole: roleId, targetUserId: log.targetUserId ?? null, category: 'admin', severity: 'info', action: `audit.remediated.${act}`, detail: `اقدام مستقیم از لاگ ${log.id}: ${outcome}`, ipAddr });
      return sendJson(res, 200, { ok: true, outcome, log });
    }

    // -----------------------------------------------------------------------
    // Phase BC: Urban Friction Cases & 137 / 110 / EMS Dispatch Tickets
    // -----------------------------------------------------------------------
    if (url.pathname === '/api/friction-cases' && req.method === 'GET') {
      const items = memStore.frictionCases.filter((c) => c.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: items.length, items });
    }

    if (url.pathname === '/api/friction-cases' && req.method === 'POST') {
      const ALLOWED_FRICTION_ROLES = new Set(['super_admin', 'deputy', 'org_admin', 'traffic_eng', 'control_center', 'police', 'studies_dir']);
      if (!ALLOWED_FRICTION_ROLES.has(roleId)) {
        return sendJson(res, 403, { error: 'Municipal role required to create urban friction cases' });
      }
      const body = await readBody(req);
      const ALLOWED_KINDS = new Set(['street_vendor_encroachment', 'shop_repair_sidewalk', 'clinic_parking_spillover', 'alley_gate_closure']);
      if (!ALLOWED_KINDS.has(String(body.kind))) {
        return sendJson(res, 400, { error: 'Invalid friction kind' });
      }
      const rec = {
        id: String(body.id ?? `uf_${crypto.randomBytes(5).toString('hex')}`),
        tenantId,
        kind: String(body.kind),
        edgeId: String(body.edgeId ?? ''),
        title: String(body.title ?? 'معارضه شهری').slice(0, 120),
        active: body.active !== false,
        severity: ['low', 'medium', 'high'].includes(String(body.severity)) ? String(body.severity) : 'high',
        peakStartHour: Math.max(0, Math.min(23, Number(body.peakStartHour ?? 8))),
        peakEndHour: Math.max(0, Math.min(23, Number(body.peakEndHour ?? 21))),
        encroachedWidthM: Math.max(0, Math.min(8, Number(body.encroachedWidthM ?? 2.5))),
        sidewalkClearM: Math.max(0, Math.min(6, Number(body.sidewalkClearM ?? 1.0))),
        parkingSupply: body.parkingSupply != null ? Math.max(0, Number(body.parkingSupply)) : undefined,
        parkingDemand: body.parkingDemand != null ? Math.max(0, Number(body.parkingDemand)) : undefined,
        gateLegality: body.gateLegality ? String(body.gateLegality) : undefined,
        hasEmergencyPass: Boolean(body.hasEmergencyPass),
        note: body.note ? String(body.note).slice(0, 300) : undefined,
        createdByRole: roleId,
        createdAtIso: new Date().toISOString(),
      };
      if (!rec.edgeId) return sendJson(res, 400, { error: 'edgeId is required' });
      memStore.frictionCases.unshift(rec);
      pushAudit({
        tenantId,
        actorRole: roleId,
        targetEntity: rec.id,
        category: 'map_edit',
        severity: rec.kind === 'alley_gate_closure' && rec.gateLegality === 'unauthorized_illegal' ? 'warn' : 'info',
        action: 'friction.case.created',
        detail: `ثبت معارضه «${rec.title}» روی معبر ${rec.edgeId}`,
        ipAddr,
      });
      return sendJson(res, 201, { ok: true, item: rec });
    }

    const fcMatch = url.pathname.match(/^\/api\/friction-cases\/([^/]+)$/);
    if (fcMatch && req.method === 'PATCH') {
      const idx = memStore.frictionCases.findIndex((c) => c.id === fcMatch[1] && c.tenantId === tenantId);
      if (idx === -1) return sendJson(res, 404, { error: 'Friction case not found' });
      const body = await readBody(req);
      const cur = memStore.frictionCases[idx];
      if (typeof body.active === 'boolean') cur.active = body.active;
      if (body.severity && ['low', 'medium', 'high'].includes(String(body.severity))) cur.severity = String(body.severity);
      if (typeof body.hasEmergencyPass === 'boolean') cur.hasEmergencyPass = body.hasEmergencyPass;
      if (body.note != null) cur.note = String(body.note).slice(0, 300);
      cur.updatedAtIso = new Date().toISOString();
      return sendJson(res, 200, { ok: true, item: cur });
    }
    if (fcMatch && req.method === 'DELETE') {
      const idx = memStore.frictionCases.findIndex((c) => c.id === fcMatch[1] && c.tenantId === tenantId);
      if (idx === -1) return sendJson(res, 404, { error: 'Friction case not found' });
      const [removed] = memStore.frictionCases.splice(idx, 1);
      return sendJson(res, 200, { ok: true, deletedId: removed.id });
    }

    if (url.pathname === '/api/friction-consensus/tickets' && req.method === 'GET') {
      const items = memStore.frictionTickets.filter((t) => t.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: items.length, items });
    }

    if (url.pathname === '/api/friction-consensus/dispatch' && req.method === 'POST') {
      const body = await readBody(req);
      const cat = String(body.category ?? '');
      const uniqueReporters = Math.max(0, Number(body.uniqueReporters ?? 0));
      const confidencePct = Math.max(0, Math.min(100, Number(body.confidencePct ?? 0)));
      const reportCount = Math.max(uniqueReporters, Number(body.reportCount ?? uniqueReporters));
      if (!['street_vendor', 'repair_sidewalk', 'clinic_double_park', 'alley_gate'].includes(cat)) {
        return sendJson(res, 400, { error: 'Invalid friction category' });
      }
      // Anti-spam gate: reject single-reporter low-confidence dispatch!
      if (uniqueReporters < 3 && confidencePct < 65) {
        return sendJson(res, 422, {
          error: 'Consensus threshold not reached (need >=3 unique reporters or >=65% confidence)',
          uniqueReporters,
          confidencePct,
        });
      }
      const idempotencyKey = body.idempotencyKey
        ? `${tenantId}:${String(body.idempotencyKey).slice(0, 80)}`
        : `${tenantId}:${cat}:${Math.round(Number(body.x ?? 0) / 50)}:${Math.round(Number(body.y ?? 0) / 50)}`;
      const dup = memStore.frictionTickets.find((t) => t.idempotencyKey === idempotencyKey);
      if (dup) {
        return sendJson(res, 200, { ok: true, deduplicated: true, ticket: dup });
      }
      const targetAgency =
        cat === 'clinic_double_park'
          ? '115_125'
          : cat === 'alley_gate'
          ? '110'
          : '137';
      const ticket = {
        id: `tkt_${crypto.randomBytes(5).toString('hex')}`,
        tenantId,
        category: cat,
        targetAgency,
        x: Number(body.x ?? 0),
        y: Number(body.y ?? 0),
        reportCount,
        uniqueReporters,
        confidencePct,
        status: 'dispatched',
        idempotencyKey,
        createdByRole: roleId,
        createdAtIso: new Date().toISOString(),
      };
      memStore.frictionTickets.unshift(ticket);
      pushAudit({
        tenantId,
        actorRole: roleId,
        targetEntity: ticket.id,
        category: 'admin',
        severity: targetAgency === '115_125' ? 'warn' : 'info',
        action: `friction.dispatch.${targetAgency}`,
        detail: `ارجاع تیکت تجمیعی (${cat}) با ${uniqueReporters} گزارش‌گر یکتا و اطمینان ${confidencePct}% به سامانه ${targetAgency}`,
        ipAddr,
      });
      return sendJson(res, 201, { ok: true, deduplicated: false, ticket });
    }

    // -----------------------------------------------------------------------
    // Phase BF: Smart Parking Lots & Atomic Online Reservations
    // -----------------------------------------------------------------------
    function ensureTenantParkingLots(tid) {
      let list = memStore.parkingLots.filter((l) => l.tenantId === tid);
      if (list.length === 0) {
        const nowIso = new Date().toISOString();
        const starters = [
          { id: `pk_${tid}_mollasadra`, tenantId: tid, name: 'پارکینگ طبقاتی هوشمند ملاصدرا', kind: 'multistory', x: 120, y: -60, totalSpaces: 140, baseHourlyRateToman: 25000, dynamicPricingEnabled: true, reservationEnabled: true, maxReservationSharePct: 35, evChargers: 8, disabledSpots: 6, createdAtIso: nowIso },
          { id: `pk_${tid}_clinic`, tenantId: tid, name: 'پارکینگ اقماری مراکز درمانی (شاتل)', kind: 'underground', x: 240, y: 80, totalSpaces: 95, baseHourlyRateToman: 18000, dynamicPricingEnabled: true, reservationEnabled: true, maxReservationSharePct: 40, evChargers: 4, disabledSpots: 8, linkedClinicTitle: 'مجموعه کلینیک و مطب', createdAtIso: nowIso },
          { id: `pk_${tid}_pr`, tenantId: tid, name: 'پارکینگ Park & Ride مترو (EV)', kind: 'park_and_ride', x: -150, y: 120, totalSpaces: 180, baseHourlyRateToman: 10000, dynamicPricingEnabled: false, reservationEnabled: true, maxReservationSharePct: 30, evChargers: 12, disabledSpots: 10, createdAtIso: nowIso },
        ];
        memStore.parkingLots.push(...starters);
        list = starters;
      }
      return list;
    }

    function computeParkingLotView(lot, hourOfDay = 18, nowMs = Date.now()) {
      const h = ((hourOfDay % 24) + 24) % 24;
      const dFactor = h >= 17 && h <= 21 ? 0.88 : h >= 10 && h <= 13 ? 0.78 : h >= 7 && h < 10 ? 0.56 : h >= 14 && h < 17 ? 0.68 : 0.25;
      const occupied = Math.round(lot.totalSpaces * dFactor);
      const reserved = memStore.parkingReservations.filter(
        (r) => r.tenantId === lot.tenantId && r.lotId === lot.id && (r.status === 'checked_in' || (r.status === 'held' && r.holdExpiresAtMs > nowMs)),
      ).length;
      const onlineCap = Math.max(0, Math.floor((lot.totalSpaces * (lot.maxReservationSharePct ?? 35)) / 100));
      const available = Math.max(0, lot.totalSpaces - occupied - reserved);
      const onlineReservableLeft = Math.max(0, Math.min(available, onlineCap - reserved));
      const occPct = Math.min(100, Math.round(((occupied + reserved) / lot.totalSpaces) * 100));
      const mult = lot.dynamicPricingEnabled ? (occPct >= 90 ? 1.45 : occPct >= 75 ? 1.2 : occPct <= 35 ? 0.8 : 1.0) : 1.0;
      const effectiveHourlyRateToman = Math.round((lot.baseHourlyRateToman * mult) / 1000) * 1000;
      return {
        ...lot,
        occupiedSpaces: occupied,
        reservedSpaces: reserved,
        availableSpaces: available,
        onlineReservationCap: onlineCap,
        onlineReservableLeft,
        occupancyPct: occPct,
        status: available <= 0 || occPct >= 95 ? 'full' : occPct >= 75 ? 'limited' : 'available',
        effectiveHourlyRateToman,
        surgeActive: mult > 1,
      };
    }

    if (url.pathname === '/api/parking' && req.method === 'GET') {
      const nowMs = Date.now();
      for (const r of memStore.parkingReservations) {
        if (r.tenantId === tenantId && r.status === 'held' && r.holdExpiresAtMs <= nowMs) {
          r.status = 'expired';
        }
      }
      const hour = Number(url.searchParams.get('hour') ?? 18);
      const lots = ensureTenantParkingLots(tenantId).map((l) => computeParkingLotView(l, hour, nowMs));
      const reservations = memStore.parkingReservations.filter(
        (r) => r.tenantId === tenantId && ((r.status === 'held' && r.holdExpiresAtMs > nowMs) || r.status === 'checked_in'),
      );
      return sendJson(res, 200, { tenantId, hour, count: lots.length, lots, activeReservations: reservations });
    }

    if (url.pathname === '/api/parking/lots' && req.method === 'POST') {
      if (!ADMIN_ROLES.has(roleId) && roleId !== 'traffic_eng') {
        return sendJson(res, 403, { error: 'Municipal role required to add parking lots' });
      }
      const body = await readBody(req);
      const lot = {
        id: String(body.id ?? `pk_${crypto.randomBytes(5).toString('hex')}`),
        tenantId,
        name: String(body.name ?? 'پارکینگ هوشمند').slice(0, 120),
        kind: ['multistory', 'underground', 'surface_lot', 'park_and_ride', 'on_street_metered'].includes(String(body.kind)) ? String(body.kind) : 'multistory',
        x: Number(body.x ?? 0),
        y: Number(body.y ?? 0),
        totalSpaces: Math.max(1, Number(body.totalSpaces ?? 60)),
        baseHourlyRateToman: Math.max(0, Number(body.baseHourlyRateToman ?? 20000)),
        dynamicPricingEnabled: body.dynamicPricingEnabled !== false,
        reservationEnabled: body.reservationEnabled !== false,
        maxReservationSharePct: Math.max(0, Math.min(100, Number(body.maxReservationSharePct ?? 35))),
        evChargers: Math.max(0, Number(body.evChargers ?? 0)),
        disabledSpots: Math.max(0, Number(body.disabledSpots ?? 0)),
        createdAtIso: new Date().toISOString(),
      };
      memStore.parkingLots.push(lot);
      return sendJson(res, 201, { ok: true, lot: computeParkingLotView(lot) });
    }

    if (url.pathname === '/api/parking/reservations' && req.method === 'POST') {
      const body = await readBody(req);
      const lotId = String(body.lotId ?? '');
      const plate = String(body.plate ?? '').trim();
      const durationMin = Math.max(30, Math.min(1440, Number(body.durationMin ?? 120)));
      const hour = Number(body.hour ?? 18);
      if (plate.length < 3) return sendJson(res, 400, { error: 'Invalid vehicle plate' });
      const lot = ensureTenantParkingLots(tenantId).find((l) => l.id === lotId);
      if (!lot) return sendJson(res, 404, { error: 'Parking lot not found' });

      const nowMs = Date.now();
      for (const r of memStore.parkingReservations) {
        if (r.tenantId === tenantId && r.status === 'held' && r.holdExpiresAtMs <= nowMs) {
          r.status = 'expired';
        }
      }
      const idempotencyKey = body.idempotencyKey ? `${tenantId}:${String(body.idempotencyKey).slice(0, 80)}` : null;
      if (idempotencyKey) {
        const prev = memStore.parkingReservations.find((r) => r.idempotencyKey === idempotencyKey);
        if (prev) return sendJson(res, 200, { ok: true, deduplicated: true, reservation: prev });
      }

      // Anti-hoarding: max 1 active hold per plate per tenant
      const dupPlate = memStore.parkingReservations.find(
        (r) => r.tenantId === tenantId && r.plate === plate && r.status === 'held' && r.holdExpiresAtMs > nowMs,
      );
      if (dupPlate) {
        return sendJson(res, 409, { error: 'Active reservation already exists for this plate', existingCode: dupPlate.code });
      }

      const view = computeParkingLotView(lot, hour, nowMs);
      if (!lot.reservationEnabled || view.onlineReservableLeft <= 0) {
        return sendJson(res, 409, {
          error: 'Online reservation quota exhausted (walk-in spots reserved)',
          onlineReservationCap: view.onlineReservationCap,
          availableSpaces: view.availableSpaces,
        });
      }

      const resRec = {
        code: `PK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        tenantId,
        lotId: lot.id,
        lotName: lot.name,
        plate,
        durationMin,
        quotedPriceToman: Math.round((view.effectiveHourlyRateToman * (durationMin / 60)) / 1000) * 1000,
        status: 'held',
        holdExpiresAtMs: nowMs + 15 * 60_000,
        idempotencyKey,
        createdAtMs: nowMs,
      };
      memStore.parkingReservations.unshift(resRec);
      pushAudit({
        tenantId,
        actorRole: roleId,
        targetEntity: resRec.code,
        category: 'finance',
        severity: 'info',
        action: 'parking.reservation.created',
        detail: `رزرو جای پارک ${resRec.code} در «${lot.name}» برای پلاک ${plate} (${durationMin} دقیقه)`,
        ipAddr,
      });
      return sendJson(res, 201, { ok: true, deduplicated: false, reservation: resRec, lot: computeParkingLotView(lot, hour, nowMs) });
    }

    const pkCancel = url.pathname.match(/^\/api\/parking\/reservations\/([^/]+)$/);
    if (pkCancel && req.method === 'DELETE') {
      const r = memStore.parkingReservations.find((x) => x.code === pkCancel[1] && x.tenantId === tenantId);
      if (!r) return sendJson(res, 404, { error: 'Reservation not found' });
      r.status = 'cancelled';
      return sendJson(res, 200, { ok: true, code: r.code, status: r.status });
    }

    const pkCheckIn = url.pathname.match(/^\/api\/parking\/reservations\/([^/]+)\/checkin$/);
    if (pkCheckIn && req.method === 'POST') {
      const nowMs = Date.now();
      const r = memStore.parkingReservations.find((x) => x.code === pkCheckIn[1] && x.tenantId === tenantId);
      if (!r) return sendJson(res, 404, { error: 'Reservation not found' });
      if (r.status === 'held' && r.holdExpiresAtMs <= nowMs) {
        r.status = 'expired';
        return sendJson(res, 410, { error: 'Reservation hold expired', code: r.code });
      }
      if (r.status !== 'held' && r.status !== 'checked_in') {
        return sendJson(res, 409, { error: `Cannot check in reservation in status '${r.status}'` });
      }
      r.status = 'checked_in';
      r.checkedInAtMs = nowMs;
      pushAudit({
        tenantId,
        actorRole: roleId,
        targetEntity: r.code,
        category: 'finance',
        severity: 'info',
        action: 'parking.reservation.checked_in',
        detail: `ثبت ورود خودرو به پارکینگ «${r.lotName}» با کد ${r.code} (پلاک ${r.plate})`,
        ipAddr,
      });
      return sendJson(res, 200, { ok: true, reservation: r });
    }

    if (url.pathname === '/api/parking/reservations/prune' && req.method === 'POST') {
      const nowMs = Date.now();
      let pruned = 0;
      for (const r of memStore.parkingReservations) {
        if (r.tenantId === tenantId && r.status === 'held' && r.holdExpiresAtMs <= nowMs) {
          r.status = 'expired';
          pruned++;
        }
      }
      return sendJson(res, 200, { ok: true, pruned });
    }

    // -----------------------------------------------------------------------
    // Phase BJ: Mobility Credit Wallet & Transfer / Reschedule / Cancel-to-Wallet
    // -----------------------------------------------------------------------
    function getOrInitWallet(ownerKey) {
      if (!memStore.wallets[ownerKey]) {
        memStore.wallets[ownerKey] = {
          accountKey: ownerKey,
          tenantId,
          balanceToman: 150000,
          operatorRetainedToman: 0,
          updatedAtIso: new Date().toISOString(),
        };
      }
      return memStore.wallets[ownerKey];
    }

    const walletKey = `${tenantId}:${String(url.searchParams.get('owner') ?? roleId)}`;
    if (url.pathname === '/api/wallet' && req.method === 'GET') {
      const acct = getOrInitWallet(walletKey);
      const ledger = memStore.walletLedger.filter((l) => l.accountKey === walletKey).slice(0, 30);
      return sendJson(res, 200, { wallet: acct, ledger });
    }

    if (url.pathname === '/api/wallet/topup' && req.method === 'POST') {
      const body = await readBody(req);
      const key = `${tenantId}:${String(body.owner ?? roleId)}`;
      const amount = Math.max(10000, Math.min(50000000, Math.round(Number(body.amountToman ?? 0))));
      const idem = body.idempotencyKey ? `${key}:${String(body.idempotencyKey).slice(0, 80)}` : null;
      if (idem) {
        const dup = memStore.walletLedger.find((l) => l.idempotencyKey === idem);
        if (dup) return sendJson(res, 200, { ok: true, deduplicated: true, wallet: getOrInitWallet(key), entry: dup });
      }
      const acct = getOrInitWallet(key);
      acct.balanceToman += amount;
      acct.updatedAtIso = new Date().toISOString();
      const entry = {
        id: `wl_${crypto.randomBytes(5).toString('hex')}`,
        tenantId,
        accountKey: key,
        kind: 'topup',
        amountToman: amount,
        idempotencyKey: idem,
        note: 'شارژ کیف پول اعتباری پارکینگ و تردد',
        createdAtIso: acct.updatedAtIso,
      };
      memStore.walletLedger.unshift(entry);
      return sendJson(res, 201, { ok: true, deduplicated: false, wallet: acct, entry });
    }

    const pkTransfer = url.pathname.match(/^\/api\/parking\/reservations\/([^/]+)\/transfer$/);
    if (pkTransfer && req.method === 'POST') {
      const body = await readBody(req);
      const newPlate = String(body.newPlate ?? '').trim();
      const nowMs = Date.now();
      if (newPlate.length < 3) return sendJson(res, 400, { error: 'Invalid newPlate' });
      const r = memStore.parkingReservations.find((x) => x.code === pkTransfer[1] && x.tenantId === tenantId);
      if (!r || r.status !== 'held' || r.holdExpiresAtMs <= nowMs) {
        return sendJson(res, 404, { error: 'Active transferable reservation not found' });
      }
      const conflict = memStore.parkingReservations.find(
        (x) => x.tenantId === tenantId && x.code !== r.code && x.plate === newPlate && x.status === 'held' && x.holdExpiresAtMs > nowMs,
      );
      if (conflict) return sendJson(res, 409, { error: 'Target plate already holds an active reservation' });
      const oldPlate = r.plate;
      r.plate = newPlate;
      return sendJson(res, 200, { ok: true, code: r.code, oldPlate, newPlate, reservation: r });
    }

    const pkReschedule = url.pathname.match(/^\/api\/parking\/reservations\/([^/]+)\/reschedule$/);
    if (pkReschedule && req.method === 'POST') {
      const body = await readBody(req);
      const extraMin = Math.max(5, Math.min(30, Number(body.extraMin ?? 15)));
      const nowMs = Date.now();
      const r = memStore.parkingReservations.find((x) => x.code === pkReschedule[1] && x.tenantId === tenantId);
      if (!r || r.status !== 'held' || r.holdExpiresAtMs <= nowMs) {
        return sendJson(res, 404, { error: 'Active reservation not found' });
      }
      const maxAllowedMs = r.createdAtMs + 45 * 60_000;
      const nextMs = Math.min(maxAllowedMs, r.holdExpiresAtMs + extraMin * 60_000);
      if (nextMs <= r.holdExpiresAtMs) return sendJson(res, 409, { error: 'Max free hold extension (45m) reached' });
      r.holdExpiresAtMs = nextMs;
      return sendJson(res, 200, { ok: true, code: r.code, holdExpiresAtMs: nextMs, reservation: r });
    }

    const pkCancelWallet = url.pathname.match(/^\/api\/parking\/reservations\/([^/]+)\/cancel-to-wallet$/);
    if (pkCancelWallet && req.method === 'POST') {
      const body = await readBody(req);
      const key = `${tenantId}:${String(body.owner ?? roleId)}`;
      const nowMs = Date.now();
      const r = memStore.parkingReservations.find((x) => x.code === pkCancelWallet[1] && x.tenantId === tenantId);
      if (!r || r.status !== 'held') return sendJson(res, 404, { error: 'Active held reservation not found' });
      r.status = 'cancelled';
      const deposit = Math.max(10000, Math.round(((r.quotedPriceToman * 0.35)) / 1000) * 1000);
      const elapsedMin = (nowMs - r.createdAtMs) / 60_000;
      const isGrace = elapsedMin <= 5;
      const walletCredit = isGrace ? deposit : Math.round((deposit * 0.8) / 1000) * 1000;
      const operatorFee = Math.max(0, deposit - walletCredit);
      const acct = getOrInitWallet(key);
      acct.balanceToman += walletCredit;
      acct.operatorRetainedToman += operatorFee;
      acct.updatedAtIso = new Date().toISOString();
      memStore.walletLedger.unshift({
        id: `wl_${crypto.randomBytes(5).toString('hex')}`,
        tenantId,
        accountKey: key,
        kind: 'wallet_refund',
        amountToman: walletCredit,
        refCode: r.code,
        note: isGrace ? `لغو رایگان زیر ۵ دقیقه (${r.code})` : `بازگشت ۸۰٪ به کیف پول بدون عودت بانکی (${r.code})`,
        createdAtIso: acct.updatedAtIso,
      });
      return sendJson(res, 200, { ok: true, code: r.code, isGrace, walletCreditToman: walletCredit, operatorFeeToman: operatorFee, wallet: acct });
    }

    // Phase BU: Tow-Away & Municipal Impound Lot APIs
    if (url.pathname === '/api/tow-away' && req.method === 'GET') {
      const qPlate = String(url.searchParams.get('plate') ?? '').replace(/[\s\-_]/g, '').toLowerCase();
      let list = memStore.towRecords.filter((x) => x.tenantId === tenantId);
      if (qPlate) list = list.filter((x) => String(x.plate ?? '').replace(/[\s\-_]/g, '').toLowerCase().includes(qPlate));
      return sendJson(res, 200, { tenantId, count: list.length, items: list.slice(0, 60) });
    }

    if (url.pathname === '/api/tow-away' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.plate || !body?.photoEvidenceAttached) {
        return sendJson(res, 400, { error: 'plate and photoEvidenceAttached are required' }, {}, req);
      }
      const rec = {
        ...body,
        id: String(body.id ?? `tow_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        createdAtIso: body.createdAtIso ?? new Date().toISOString(),
      };
      memStore.towRecords.unshift(rec);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'tow_away_registered',
        actorRole: roleId,
        ipAddr,
        detail: `ثبت انتقال/توقیف خودرو ${rec.plate} (${rec.releaseCode ?? rec.id})`,
      });
      return sendJson(res, 201, { ok: true, item: rec }, {}, req);
    }

    const towRelMatch = url.pathname.match(/^\/api\/tow-away\/([^/]+)\/release$/);
    if (towRelMatch && req.method === 'POST') {
      const rec = memStore.towRecords.find((x) => x.id === towRelMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'Tow record not found' }, {}, req);
      rec.status = 'released_paid';
      rec.releasedAtIso = new Date().toISOString();
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'finance',
        action: 'tow_away_released',
        actorRole: roleId,
        ipAddr,
        detail: `ترخیص خودرو ${rec.plate} با کد ${rec.releaseCode ?? rec.id}`,
      });
      return sendJson(res, 200, { ok: true, item: rec }, {}, req);
    }

    // Phase BW: Urban Structures CRUD API (Overpasses, Billboards, LED Walls, Live VMS)
    const ALLOWED_STRUCT_KINDS = new Set(['ped_overpass', 'billboard', 'urban_led_wall', 'vms_sign']);
    if (url.pathname === '/api/urban-structures' && req.method === 'GET') {
      const qKind = url.searchParams.get('kind');
      const qEdge = url.searchParams.get('edgeId');
      let list = memStore.urbanStructures.filter((x) => x.tenantId === tenantId);
      if (qKind) list = list.filter((x) => x.kind === qKind);
      if (qEdge) list = list.filter((x) => x.edgeId === qEdge);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/urban-structures' && req.method === 'POST') {
      const body = await readBody(req);
      if (!ALLOWED_STRUCT_KINDS.has(String(body?.kind ?? '')) || !body?.edgeId || !body?.title) {
        return sendJson(res, 400, { error: 'valid kind, edgeId and title are required' }, {}, req);
      }
      const item = {
        ...body,
        id: String(body.id ?? `st_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        createdAtIso: body.createdAtIso ?? new Date().toISOString(),
      };
      memStore.urbanStructures.unshift(item);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'urban_structure_created',
        actorRole: roleId,
        ipAddr,
        detail: `ثبت سازه شهری ${item.kind}: ${item.title} روی ${item.edgeId}`,
      });
      return sendJson(res, 201, { ok: true, item }, {}, req);
    }

    const stItemMatch = url.pathname.match(/^\/api\/urban-structures\/([^/]+)$/);
    if (stItemMatch && req.method === 'PATCH') {
      const item = memStore.urbanStructures.find((x) => x.id === stItemMatch[1] && x.tenantId === tenantId);
      if (!item) return sendJson(res, 404, { error: 'Urban structure not found' }, {}, req);
      const body = await readBody(req);
      for (const k of ['title', 'clearanceM', 'escalatorOperational', 'elevatorOperational', 'nightBrightnessPct', 'distanceToSignalM']) {
        if (k in (body ?? {})) item[k] = body[k];
      }
      item.updatedAtIso = new Date().toISOString();
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'urban_structure_updated',
        actorRole: roleId,
        ipAddr,
        detail: `به‌روزرسانی سازه شهری ${item.id}`,
      });
      return sendJson(res, 200, { ok: true, item }, {}, req);
    }

    if (stItemMatch && req.method === 'DELETE') {
      const idx = memStore.urbanStructures.findIndex((x) => x.id === stItemMatch[1] && x.tenantId === tenantId);
      if (idx === -1) return sendJson(res, 404, { error: 'Urban structure not found' }, {}, req);
      const [removed] = memStore.urbanStructures.splice(idx, 1);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'urban_structure_deleted',
        actorRole: roleId,
        ipAddr,
        detail: `حذف سازه شهری ${removed.id} (${removed.title})`,
      });
      return sendJson(res, 200, { ok: true, removedId: removed.id }, {}, req);
    }

    // Phase BZ: Dynamic Teams, Resource Sharing ACL & Confidentiality Guard APIs
    const VALID_CLASSIFICATIONS = new Set(['public', 'internal_shared', 'restricted_org', 'secret_pii']);
    if (url.pathname === '/api/teams' && req.method === 'GET') {
      const list = memStore.teams.filter((x) => x.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/teams' && req.method === 'POST') {
      const body = await readBody(req);
      const maxCls = String(body?.maxClassification ?? 'internal_shared');
      if (!body?.name || !VALID_CLASSIFICATIONS.has(maxCls)) {
        return sendJson(res, 400, { error: 'name and valid maxClassification are required' }, {}, req);
      }
      if (maxCls === 'secret_pii' && !ANPR_ALLOWED_ROLES.has(roleId) && roleId !== 'super_admin') {
        pushAudit({
          tenantId,
          severity: 'security',
          category: 'security',
          action: 'team_secret_pii_denied',
          actorRole: roleId,
          ipAddr,
          detail: `تلاش غیرمجاز نقش ${roleId} برای ایجاد تیم با سقف دسترسی secret_pii`,
        });
        return sendJson(res, 403, { error: 'Only police/control_center/super_admin may grant secret_pii ceiling' }, {}, req);
      }
      const team = {
        id: String(body.id ?? `team_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        name: String(body.name),
        unitKind: String(body.unitKind ?? 'committee'),
        districtScope: Array.isArray(body.districtScope) ? body.districtScope : [],
        maxClassification: maxCls,
        anonymizationMode: String(body.anonymizationMode ?? (maxCls === 'secret_pii' ? 'raw_pii' : 'masked_pii')),
        minKAnonymity: Math.max(1, Number(body.minKAnonymity ?? 5)),
        moduleScope: Array.isArray(body.moduleScope) ? body.moduleScope : [],
        memberCount: Math.max(1, Number(body.memberCount ?? 1)),
        createdAtIso: new Date().toISOString(),
      };
      memStore.teams.unshift(team);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'team_created',
        actorRole: roleId,
        ipAddr,
        detail: `تعریف تیم جدید «${team.name}» با سقف محرمانگی ${team.maxClassification}`,
      });
      return sendJson(res, 201, { ok: true, item: team }, {}, req);
    }

    if (url.pathname === '/api/resources/share' && req.method === 'GET') {
      const targetTeamId = url.searchParams.get('targetTeamId');
      let list = memStore.resourceShares.filter((x) => x.tenantId === tenantId);
      if (targetTeamId) list = list.filter((x) => x.targetTeamId === targetTeamId);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/resources/share' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.resourceId || !body?.ownerTeamId || !body?.targetTeamId) {
        return sendJson(res, 400, { error: 'resourceId, ownerTeamId and targetTeamId are required' }, {}, req);
      }
      const cls = String(body.classification ?? 'restricted_org');
      if (!VALID_CLASSIFICATIONS.has(cls)) {
        return sendJson(res, 400, { error: 'Invalid classification' }, {}, req);
      }
      const grant = {
        id: String(body.id ?? `sh_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        resourceId: String(body.resourceId),
        resourceType: String(body.resourceType ?? 'scenario'),
        resourceTitle: String(body.resourceTitle ?? body.resourceId),
        ownerTeamId: String(body.ownerTeamId),
        targetTeamId: String(body.targetTeamId),
        classification: cls,
        permission: String(body.permission ?? 'view'),
        redactPii: body.redactPii !== false,
        expiresAtJalali: body.expiresAtJalali ?? undefined,
        createdAtIso: new Date().toISOString(),
      };
      memStore.resourceShares.unshift(grant);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'resource_shared',
        actorRole: roleId,
        ipAddr,
        detail: `اشتراک‌گذاری ${grant.resourceId} از ${grant.ownerTeamId} با ${grant.targetTeamId} (${grant.permission})`,
      });
      return sendJson(res, 201, { ok: true, item: grant }, {}, req);
    }

    const shareDelMatch = url.pathname.match(/^\/api\/resources\/share\/([^/]+)$/);
    if (shareDelMatch && req.method === 'DELETE') {
      const idx = memStore.resourceShares.findIndex((x) => x.id === shareDelMatch[1] && x.tenantId === tenantId);
      if (idx === -1) return sendJson(res, 404, { error: 'Share grant not found' }, {}, req);
      const [removed] = memStore.resourceShares.splice(idx, 1);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'resource_share_revoked',
        actorRole: roleId,
        ipAddr,
        detail: `لغو اشتراک ${removed.resourceId} برای ${removed.targetTeamId}`,
      });
      return sendJson(res, 200, { ok: true, removedId: removed.id }, {}, req);
    }

    if (url.pathname === '/api/live-events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(': connected\n\n');
      sseClients.add(res);
      req.on('close', () => { sseClients.delete(res); });
      return;
    }

    // Phase CA: Unplanned Emergency Overrides, Temporary Detours & Atomic Rollback APIs
    if (url.pathname === '/api/emergency-overrides' && req.method === 'GET') {
      const canSeeSecret = ANPR_ALLOWED_ROLES.has(roleId) || roleId === 'deputy' || roleId === 'super_admin';
      const list = memStore.emergencyOverrides
        .filter((x) => x.tenantId === tenantId)
        .map((x) => (x.confidential && !canSeeSecret ? { ...x, title: 'محدودیت موقت ترافیکی' } : x));
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/emergency-overrides' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.kind || !Array.isArray(body?.closedEdgeIds) || body.closedEdgeIds.length === 0) {
        return sendJson(res, 400, { error: 'kind and non-empty closedEdgeIds are required' }, {}, req);
      }
      const rec = {
        ...body,
        id: String(body.id ?? `emg_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        status: 'active',
        startedAtIso: body.startedAtIso ?? new Date().toISOString(),
        expiresAtIso: body.expiresAtIso ?? new Date(Date.now() + 4 * 3_600_000).toISOString(),
      };
      memStore.emergencyOverrides.unshift(rec);
      pushAudit({
        tenantId,
        severity: rec.priority === 'P0' ? 'security' : 'info',
        category: 'admin',
        action: 'emergency_override_applied',
        actorRole: roleId,
        ipAddr,
        detail: `اعمال انسداد اضطراری ${rec.id} (${rec.kind}) روی ${rec.closedEdgeIds.length} معبر`,
      });
      broadcastLiveEvent({
        kind: 'emergency_applied',
        edgeIds: rec.closedEdgeIds,
        priority: rec.priority ?? 'P1',
        confidential: Boolean(rec.confidential || rec.kind === 'security_assembly'),
        message: `انسداد فوری روی ${rec.closedEdgeIds.length} معبر: ${rec.title ?? rec.kind}`,
      });
      return sendJson(res, 201, { ok: true, item: rec }, {}, req);
    }

    const emgExtMatch = url.pathname.match(/^\/api\/emergency-overrides\/([^/]+)\/extend$/);
    if (emgExtMatch && req.method === 'POST') {
      const rec = memStore.emergencyOverrides.find((x) => x.id === emgExtMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'Emergency override not found' }, {}, req);
      const body = await readBody(req);
      const addH = Math.max(0.5, Number(body?.addHours ?? 2));
      const base = Math.max(Date.now(), new Date(rec.expiresAtIso).getTime());
      rec.expiresAtIso = new Date(base + addH * 3_600_000).toISOString();
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'emergency_override_extended',
        actorRole: roleId,
        ipAddr,
        detail: `تمدید انسداد اضطراری ${rec.id} به مدت ${addH} ساعت`,
      });
      return sendJson(res, 200, { ok: true, item: rec }, {}, req);
    }

    const emgRevMatch = url.pathname.match(/^\/api\/emergency-overrides\/([^/]+)\/revert$/);
    if (emgRevMatch && req.method === 'POST') {
      const rec = memStore.emergencyOverrides.find((x) => x.id === emgRevMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'Emergency override not found' }, {}, req);
      rec.status = 'reverted';
      rec.revertedAtIso = new Date().toISOString();
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'emergency_override_reverted',
        actorRole: roleId,
        ipAddr,
        detail: `بازگشت اتمیک انسداد اضطراری ${rec.id} و بازگشایی معابر`,
      });
      broadcastLiveEvent({
        kind: 'emergency_reverted',
        edgeIds: rec.closedEdgeIds ?? [],
        priority: 'P1',
        confidential: false,
        message: 'محدودیت موقت پایان یافت و مسیر بازگشایی شد.',
      });
      return sendJson(res, 200, { ok: true, item: rec }, {}, req);
    }

    // Phase CE: Owner-Isolated Inter-Agency Permit Referrals, Anti-Fraud Receipt Check & Anti-Collusion Evidence APIs
    if (url.pathname === '/api/permit-cases' && req.method === 'GET') {
      const agencyId = String(url.searchParams.get('agencyId') ?? req.headers['x-agency-id'] ?? '');
      const list = memStore.permitCases
        .filter((x) => x.tenantId === tenantId)
        .map((x) => {
          const isOwner = Boolean(agencyId) && agencyId === x.ownerAgencyId;
          const ownLedger = agencyId ? (x.agencyLedgers?.[agencyId] ?? []) : [];
          return {
            id: x.id,
            trackingCode: x.trackingCode,
            caseKind: x.caseKind,
            ownerAgencyId: x.ownerAgencyId,
            edgeId: x.edgeId,
            district: x.district,
            status: x.status,
            ownerPrivate: isOwner ? x.ownerPrivate : null,
            ownLedger,
          };
        });
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/permit-cases' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.ownerAgencyId || !body?.edgeId) {
        return sendJson(res, 400, { error: 'ownerAgencyId and edgeId are required' }, {}, req);
      }
      const id = String(body.id ?? `pc_${crypto.randomBytes(4).toString('hex')}`);
      const rec = {
        id,
        tenantId,
        trackingCode: String(body.trackingCode ?? `SHZ-${id.slice(-5).toUpperCase()}`),
        caseKind: body.caseKind === 'agency_capital_project' ? 'agency_capital_project' : 'citizen_connection_permit',
        ownerAgencyId: String(body.ownerAgencyId),
        edgeId: String(body.edgeId),
        district: Number(body.district ?? 1),
        status: 'open',
        ownerPrivate: body.ownerPrivate ?? { ownerAgencyId: String(body.ownerAgencyId), budgetLines: [], tenders: [] },
        agencyLedgers: body.agencyLedgers ?? {},
        createdAtIso: new Date().toISOString(),
      };
      memStore.permitCases.unshift(rec);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'permit_case_created',
        actorRole: roleId,
        ipAddr,
        detail: `تشکیل پرونده بین‌دستگاهی ${rec.trackingCode} با مالکیت ${rec.ownerAgencyId}`,
      });
      return sendJson(res, 201, { ok: true, item: { id: rec.id, trackingCode: rec.trackingCode, ownerAgencyId: rec.ownerAgencyId } }, {}, req);
    }

    const pcVerifyFeeMatch = url.pathname.match(/^\/api\/permit-cases\/([^/]+)\/verify-fee$/);
    if (pcVerifyFeeMatch && req.method === 'POST') {
      const pc = memStore.permitCases.find((x) => x.id === pcVerifyFeeMatch[1] && x.tenantId === tenantId);
      if (!pc) return sendJson(res, 404, { error: 'Permit case not found' }, {}, req);
      const body = await readBody(req);
      const agencyId = String(body?.agencyId ?? '');
      const entryId = String(body?.entryId ?? '');
      const ledger = pc.agencyLedgers?.[agencyId] ?? [];
      const entry = ledger.find((e) => e.id === entryId);
      if (!entry) return sendJson(res, 404, { error: 'Ledger entry not found for agency' }, {}, req);
      if (String(body?.verifiedByActorId ?? '') === String(entry.createdByActorId ?? '')) {
        return sendJson(res, 403, { error: 'Four-Eyes violation: issuer cannot self-verify receipt' }, {}, req);
      }
      const treasuryRef = String(body?.treasuryRef ?? '');
      const receiptSha256 = String(body?.receiptSha256 ?? '');
      if (!treasuryRef || !/^[a-f0-9]{64}$/i.test(receiptSha256)) {
        return sendJson(res, 400, { error: 'Valid treasuryRef and 64-hex receiptSha256 are required' }, {}, req);
      }
      if (memStore.usedTreasuryRefs.has(treasuryRef) || memStore.usedReceiptHashes.has(receiptSha256)) {
        return sendJson(res, 409, { error: 'Duplicate treasuryRef or receiptSha256 detected' }, {}, req);
      }
      if (body?.bankWebhookStatus !== 'matched' || Number(body?.paidAmountToman) !== Number(entry.amountToman)) {
        return sendJson(res, 400, { error: 'Webhook must match exact invoiced amount' }, {}, req);
      }
      memStore.usedTreasuryRefs.add(treasuryRef);
      memStore.usedReceiptHashes.add(receiptSha256);
      entry.status = entry.payerMode === 'refundable_deposit' ? 'deposit_held' : 'treasury_verified';
      entry.treasuryRef = treasuryRef;
      pushAudit({
        tenantId,
        severity: 'security',
        category: 'admin',
        action: 'agency_fee_treasury_verified',
        actorRole: roleId,
        ipAddr,
        detail: `تطابق خزانه ${treasuryRef} برای ${agencyId}/${entryId}`,
      });
      return sendJson(res, 200, { ok: true, status: entry.status }, {}, req);
    }

    const pcEvidenceMatch = url.pathname.match(/^\/api\/permit-cases\/([^/]+)\/verify-restoration$/);
    if (pcEvidenceMatch && req.method === 'POST') {
      const pc = memStore.permitCases.find((x) => x.id === pcEvidenceMatch[1] && x.tenantId === tenantId);
      if (!pc) return sendJson(res, 404, { error: 'Permit case not found' }, {}, req);
      const body = await readBody(req);
      const evidence = Array.isArray(body?.evidence) ? body.evidence : [];
      const inspectorId = String(body?.inspectorId ?? '');
      const supervisorId = String(body?.supervisorId ?? '');
      if (!inspectorId || !supervisorId || inspectorId === supervisorId) {
        return sendJson(res, 403, { error: 'Distinct inspectorId and supervisorId are required (Four-Eyes)' }, {}, req);
      }
      if (evidence.length < 3) {
        return sendJson(res, 400, { error: 'At least 3 restoration phase photos are required' }, {}, req);
      }
      for (const ev of evidence) {
        const h = String(ev?.sha256 ?? '');
        if (!/^[a-f0-9]{64}$/i.test(h)) return sendJson(res, 400, { error: 'Invalid photo sha256' }, {}, req);
        if (memStore.usedPhotoHashes.has(h)) return sendJson(res, 409, { error: 'Duplicate photo hash across cases detected' }, {}, req);
        if (Number(ev?.gpsDistanceM ?? 999) > 35) return sendJson(res, 400, { error: 'Photo GPS outside 35m geofence' }, {}, req);
      }
      for (const ev of evidence) memStore.usedPhotoHashes.add(String(ev.sha256));
      pc.status = 'closed';
      pushAudit({
        tenantId,
        severity: 'security',
        category: 'admin',
        action: 'restoration_anti_collusion_verified',
        actorRole: roleId,
        ipAddr,
        detail: `تأیید دوگانه ضدتبانی مرمت پرونده ${pc.trackingCode} (${inspectorId} + ${supervisorId})`,
      });
      return sendJson(res, 200, { ok: true, status: pc.status }, {}, req);
    }

    // Phase CH: Property Dossiers (Renovation Code + Cadastral Plate), Encroachment Ladder, Article 100 & Regional Revenue Collection
    if (url.pathname === '/api/properties' && req.method === 'GET') {
      const code = String(url.searchParams.get('renovationCode') ?? '').trim();
      const list = memStore.propertyDossiers
        .filter((x) => x.tenantId === tenantId && (!code || x.renovationCode === code));
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/properties' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.renovationCode || !body?.cadastralPlate) {
        return sendJson(res, 400, { error: 'renovationCode and cadastralPlate are required' }, {}, req);
      }
      const dup = memStore.propertyDossiers.some(
        (x) => x.tenantId === tenantId && (x.renovationCode === body.renovationCode || x.cadastralPlate === body.cadastralPlate),
      );
      if (dup) return sendJson(res, 409, { error: 'Duplicate renovationCode or cadastralPlate' }, {}, req);
      const rec = {
        id: String(body.id ?? `prop_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        renovationCode: String(body.renovationCode),
        cadastralPlate: String(body.cadastralPlate),
        regionalZoneCode: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].includes(body.regionalZoneCode) ? body.regionalZoneCode : 'Z3',
        usageKind: String(body.usageKind ?? 'residential'),
        district: Number(body.district ?? 1),
        violations: [],
        receivables: [],
        createdAtIso: new Date().toISOString(),
      };
      memStore.propertyDossiers.unshift(rec);
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'property_dossier_created',
        actorRole: roleId,
        ipAddr,
        detail: `تشکیل پرونده ملکی ${rec.renovationCode} / ${rec.cadastralPlate} (${rec.regionalZoneCode})`,
      });
      return sendJson(res, 201, { ok: true, item: rec }, {}, req);
    }

    const propViolMatch = url.pathname.match(/^\/api\/properties\/([^/]+)\/violations$/);
    if (propViolMatch && req.method === 'POST') {
      const prop = memStore.propertyDossiers.find((x) => x.id === propViolMatch[1] && x.tenantId === tenantId);
      if (!prop) return sendJson(res, 404, { error: 'Property dossier not found' }, {}, req);
      const body = await readBody(req);
      const hashes = Array.isArray(body?.evidenceHashes) ? body.evidenceHashes : [];
      if (hashes.length < 2 || hashes.some((h) => !/^[a-f0-9]{64}$/i.test(String(h)))) {
        return sendJson(res, 400, { error: 'At least 2 valid 64-hex SHA-256 photo hashes required' }, {}, req);
      }
      if (Number(body?.gpsDistanceM ?? 999) > 25) {
        return sendJson(res, 400, { error: 'GPS must be within 25m of property parcel' }, {}, req);
      }
      const priorEnc = prop.violations.filter((v) => v.category === body.category).length;
      const stage = priorEnc === 0 ? 'warning_1' : priorEnc === 1 ? 'warning_2' : priorEnc === 2 ? 'seizure_report' : 'license_hold';
      const vRec = {
        id: `viol_${crypto.randomBytes(3).toString('hex')}`,
        category: String(body.category ?? 'sidewalk_encroachment'),
        stage,
        evidenceHashes: hashes,
        gpsDistanceM: Number(body.gpsDistanceM),
        createdAtIso: new Date().toISOString(),
      };
      prop.violations.push(vRec);
      pushAudit({
        tenantId,
        severity: stage === 'seizure_report' || stage === 'license_hold' ? 'security' : 'info',
        category: 'admin',
        action: 'property_violation_recorded',
        actorRole: roleId,
        ipAddr,
        detail: `ثبت تخلف ${vRec.category} (${stage}) روی ${prop.renovationCode}`,
      });
      return sendJson(res, 201, { ok: true, violation: vRec, repeatCount: priorEnc + 1 }, {}, req);
    }

    // Phase CI: Fire Dispatch, Live Signal Preemption (EVP) Telemetry & SSE Push
    if (url.pathname === '/api/fire-incidents' && req.method === 'GET') {
      const list = memStore.fireIncidents.filter((x) => x.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/fire-incidents' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.edgeId || !body?.kind) {
        return sendJson(res, 400, { error: 'edgeId and kind are required' }, {}, req);
      }
      const reporterCount = Math.max(1, Number(body.reporterCount ?? 1));
      const status = body.dispatcherConfirmed || body.hasPhotoEvidence || reporterCount >= 2 ? 'confirmed_p0' : 'preliminary';
      const rec = {
        id: String(body.id ?? `fire_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        kind: String(body.kind),
        edgeId: String(body.edgeId),
        renovationCode: body.renovationCode ? String(body.renovationCode) : null,
        status,
        reporterCount,
        etaSec: body.etaSec ? Number(body.etaSec) : null,
        xrayAccessActive: status === 'confirmed_p0',
        createdAtIso: new Date().toISOString(),
      };
      memStore.fireIncidents.unshift(rec);
      pushAudit({
        tenantId,
        severity: status === 'confirmed_p0' ? 'security' : 'info',
        category: 'admin',
        action: 'fire_incident_created',
        actorRole: roleId,
        ipAddr,
        detail: `ثبت حادثه حریق ${rec.id} (${status}) روی معبر ${rec.edgeId}`,
      });
      if (status === 'confirmed_p0') {
        broadcastLiveEvent({
          kind: 'emergency_applied',
          edgeIds: [rec.edgeId],
          priority: 'P0',
          confidential: false,
          message: 'خودروی آتش‌نشانی در مسیر است — لطفاً راه را به سمت راست باز کنید.',
        });
      }
      return sendJson(res, 201, { ok: true, item: rec }, {}, req);
    }

    const fireCloseMatch = url.pathname.match(/^\/api\/fire-incidents\/([^/]+)\/close$/);
    if (fireCloseMatch && req.method === 'POST') {
      const rec = memStore.fireIncidents.find((x) => x.id === fireCloseMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'Fire incident not found' }, {}, req);
      rec.status = 'closed';
      rec.xrayAccessActive = false;
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'fire_incident_closed',
        actorRole: roleId,
        ipAddr,
        detail: `پایان عملیات حریق ${rec.id} و ابطال دسترسی موقت X-Ray`,
      });
      return sendJson(res, 200, { ok: true, item: rec }, {}, req);
    }

    // Phase CJ: EMS / Ambulance (115) Dispatch with Strict PII/PHI Isolation
    if (url.pathname === '/api/ems-incidents' && req.method === 'GET') {
      const scope = String(url.searchParams.get('scope') ?? 'traffic');
      const clinicalHeader = String(req.headers['x-clinical-role'] ?? '');
      const allowPhi =
        scope === 'clinical' &&
        ['ems_dispatcher', 'ems_crew', 'hospital_er', 'medical_director'].includes(clinicalHeader);
      const items = memStore.emsIncidents
        .filter((x) => x.tenantId === tenantId)
        .map((x) => {
          const safe = {
            id: x.id,
            trackingCode: x.trackingCode,
            triageLevel: x.triageLevel,
            status: x.status,
            edgeId: x.edgeId,
            assignedUnitId: x.assignedUnitId,
            destinationHospitalId: x.destinationHospitalId,
            evpAllowed: (x.triageLevel === 'P0' || x.triageLevel === 'P1') && x.status !== 'closed',
            indoorAccessActive: x.indoorAccessActive,
            createdAtIso: x.createdAtIso,
          };
          if (allowPhi && x.status !== 'closed' && x.clinicalRecord) {
            return { ...safe, clinicalRecord: x.clinicalRecord };
          }
          return safe;
        });
      return sendJson(res, 200, { tenantId, scope: allowPhi ? 'clinical' : 'traffic', count: items.length, items });
    }

    if (url.pathname === '/api/ems-incidents' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.edgeId || !body?.triageLevel || !['P0', 'P1', 'P2'].includes(body.triageLevel)) {
        return sendJson(res, 400, { error: 'edgeId and valid triageLevel (P0|P1|P2) are required' }, {}, req);
      }
      const triageLevel = String(body.triageLevel);
      const evpAllowed = triageLevel === 'P0' || triageLevel === 'P1';
      const rec = {
        id: String(body.id ?? `ems_${crypto.randomBytes(4).toString('hex')}`),
        trackingCode: String(body.trackingCode ?? `115-${crypto.randomBytes(2).toString('hex').toUpperCase()}`),
        tenantId,
        triageLevel,
        clinicalKind: String(body.clinicalKind ?? 'general_urgent'),
        status: 'en_route_scene',
        edgeId: String(body.edgeId),
        assignedUnitId: body.assignedUnitId ? String(body.assignedUnitId) : null,
        destinationHospitalId: body.destinationHospitalId ? String(body.destinationHospitalId) : null,
        indoorAccessActive: true,
        // Isolated PHI block — NEVER returned in traffic scope or SSE broadcasts!
        clinicalRecord: body.clinicalRecord && typeof body.clinicalRecord === 'object' ? body.clinicalRecord : null,
        createdAtIso: new Date().toISOString(),
      };
      memStore.emsIncidents.unshift(rec);
      pushAudit({
        tenantId,
        severity: triageLevel === 'P0' ? 'security' : 'info',
        category: 'admin',
        action: 'ems_incident_created',
        actorRole: roleId,
        ipAddr,
        detail: `ثبت مأموریت اورژانس ۱۱۵ (${rec.trackingCode} / ${triageLevel}) بدون درج PHI در لاگ ترافیک`,
      });
      if (evpAllowed) {
        broadcastLiveEvent({
          kind: 'emergency_applied',
          edgeIds: [rec.edgeId],
          priority: triageLevel,
          confidential: false,
          message: `آمبولانس اولویت ${triageLevel} در مسیر است — لطفاً راه را به سمت راست باز کنید.`,
        });
      }
      // Return traffic-safe view by default
      return sendJson(res, 201, {
        ok: true,
        evpBroadcasted: evpAllowed,
        item: {
          id: rec.id,
          trackingCode: rec.trackingCode,
          triageLevel: rec.triageLevel,
          status: rec.status,
          edgeId: rec.edgeId,
          assignedUnitId: rec.assignedUnitId,
          destinationHospitalId: rec.destinationHospitalId,
          evpAllowed,
          indoorAccessActive: rec.indoorAccessActive,
        },
      }, {}, req);
    }

    const emsCloseMatch = url.pathname.match(/^\/api\/ems-incidents\/([^/]+)\/close$/);
    if (emsCloseMatch && req.method === 'POST') {
      const rec = memStore.emsIncidents.find((x) => x.id === emsCloseMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'EMS incident not found' }, {}, req);
      rec.status = 'closed';
      rec.indoorAccessActive = false;
      pushAudit({
        tenantId,
        severity: 'info',
        category: 'admin',
        action: 'ems_incident_closed',
        actorRole: roleId,
        ipAddr,
        detail: `پایان مأموریت اورژانس ${rec.trackingCode} و ابطال دسترسی بالینی/کد درب`,
      });
      return sendJson(res, 200, { ok: true, id: rec.id, status: rec.status, indoorAccessActive: false }, {}, req);
    }

    // Phase CK: Remote Crisis Media, Bridge/Asset Telestration & Dual-Signature Risk Decisions
    if (url.pathname === '/api/crisis-media' && req.method === 'GET') {
      const list = memStore.crisisMedia.filter((x) => x.tenantId === tenantId);
      return sendJson(res, 200, { tenantId, count: list.length, items: list });
    }

    if (url.pathname === '/api/crisis-media' && req.method === 'POST') {
      const body = await readBody(req);
      const hash = String(body?.sha256Hash ?? '').toLowerCase();
      if (!body?.assetId || !body?.edgeId || !/^[a-f0-9]{64}$/.test(hash)) {
        return sendJson(res, 400, { error: 'assetId, edgeId and valid 64-hex sha256Hash are required' }, {}, req);
      }
      if (memStore.usedPhotoHashes.has(hash)) {
        return sendJson(res, 409, { error: 'Duplicate media sha256Hash detected' }, {}, req);
      }
      const gpsDistanceM = Number(body?.gpsDistanceM ?? 999);
      if (!Number.isFinite(gpsDistanceM) || gpsDistanceM > 120) {
        return sendJson(res, 400, { error: 'GPS distance exceeds 120m asset geofence' }, {}, req);
      }
      if (!body?.expertSafetyConfirmed) {
        return sendJson(res, 400, { error: 'expertSafetyConfirmed must be true' }, {}, req);
      }
      memStore.usedPhotoHashes.add(hash);
      const rec = {
        id: String(body.id ?? `cm_${crypto.randomBytes(4).toString('hex')}`),
        tenantId,
        assetId: String(body.assetId),
        edgeId: String(body.edgeId),
        captureSource: body.captureSource === 'gallery' ? 'gallery' : 'live_camera',
        sha256Hash: hash,
        gpsDistanceM,
        bearingDeg: Number(body.bearingDeg ?? 0),
        expertId: String(body.expertId ?? roleId),
        riskLevel: ['green', 'yellow', 'orange', 'red'].includes(body.riskLevel) ? body.riskLevel : 'yellow',
        annotations: [],
        decision: null,
        createdAtIso: new Date().toISOString(),
      };
      memStore.crisisMedia.unshift(rec);
      pushAudit({
        tenantId,
        severity: rec.riskLevel === 'red' || rec.riskLevel === 'orange' ? 'security' : 'info',
        category: 'admin',
        action: 'crisis_media_uploaded',
        actorRole: roleId,
        ipAddr,
        detail: `ثبت مدرک بحران ${rec.assetId} (${rec.riskLevel}) با فاصله GPS ${gpsDistanceM}m`,
      });
      return sendJson(res, 201, { ok: true, item: rec }, {}, req);
    }

    const cmAnnotateMatch = url.pathname.match(/^\/api\/crisis-media\/([^/]+)\/annotate$/);
    if (cmAnnotateMatch && req.method === 'POST') {
      const rec = memStore.crisisMedia.find((x) => x.id === cmAnnotateMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'Crisis media not found' }, {}, req);
      const body = await readBody(req);
      if (!body?.note) return sendJson(res, 400, { error: 'note is required' }, {}, req);
      const ann = {
        id: `ann_${crypto.randomBytes(3).toString('hex')}`,
        authorRole: String(body.authorRole ?? roleId),
        xPct: Math.min(100, Math.max(0, Number(body.xPct ?? 50))),
        yPct: Math.min(100, Math.max(0, Number(body.yPct ?? 50))),
        note: String(body.note),
        createdAtIso: new Date().toISOString(),
      };
      rec.annotations.push(ann);
      return sendJson(res, 201, { ok: true, annotation: ann }, {}, req);
    }

    const cmDecideMatch = url.pathname.match(/^\/api\/crisis-media\/([^/]+)\/decision$/);
    if (cmDecideMatch && req.method === 'POST') {
      const rec = memStore.crisisMedia.find((x) => x.id === cmDecideMatch[1] && x.tenantId === tenantId);
      if (!rec) return sendJson(res, 404, { error: 'Crisis media not found' }, {}, req);
      const body = await readBody(req);
      const riskLevel = ['green', 'yellow', 'orange', 'red'].includes(body?.riskLevel) ? body.riskLevel : rec.riskLevel;
      const dutyManagerId = String(body?.dutyManagerId ?? '').trim();
      if ((riskLevel === 'orange' || riskLevel === 'red') && (!dutyManagerId || dutyManagerId === rec.expertId)) {
        return sendJson(res, 400, { error: 'Dual-signature required for orange/red crisis closure' }, {}, req);
      }
      rec.riskLevel = riskLevel;
      rec.decision = {
        riskLevel,
        fieldExpertId: rec.expertId,
        dutyManagerId: dutyManagerId || null,
        rerouteFireAndEms: riskLevel === 'red',
        decidedAtIso: new Date().toISOString(),
      };
      if (riskLevel !== 'green') {
        broadcastLiveEvent({
          kind: 'emergency_applied',
          edgeIds: [rec.edgeId],
          priority: riskLevel === 'red' ? 'P0' : 'P1',
          confidential: false,
          message: `تصمیم اتاق بحران روی سازه ${rec.assetId} (${riskLevel}) اعمال شد.`,
        });
      }
      pushAudit({
        tenantId,
        severity: riskLevel === 'red' ? 'security' : 'info',
        category: 'admin',
        action: 'crisis_decision_issued',
        actorRole: roleId,
        ipAddr,
        detail: `تصمیم ${riskLevel} روی ${rec.assetId} (تأیید دوگانه: ${rec.expertId}/${dutyManagerId || 'none'})`,
      });
      return sendJson(res, 200, { ok: true, decision: rec.decision }, {}, req);
    }

    return sendJson(res, 404, { error: 'Not found', path: url.pathname });
  } catch (err) {
    const code = Number(err?.statusCode ?? 400);
    return sendJson(res, code >= 400 && code < 600 ? code : 400, { error: String(err?.message ?? err) }, {}, req);
  }
});

const pruneTimer = setInterval(() => {
  const nowMs = Date.now();
  for (const r of memStore.parkingReservations) {
    if (r.status === 'held' && r.holdExpiresAtMs <= nowMs) {
      r.status = 'expired';
    }
  }
}, 60_000);
if (typeof pruneTimer.unref === 'function') pruneTimer.unref();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Municipal Traffic API listening on http://0.0.0.0:${PORT}`);
});
