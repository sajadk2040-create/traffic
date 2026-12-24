/**
 * Phase BQ: Zero-dependency Automated Security & Zero-Data-Loss Smoke Suite (`npm test`).
 * Verifies:
 *  1. Backend syntax check + migration dry-run
 *  2. Live backend HTTP security: /ready, /metrics, security headers, CORS allowlist, 413 body cap, 403 CSRF guard
 *  3. Cryptographic SHA-256 audit hash chain (/api/audit-logs/verify) + consecutive prevHash linkage
 *  4. Idempotent wallet top-up & accurate Prometheus wallet account gauge
 *  5. Frontend pure simulation checks via esbuild+node: clientMigrations, crisisMode, whatIfSandbox, hotspotDigest
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4199;

async function waitReady(baseUrl, tries = 30) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${baseUrl}/ready`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((res) => setTimeout(res, 150));
  }
  throw new Error('Backend failed to become ready on ' + baseUrl);
}

async function runBackendChecks() {
  const srv = spawn(process.execPath, ['backend/server.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      ALLOW_DEV_HEADERS: 'false',
      MAX_BODY_BYTES: '10240',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    const base = `http://127.0.0.1:${PORT}`;
    await waitReady(base);

    // 1) Readiness + Security Headers + Strict CORS Allowlist
    const rOk = await fetch(`${base}/ready`, { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(rOk.status, 200);
    const ready = await rOk.json();
    assert.equal(ready.ready, true);
    assert.equal(rOk.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rOk.headers.get('x-frame-options'), 'DENY');
    assert.equal(rOk.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(rOk.headers.get('access-control-allow-credentials'), 'true');
    assert.ok(String(rOk.headers.get('access-control-allow-methods')).includes('DELETE'));

    const rEvil = await fetch(`${base}/ready`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(rEvil.headers.get('access-control-allow-origin'), null);

    // 2) Login cookie + CSRF origin guard (403 foreign vs 201 trusted) + 413 body size cap
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'deputy.mgr', password: 'DemoPass!2026', deviceId: 'smoke-d1' }),
    });
    assert.equal(login.status, 200);
    const cookiePair = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    assert.ok(cookiePair.startsWith('mt_session='));

    const rBig = await fetch(`${base}/api/friction-cases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair, Origin: 'http://localhost:5173' },
      body: JSON.stringify({ pad: 'x'.repeat(15000) }),
    });
    assert.equal(rBig.status, 413);

    const rCsrf = await fetch(`${base}/api/friction-cases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair, Origin: 'https://evil.example' },
      body: JSON.stringify({ kind: 'alley_gate_closure', edgeId: 'e1' }),
    });
    assert.equal(rCsrf.status, 403);

    const rGood = await fetch(`${base}/api/friction-cases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair, Origin: 'http://localhost:5173' },
      body: JSON.stringify({ kind: 'alley_gate_closure', edgeId: 'e1' }),
    });
    assert.equal(rGood.status, 201);

    // 4) Audit hash chain verification
    const vRes = await fetch(`${base}/api/audit-logs/verify`, { headers: { Cookie: cookiePair } });
    const v = await vRes.json();
    assert.equal(v.ok, true);
    assert.equal(typeof v.headHash, 'string');
    assert.equal(v.headHash.length, 64);

    // 5) Wallet idempotent top-up + Prometheus metrics
    const authHdr = { 'Content-Type': 'application/json', Cookie: cookiePair, Origin: 'http://localhost:5173' };
    const w0 = await (await fetch(`${base}/api/wallet`, { headers: authHdr })).json();
    const t1 = await (
      await fetch(`${base}/api/wallet/topup`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ amountToman: 100000, idempotencyKey: 'smoke_idem_1' }),
      })
    ).json();
    const t2 = await (
      await fetch(`${base}/api/wallet/topup`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ amountToman: 100000, idempotencyKey: 'smoke_idem_1' }),
      })
    ).json();
    assert.equal(t1.wallet.balanceToman, w0.wallet.balanceToman + 100000);
    assert.equal(t2.deduplicated, true);
    assert.equal(t2.wallet.balanceToman, t1.wallet.balanceToman);

    const mTxt = await (await fetch(`${base}/metrics`)).text();
    assert.ok(mTxt.includes('traffic_wallet_accounts_total 1'));
    assert.ok(mTxt.includes('traffic_http_requests_total'));

    // 6) Phase BU: Tow-Away backend APIs (reject without photo, create, plate lookup, release & hash-chain still valid)
    const badTow = await fetch(`${base}/api/tow-away`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ plate: '62ب314-63', photoEvidenceAttached: false }),
    });
    assert.equal(badTow.status, 400);
    const createdTow = await (
      await fetch(`${base}/api/tow-away`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({
          id: 'tow_smoke_1',
          releaseCode: 'REL-998877',
          plate: '62ب314-63',
          edgeId: 'e1',
          reason: 'no_stopping_tow_zone',
          status: 'impounded',
          photoEvidenceAttached: true,
          impoundLotName: 'توقیفگاه مرکزی',
          totalDueToman: 1155000,
        }),
      })
    ).json();
    assert.equal(createdTow.ok, true);
    const qTow = await (await fetch(`${base}/api/tow-away?plate=62ب314`, { headers: authHdr })).json();
    assert.equal(qTow.count, 1);
    const relTow = await (
      await fetch(`${base}/api/tow-away/tow_smoke_1/release`, { method: 'POST', headers: authHdr })
    ).json();
    assert.equal(relTow.ok, true);
    assert.equal(relTow.item.status, 'released_paid');

    // Phase BW: Urban structures API CRUD + audit hash-chain verification
    const badSt = await fetch(`${base}/api/urban-structures`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'invalid_kind', edgeId: 'e1', title: 'Bad' }),
    });
    assert.equal(badSt.status, 400);
    const createdSt = await (
      await fetch(`${base}/api/urban-structures`, {
        method: 'POST',
        headers: { ...authHdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'st_smoke_1',
          kind: 'ped_overpass',
          title: 'پل عابر چمران تست',
          edgeId: 'e_chamran',
          areaM2: 70,
          clearanceM: 5.8,
          weightTon: 38,
          hasEscalator: true,
          escalatorOperational: true,
        }),
      })
    ).json();
    assert.equal(createdSt.ok, true);
    const qSt = await (await fetch(`${base}/api/urban-structures?kind=ped_overpass`, { headers: authHdr })).json();
    assert.equal(qSt.count, 1);
    const patchedSt = await (
      await fetch(`${base}/api/urban-structures/st_smoke_1`, {
        method: 'PATCH',
        headers: { ...authHdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({ escalatorOperational: false }),
      })
    ).json();
    assert.equal(patchedSt.item.escalatorOperational, false);
    const delSt = await (
      await fetch(`${base}/api/urban-structures/st_smoke_1`, { method: 'DELETE', headers: authHdr })
    ).json();
    assert.equal(delSt.ok, true);

    // Phase BZ: Dynamic teams, secret_pii guard & resource sharing ACL API checks
    const denySecretTeam = await fetch(`${base}/api/teams`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unauthorized PII Team', maxClassification: 'secret_pii' }),
    });
    assert.equal(denySecretTeam.status, 403);
    const createdTeam = await (
      await fetch(`${base}/api/teams`, {
        method: 'POST',
        headers: { ...authHdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'team_smoke_eng', name: 'تیم مهندسی تست', unitKind: 'engineering', maxClassification: 'restricted_org' }),
      })
    ).json();
    assert.equal(createdTeam.ok, true);
    const qTeams = await (await fetch(`${base}/api/teams`, { headers: authHdr })).json();
    assert.equal(qTeams.count, 1);
    const createdShare = await (
      await fetch(`${base}/api/resources/share`, {
        method: 'POST',
        headers: { ...authHdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'sh_smoke_1',
          resourceId: 'evt_1',
          ownerTeamId: 'team_smoke_eng',
          targetTeamId: 'team_police',
          classification: 'internal_shared',
          permission: 'comment',
          redactPii: true,
        }),
      })
    ).json();
    assert.equal(createdShare.ok, true);
    const delShare = await (
      await fetch(`${base}/api/resources/share/sh_smoke_1`, { method: 'DELETE', headers: authHdr })
    ).json();
    assert.equal(delShare.ok, true);

    // Phase CA: Emergency override API lifecycle (400, 201, confidential mask, extend, revert) + Phase CB SSE push
    const sseAbort = new AbortController();
    const ssePromise = fetch(`${base}/api/live-events`, { signal: sseAbort.signal }).then(async (r) => {
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (let i = 0; i < 6; i++) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        if (buf.includes('data:')) {
          sseAbort.abort();
          return buf;
        }
      }
      sseAbort.abort();
      return buf;
    }).catch(() => '');
    await new Promise((r) => setTimeout(r, 80));

    const badEmg = await fetch(`${base}/api/emergency-overrides`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'utility_rupture', closedEdgeIds: [] }),
    });
    assert.equal(badEmg.status, 400);
    const createdEmg = await (
      await fetch(`${base}/api/emergency-overrides`, {
        method: 'POST',
        headers: { ...authHdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'emg_smoke_1',
          kind: 'security_assembly',
          priority: 'P0',
          title: 'عملیات محرمانه تست',
          confidential: true,
          closedEdgeIds: ['e1'],
        }),
      })
    ).json();
    assert.equal(createdEmg.ok, true);
    const extEmg = await (
      await fetch(`${base}/api/emergency-overrides/emg_smoke_1/extend`, {
        method: 'POST',
        headers: { ...authHdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({ addHours: 3 }),
      })
    ).json();
    assert.equal(extEmg.ok, true);
    const revEmg = await (
      await fetch(`${base}/api/emergency-overrides/emg_smoke_1/revert`, { method: 'POST', headers: authHdr })
    ).json();
    assert.equal(revEmg.item.status, 'reverted');
    const ssePayload = await ssePromise;
    assert.ok(ssePayload.includes('data:') && ssePayload.includes('emergency_applied'));
    assert.ok(!ssePayload.includes('عملیات محرمانه تست'), 'SSE stream must redact confidential causes');

    const v2 = await (await fetch(`${base}/api/audit-logs/verify`, { headers: { Cookie: cookiePair } })).json();
    assert.equal(v2.ok, true);

    // Phase CE: Owner-isolated permit cases, treasury receipt anti-fraud & restoration anti-collusion backend checks
    const badPc = await fetch(`${base}/api/permit-cases`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ edgeId: 'e1' }),
    });
    assert.equal(badPc.status, 400);
    const createdPc = await (
      await fetch(`${base}/api/permit-cases`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({
          ownerAgencyId: 'water_wastewater',
          edgeId: 'e1',
          district: 3,
          ownerPrivate: { secretBudget: 999_000_000 },
          agencyLedgers: {
            municipality: [
              { id: 'mf1', feeKind: 'asphalt_restoration_fee', payerMode: 'direct_applicant', amountToman: 10_000_000, status: 'invoiced', createdByActorId: 'mun_clerk_1' },
            ],
          },
        }),
      })
    ).json();
    assert.equal(createdPc.ok, true);
    const pcId = createdPc.item.id;

    // Non-owner (municipality) cannot read ownerPrivate, and water_wastewater cannot read municipality ledger
    const munList = await (await fetch(`${base}/api/permit-cases?agencyId=municipality`, { headers: authHdr })).json();
    const munView = munList.items.find((x) => x.id === pcId);
    assert.equal(munView.ownerPrivate, null);
    assert.equal(munView.ownLedger.length, 0 + 1);
    const wfList = await (await fetch(`${base}/api/permit-cases?agencyId=water_wastewater`, { headers: authHdr })).json();
    const wfView = wfList.items.find((x) => x.id === pcId);
    assert.equal(wfView.ownerPrivate.secretBudget, 999_000_000);
    assert.equal(wfView.ownLedger.length, 0);

    // Self-verification blocked (403 Four-Eyes)
    const selfVerify = await fetch(`${base}/api/permit-cases/${pcId}/verify-fee`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        agencyId: 'municipality', entryId: 'mf1', verifiedByActorId: 'mun_clerk_1',
        treasuryRef: 'SHAP-1', receiptSha256: 'a'.repeat(64), bankWebhookStatus: 'matched', paidAmountToman: 10_000_000,
      }),
    });
    assert.equal(selfVerify.status, 403);

    // Valid webhook verification passes (200), replay of same treasuryRef/receiptSha256 rejected (409)
    const okVerify = await fetch(`${base}/api/permit-cases/${pcId}/verify-fee`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        agencyId: 'municipality', entryId: 'mf1', verifiedByActorId: 'webhook_treasury',
        treasuryRef: 'SHAP-1', receiptSha256: 'a'.repeat(64), bankWebhookStatus: 'matched', paidAmountToman: 10_000_000,
      }),
    });
    assert.equal(okVerify.status, 200);
    const dupVerify = await fetch(`${base}/api/permit-cases/${pcId}/verify-fee`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        agencyId: 'municipality', entryId: 'mf1', verifiedByActorId: 'webhook_treasury',
        treasuryRef: 'SHAP-1', receiptSha256: 'a'.repeat(64), bankWebhookStatus: 'matched', paidAmountToman: 10_000_000,
      }),
    });
    assert.equal(dupVerify.status, 409);

    // Restoration anti-collusion: same actor 403, valid dual-sign passes 200, duplicate photo hash blocked 409
    const sameIns = await fetch(`${base}/api/permit-cases/${pcId}/verify-restoration`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ inspectorId: 'ins1', supervisorId: 'ins1', evidence: [] }),
    });
    assert.equal(sameIns.status, 403);
    const evs = [
      { sha256: '1'.repeat(64), gpsDistanceM: 8 },
      { sha256: '2'.repeat(64), gpsDistanceM: 12 },
      { sha256: '3'.repeat(64), gpsDistanceM: 10 },
    ];
    const okRest = await fetch(`${base}/api/permit-cases/${pcId}/verify-restoration`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ inspectorId: 'ins_d1', supervisorId: 'sup_d2', evidence: evs }),
    });
    assert.equal(okRest.status, 200);
    const dupPhoto = await fetch(`${base}/api/permit-cases/${pcId}/verify-restoration`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ inspectorId: 'ins_d4', supervisorId: 'sup_d5', evidence: evs }),
    });
    assert.equal(dupPhoto.status, 409);

    // Phase CH: Property dossiers (renovationCode + cadastralPlate unique 409) & violation anti-denial GPS/SHA-256 checks
    const badProp = await fetch(`${base}/api/properties`, {
      method: 'POST', headers: authHdr, body: JSON.stringify({ renovationCode: '3-14-1' }),
    });
    assert.equal(badProp.status, 400);
    const createdProp = await (
      await fetch(`${base}/api/properties`, {
        method: 'POST', headers: authHdr,
        body: JSON.stringify({ renovationCode: '3-14-208-01', cadastralPlate: '245/1234-3', regionalZoneCode: 'Z2', usageKind: 'commercial', district: 3 }),
      })
    ).json();
    assert.equal(createdProp.ok, true);
    const dupProp = await fetch(`${base}/api/properties`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ renovationCode: '3-14-208-01', cadastralPlate: '999/1-3' }),
    });
    assert.equal(dupProp.status, 409);
    const propId = createdProp.item.id;
    const farViol = await fetch(`${base}/api/properties/${propId}/violations`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ category: 'sidewalk_encroachment', evidenceHashes: ['a'.repeat(64), 'b'.repeat(64)], gpsDistanceM: 45 }),
    });
    assert.equal(farViol.status, 400);
    const pv1 = await (await fetch(`${base}/api/properties/${propId}/violations`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ category: 'sidewalk_encroachment', evidenceHashes: ['a'.repeat(64), 'b'.repeat(64)], gpsDistanceM: 8 }),
    })).json();
    const pv2 = await (await fetch(`${base}/api/properties/${propId}/violations`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ category: 'sidewalk_encroachment', evidenceHashes: ['c'.repeat(64), 'd'.repeat(64)], gpsDistanceM: 8 }),
    })).json();
    assert.equal(pv1.violation.stage, 'warning_1');
    assert.equal(pv2.violation.stage, 'warning_2');

    // Phase CI: Fire dispatch API (preliminary vs P0 confirmation + close revokes X-Ray access)
    const fPrelim = await (await fetch(`${base}/api/fire-incidents`, {
      method: 'POST', headers: authHdr, body: JSON.stringify({ edgeId: 'e1', kind: 'highrise_fire', reporterCount: 1 }),
    })).json();
    assert.equal(fPrelim.item.status, 'preliminary');
    assert.equal(fPrelim.item.xrayAccessActive, false);
    const fP0 = await (await fetch(`${base}/api/fire-incidents`, {
      method: 'POST', headers: authHdr, body: JSON.stringify({ edgeId: 'e1', kind: 'highrise_fire', dispatcherConfirmed: true, etaSec: 180 }),
    })).json();
    assert.equal(fP0.item.status, 'confirmed_p0');
    assert.equal(fP0.item.xrayAccessActive, true);
    const fClosed = await (await fetch(`${base}/api/fire-incidents/${fP0.item.id}/close`, {
      method: 'POST', headers: authHdr,
    })).json();
    assert.equal(fClosed.item.xrayAccessActive, false);

    // Phase CJ: EMS (115) dispatch API — strict PII/PHI isolation, P2 blocks EVP, close revokes access
    const emsP0 = await (await fetch(`${base}/api/ems-incidents`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        edgeId: 'e1',
        triageLevel: 'P0',
        clinicalKind: 'cardiac_arrest',
        assignedUnitId: 'ems_202',
        destinationHospitalId: 'h_kowsar',
        clinicalRecord: { patientName: 'SECRET_NAME_TEST', nationalId: '2290001112', vitals: { hrBpm: 132 } },
      }),
    })).json();
    assert.equal(emsP0.evpBroadcasted, true);
    assert.equal(JSON.stringify(emsP0).includes('SECRET_NAME_TEST'), false);
    const emsP2 = await (await fetch(`${base}/api/ems-incidents`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ edgeId: 'e2', triageLevel: 'P2', clinicalKind: 'non_urgent_transfer' }),
    })).json();
    assert.equal(emsP2.evpBroadcasted, false);
    assert.equal(emsP2.item.evpAllowed, false);
    // Traffic scope strips PHI; clinical scope with header reveals it while open
    const listTraffic = await (await fetch(`${base}/api/ems-incidents?scope=traffic`, { headers: authHdr })).json();
    assert.equal(JSON.stringify(listTraffic).includes('SECRET_NAME_TEST'), false);
    const listClinical = await (await fetch(`${base}/api/ems-incidents?scope=clinical`, {
      headers: { ...authHdr, 'x-clinical-role': 'hospital_er' },
    })).json();
    assert.equal(JSON.stringify(listClinical).includes('SECRET_NAME_TEST'), true);
    // Closing revokes clinical access & indoor code
    const emsClosed = await (await fetch(`${base}/api/ems-incidents/${emsP0.item.id}/close`, {
      method: 'POST', headers: authHdr,
    })).json();
    assert.equal(emsClosed.indoorAccessActive, false);
    const listAfterClose = await (await fetch(`${base}/api/ems-incidents?scope=clinical`, {
      headers: { ...authHdr, 'x-clinical-role': 'hospital_er' },
    })).json();
    assert.equal(JSON.stringify(listAfterClose).includes('SECRET_NAME_TEST'), false);

    // Phase CK: Remote crisis media — anti-dup SHA-256, 120m geofence, expert safety, annotation & dual-sig closure
    const cmHash = 'c'.repeat(64);
    const cmNoSafe = await fetch(`${base}/api/crisis-media`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ assetId: 'BRG-7', edgeId: 'e1', sha256Hash: cmHash, gpsDistanceM: 30, expertSafetyConfirmed: false }),
    });
    assert.equal(cmNoSafe.status, 400);
    const cmFar = await fetch(`${base}/api/crisis-media`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ assetId: 'BRG-7', edgeId: 'e1', sha256Hash: cmHash, gpsDistanceM: 250, expertSafetyConfirmed: true }),
    });
    assert.equal(cmFar.status, 400);
    const cmOk = await (await fetch(`${base}/api/crisis-media`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ assetId: 'BRG-7', edgeId: 'e1', sha256Hash: cmHash, gpsDistanceM: 35, expertId: 'exp_1', expertSafetyConfirmed: true, riskLevel: 'orange' }),
    })).json();
    assert.equal(cmOk.ok, true);
    const cmDup = await fetch(`${base}/api/crisis-media`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ assetId: 'BRG-7', edgeId: 'e1', sha256Hash: cmHash, gpsDistanceM: 35, expertSafetyConfirmed: true }),
    });
    assert.equal(cmDup.status, 409);
    const cmAnn = await (await fetch(`${base}/api/crisis-media/${cmOk.item.id}/annotate`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ authorRole: 'structural_engineer', xPct: 30, yPct: 60, note: 'ترک پایه غربی' }),
    })).json();
    assert.equal(cmAnn.ok, true);
    const cmSelf = await fetch(`${base}/api/crisis-media/${cmOk.item.id}/decision`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ riskLevel: 'red', dutyManagerId: 'exp_1' }),
    });
    assert.equal(cmSelf.status, 400);
    const cmDec = await (await fetch(`${base}/api/crisis-media/${cmOk.item.id}/decision`, {
      method: 'POST', headers: authHdr,
      body: JSON.stringify({ riskLevel: 'red', dutyManagerId: 'mgr_2' }),
    })).json();
    assert.equal(cmDec.decision.rerouteFireAndEms, true);

    console.log('✓ backend security, hash-chain, wallet idempotency, tow-away, urban-structures, teams/ACL, emergency, SSE, permit-cases, properties/violations, fire-dispatch, ems-115-phi-isolation, crisis-media & /metrics OK');
  } finally {
    srv.kill('SIGTERM');
    await new Promise((res) => srv.once('exit', res));
  }
}

function runFrontendSimChecks() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'traffic-smoke-'));
  const tsFile = path.join(tmpDir, 'checks.ts');
  const mjsFile = path.join(tmpDir, 'checks.mjs');
  try {
    fs.writeFileSync(
      tsFile,
      `
import assert from 'node:assert/strict';
import { runClientMigrations, exportFullClientBackupJson, restoreFullClientBackupJson } from '${path.join(ROOT, 'src/sim/clientMigrations.ts')}';
import { doesLiveEventBlockRoute, evaluateFastReroute } from '${path.join(ROOT, 'src/sim/fastReroute.ts')}';
import { sanitizePublicNavEvent } from '${path.join(ROOT, 'src/sim/liveNavSync.ts')}';
import {
  applyEmergencyOverride,
  buildWorkZonePermitPrintHtml,
  estimateWorkZoneEquipment,
  extendEmergencyOverride,
  formatEmergencyVmsMessage,
  revertEmergencyOverride,
  stageReopenEmergencyOverride,
} from '${path.join(ROOT, 'src/sim/emergencyOverrides.ts')}';
import {
  addJalaliMonths,
  computeJalaliSubscriptionQuote,
  evaluateTeamAccess,
  redactPlateAndPhone,
  seedDefaultTeams,
  suppressSmallCounts,
} from '${path.join(ROOT, 'src/sim/teamAccess.ts')}';
import {
  buildEventPreset,
  checkScheduledEventConflicts,
  doesEventOccurOnJalaliDate,
  evaluateEventAtDate,
  formatJalaliKey,
  gregorianToJalali,
  isJalaliLeapYear,
  jalaliToGregorian,
  listUpcomingOccurrences,
} from '${path.join(ROOT, 'src/sim/scheduledEvents.ts')}';
import { applyCrisisMode, detectActiveCrisisSnapshot } from '${path.join(ROOT, 'src/sim/crisisMode.ts')}';
import { evaluateWhatIfScenario } from '${path.join(ROOT, 'src/sim/whatIfSandbox.ts')}';
import { buildWeeklyHotspotDigest, buildHotspotDigestPrintHtml } from '${path.join(ROOT, 'src/sim/hotspotDigest.ts')}';
import { BOQ_UNIT_RATES, buildPrintableBoqHtml, estimateNetworkBoq, exportBoqCatalogCsv, exportBoqCsv, importBoqCatalogCsv } from '${path.join(ROOT, 'src/sim/boqEstimator.ts')}';
import { compareMaterialVariants, computeMaterialVariantEstimate } from '${path.join(ROOT, 'src/sim/materialCatalog.ts')}';
import { buildDrainageCrossSectionSvg, buildDrainagePrintHtml, estimateDrainageChannelBoq, evaluateDrainageHydraulics } from '${path.join(ROOT, 'src/sim/drainageDesigner.ts')}';
import { advanceReferralStep, assignBlindRestorationInspector, awardThreeEnvelopeTender, buildCitizenSewerPermitCase, buildPermitCertificatePrintHtml, detectDigOnceConflicts, deterministicHex64, evaluateRestorationApprovalGuard, exportPermitCasesCsv, readPermitCaseForAgency, reserveBudgetLine, verifyAgencyFeePayment, verifyCaseAuditChain } from '${path.join(ROOT, 'src/sim/interAgencyWorkflow.ts')}';
import { buildCivilReportPrintHtml, buildClosuresFromWbs, buildSCurveSvg, buildUrbanRoadRehabProject, computeCpmSchedule, computeEarnedValueAndSCurve, exportWbsCsv } from '${path.join(ROOT, 'src/sim/civilProject.ts')}';
import { buildDemoShirazHighwayAmenities, buildShareLinks, computeAdCampaignQuote, evaluateAdEligibility, isIntercityRoute, projectHighwayAmenities } from '${path.join(ROOT, 'src/sim/navigatorEnhancements.ts')}';
import { buildPropertyDossierPrintHtml, buildSamplePropertyDossier, computeRegionalFeeBreakdown, createInstallmentPlan, evaluatePropertyClearanceGate, evaluateRevenueDashboard, exportRevenueDebtCsv, issueArticle100Ruling, recordConstructionInspection, recordEncroachmentPatrol, verifyDossierAuditChain, verifyReceivablePayment } from '${path.join(ROOT, 'src/sim/propertyViolations.ts')}';
import { buildDemoFireScenario, buildXRayFloorSvg, canViewXRayPlan, computeBlindEgressRoute, createEvpController, evaluateFireConfirmation, findNearestHealthyHydrants, selectBestFireStation, stepEvpSignal } from '${path.join(ROOT, 'src/sim/fireDispatch.ts')}';
import { allocateMciPatients, arbitrateEvpQueue, buildDemoEmsScenario, buildErPreNotificationHtml, canViewEmsClinicalPhi, computeStretcherRoute, isEvpEligibleForTriage, projectTrafficSafeEmsSummary, selectBestAmbulanceUnit, selectBestHospital, stepEmsEvpSignal } from '${path.join(ROOT, 'src/sim/emsDispatch.ts')}';
import { buildBridgeFrameSvg, buildCrisisBriefingHtml, buildDemoCrisisMediaScenario, canShareCrisisMediaExternally, chooseAdaptiveMediaPlan, evaluateCrisisDecision, validateCrisisMediaSubmission } from '${path.join(ROOT, 'src/sim/crisisMedia.ts')}';
import { calibrateXrayImage, makeXrayItem, snapOpeningToWall, validXrayItem, xrayWarnings, XRAY_SYMBOLS } from '${path.join(ROOT, 'src/sim/propertyXrayBuilder.ts')}';
import { parseXrayDraft, serializeXrayDraft, XRAY_DRAFT_MAX_BYTES } from '${path.join(ROOT, 'src/sim/propertyXrayDraft.ts')}';
import { decryptXrayDraft, encryptXrayDraft, isEncryptedXrayDraft } from '${path.join(ROOT, 'src/sim/propertyXrayEncryption.ts')}';
import { selectDemoAreaBuildings } from '${path.join(ROOT, 'src/sim/fireOperationalArea.ts')}';
import { DEMO_XRAY_FLOORS, visibleDemoXrayMarks } from '${path.join(ROOT, 'src/sim/xrayViewDemo.ts')}';
import { DEMO_PROCESSES, newDemoCase, advanceDemoCase, returnDemoCase, handoverDemoCase } from '${path.join(ROOT, 'src/sim/processCatalogDemo.ts')}';
import { DEMO_CONTRACTS, visibleDemoContracts, transitionDemoInvoice, resubmitDemoInvoice, reviewDemoFinance, recordDemoPayment, parseDemoAmount, summarizeDemoFinance } from '${path.join(ROOT, 'src/sim/contractPortalDemo.ts')}';
import { filterDemoReport, exportDemoReportCsv, groupDemoFinanceByCompany } from '${path.join(ROOT, 'src/sim/financeReportDemo.ts')}';
import { buildDemoManagementReport } from '${path.join(ROOT, 'src/sim/financeManagementDemo.ts')}';
import { ARTICLE_ASSIGNMENTS, summarizeArticleWork } from '${path.join(ROOT, 'src/sim/articleOversightDemo.ts')}';
import { CONTRACT_OVERSIGHT_EVENTS, CONTRACT_OVERSIGHT_DETAILS, CONTRACT_OVERSIGHT_SUMMARIES, filterDemoOversightEvents } from '${path.join(ROOT, 'src/sim/contractOversightDemo.ts')}';
import { PROCUREMENT_STAGES, PROCUREMENT_BRANCHES, procurementCounts } from '${path.join(ROOT, 'src/sim/procurementCaseDemo.ts')}';
import { newCollaborationDemo, addCollaborationStage, renameCollaborationStage, removeCollaborationStage, markCollaborationReady, proposeDemoBoundary, approveDemoBoundary, rejectDemoBoundary } from '${path.join(ROOT, 'src/sim/workflowCollaborationDemo.ts')}';
import { previewTemplateScope } from '${path.join(ROOT, 'src/sim/workflowTemplateScopeDemo.ts')}';
import { samplePurchaseSteps, moveSamplePurchase, sampleQuantity, samplePurchaseItemError, reduceSampleItems, createInlineItems, reduceInlineItems, validateInlineItems } from '${path.join(ROOT, 'src/sim/purchaseDeliveryDemo.ts')}';
import { normalizeInboxLayout, defaultInboxLayout, moveInboxColumn, previewInboxColumn, sortInboxItems, clampInboxWidth, INBOX_COLUMN_MIN_WIDTH, INBOX_COLUMN_MAX_WIDTH, INBOX_COLUMN_DEFAULT_WIDTH, INBOX_CHECKBOX_WIDTH, INBOX_ROW_NUMBER_WIDTH } from '${path.join(ROOT, 'src/sim/inboxTableLayout.ts')}';
import { PROCESS_CATALOG_Z_INDEX, INBOX_DRAG_GHOST_Z_INDEX } from '${path.join(ROOT, 'src/utils/inboxLayers.ts')}';
import { initialDemoReferrals, openDemoReferral, markDemoReferralUnread, demoInboxRowTone } from '${path.join(ROOT, 'src/sim/inboxReferralDemo.ts')}';
import { defaultDemoPageLayout, normalizeDemoPageLayout, demoPageDimensions, demoPageLayoutKey } from '${path.join(ROOT, 'src/sim/letterPageLayoutDemo.ts')}';
import { demoImageFileAllowed, demoImageDataUrlAllowed, countDemoLetterImages, DEMO_IMAGE_MAX_BYTES } from '${path.join(ROOT, 'src/sim/letterImageDemo.ts')}';
import { findDemoLetterMatches, replaceDemoLetterMatches, normalizeDemoSearch, navigateDemoLetterMatch } from '${path.join(ROOT, 'src/components/letterEditorSearch.ts')}';
import { demoTextStats, demoDocumentText, demoSelectedText } from '${path.join(ROOT, 'src/components/letterEditorStats.ts')}';
import { demoSearchHighlightPlugin, demoSearchHighlightKey } from '${path.join(ROOT, 'src/components/letterEditorSearchHighlight.ts')}';
import { decodeDemoPlainText, exportDemoPlainText, DEMO_TEXT_FILE_MAX_BYTES, DEMO_TEXT_FILE_MAX_LINES } from '${path.join(ROOT, 'src/components/letterPlainTextDemo.ts')}';
import { makeDemoWordBlob, createDemoWordDocument, demoWordParagraphSpacing, DEMO_WORD_BASE_WARNING, DEMO_WORD_PAGE_FIELD_WARNING } from '${path.join(ROOT, 'src/components/letterWordExportDemo.ts')}';
import { demoWordRaster, demoWordImageSize } from '${path.join(ROOT, 'src/components/letterWordImageDemo.ts')}';
import { demoWordSnapshotCurrent } from '${path.join(ROOT, 'src/components/letterWordExportFreshness.ts')}';
import { canApplyDemoEdgePreset, applyDemoEdgePreset, validDemoCellEdges } from '${path.join(ROOT, 'src/components/letterTableBorders.ts')}';
import { canInsertDemoPageBreak } from '${path.join(ROOT, 'src/components/letterPageBreak.ts')}';
import { canInsertDemoWordToc, insertDemoWordToc } from '${path.join(ROOT, 'src/components/letterWordTableOfContents.ts')}';
import { demoBookmarks, validDemoBookmarkName, canInsertDemoBookmark, demoWordBookmarkNames } from '${path.join(ROOT, 'src/components/letterBookmark.ts')}';
import { canLinkDemoBookmarkSelection, findDemoBookmarkById, linkDemoBookmarkSelection, selectedDemoBookmarkLink, removeDemoBookmarkLink, goToDemoBookmarkLink, brokenDemoBookmarkLinkCount } from '${path.join(ROOT, 'src/components/letterBookmarkLink.ts')}';
import { demoDocumentOutline, goToDemoOutlineEntry, DEMO_OUTLINE_LIMIT } from '${path.join(ROOT, 'src/components/letterOutlineModel.ts')}';
import { planDemoTableOfContents, insertDemoTableOfContents } from '${path.join(ROOT, 'src/components/letterTableOfContents.ts')}';
import { canInsertDemoHorizontalRule } from '${path.join(ROOT, 'src/components/letterHorizontalRule.ts')}';
import { cropPixelRect, applyDemoImagePixelEdit, restoreDemoImagePixelEdit } from '${path.join(ROOT, 'src/components/letterImageCrop.ts')}';
import { selectedDemoImage, sameDemoImageTarget, replaceDemoSelectedImage, setDemoImageDescription, parseDemoImageWidth, setDemoImageWidth, demoImageWidthForHeight, demoImageOriginalFlowWidth } from '${path.join(ROOT, 'src/components/letterImageReplace.ts')}';
import { demoImageAlignment, setDemoImageAlignment } from '${path.join(ROOT, 'src/components/letterImageAlignment.ts')}';
import { demoTableSortInfo, sortDemoTable, parseDemoTableDecimal, compareDemoTableDecimals, parseDemoJalaliSortDate, parseDemoGregorianSortDate } from '${path.join(ROOT, 'src/components/letterTableSort.ts')}';
import { canMoveDemoTable, moveDemoTable, moveDemoTableToBoundary } from '${path.join(ROOT, 'src/components/letterTableMove.ts')}';
import { unzipSync, strFromU8 } from '${path.join(ROOT, 'node_modules/fflate/esm/index.mjs')}';
import { demoLetterSchema, demoLetterDocumentFromText, setDemoBlockAttribute, setDemoBlockStyle, getDemoBlockStyle, getDemoCellAttribute, setDemoCellAttribute, selectDemoTableRange, DEMO_SYMBOLS } from '${path.join(ROOT, 'src/components/letterEditorSchema.ts')}';
import { EditorState, TextSelection, NodeSelection, Plugin } from '${path.join(ROOT, 'node_modules/@tiptap/pm/state/index.ts')}';
import { sinkListItem, liftListItem } from '${path.join(ROOT, 'node_modules/@tiptap/pm/schema-list/index.ts')}';
import { history, undo, redo, closeHistory } from '${path.join(ROOT, 'node_modules/@tiptap/pm/history/index.ts')}';
import { addRowAfter, addColumnAfter, deleteRow, CellSelection, setCellAttr, toggleHeader, mergeCells } from '${path.join(ROOT, 'node_modules/@tiptap/pm/tables/index.ts')}';
import { insertDemoInlineRecipient, replaceDemoRecipientQuery, demoRecipientPromptPosition, DemoRecipientHistoryStep, applyDemoRecipientHistory } from '${path.join(ROOT, 'src/components/letterInlineRecipient.ts')}';
import { DemoInlineReferenceStep, applyDemoInlineReferenceHistory, insertDemoInlineReference, detachDemoInlineReference, reattachDemoInlineReference, demoInlineReferenceMatches, demoInlineReferenceDateStatus, demoInlineReferenceRanges } from '${path.join(ROOT, 'src/components/letterInlineReference.ts')}';
import { demoInlineNumberAtCursor, searchDemoInlineLetters, validDemoInlineReferences } from '${path.join(ROOT, 'src/sim/letterInlineReferenceDemo.ts')}';
import { normalizeDemoRegistrationDate, planDemoReferenceDate } from '${path.join(ROOT, 'src/sim/letterReferenceDateDemo.ts')}';
import { demoAttachmentFileAllowed, searchDemoAttachmentLetters, addDemoAttachmentLetter, validDemoAttachments, DEMO_ATTACHMENT_MAX_SIZE } from '${path.join(ROOT, 'src/sim/letterAttachmentsDemo.ts')}';
import { probeDemoLocalMitra } from '${path.join(ROOT, 'src/components/letterLocalFont.ts')}';
import { DEMO_LETTER_TEMPLATE, demoCopyHasHeading } from '${path.join(ROOT, 'src/sim/letterTemplateDemo.ts')}';
import { demoInlineGuideVisibility } from '${path.join(ROOT, 'src/sim/letterInlineGuideDemo.ts')}';
import { demoLetterIdentifier } from '${path.join(ROOT, 'src/sim/letterIdentifierDemo.ts')}';
import { DEMO_REFERENCE_DOCUMENTS, detectDemoReferences, searchDemoReferences, validDemoReferenceIds } from '${path.join(ROOT, 'src/sim/letterReferencesDemo.ts')}';
import { demoLegacyRecipients, demoRecipientFromContact, demoDefaultSalutation, demoRecipientAddressParagraphs, demoRecipientSummary, demoRecipientsValid, demoRecipientTextIssues, moveDemoRecipientKeys } from '${path.join(ROOT, 'src/sim/letterRecipientsDemo.ts')}';
import { DEMO_LETTER_CONTACTS, DEMO_CC_MAX, demoLetterContactSearch, appendDemoCopyRecipient, normalizeDemoPins, moveDemoPin, previewDemoPinMove, demoDirectorySelectionValid, emptyDemoDirectorySelection } from '${path.join(ROOT, 'src/sim/letterDirectoryDemo.ts')}';
import { normalizeDemoLetterStructure } from '${path.join(ROOT, 'src/sim/letterStructureDemo.ts')}';
import { inboxDemoItems, filterInboxDemo, inboxDemoDate, inboxDemoDateError, editInboxDemoDraft, editSignedInboxDemo, resignInboxDemo, DEMO_SIGNER_ID, inboxDemoIndicators, inboxDemoCanOpenAttachments, inboxDemoImageZoom } from '${path.join(ROOT, 'src/sim/unifiedInboxDemo.ts')}';
import { searchDemoDirectory } from '${path.join(ROOT, 'src/sim/workflowDirectoryDemo.ts')}';
import { assignDemoGroup, removeDemoGroup, moveDemoGroup } from '${path.join(ROOT, 'src/sim/workflowGroupsDemo.ts')}';
import { validateWorkflowDraft, renameDraftNode, configureDraftNode, editDraftEdge, reduceDraftHistory } from '${path.join(ROOT, 'src/sim/workflowBuilderDemo.ts')}';
import { boardEdgeGeometry, boardAttachmentOffsets, nearestBoardPort } from '${path.join(ROOT, 'src/sim/workflowBoardGeometry.ts')}';
import { workflowShortcutKey } from '${path.join(ROOT, 'src/sim/workflowShortcuts.ts')}';
import { selectWorkflowNode, movedPastClickThreshold, nodesInsideSelection } from '${path.join(ROOT, 'src/sim/workflowSelection.ts')}';
import { beginDemoTrace, advanceDemoTrace, backDemoTrace, demoPacketProgress } from '${path.join(ROOT, 'src/sim/workflowTraceDemo.ts')}';
import { DEMO_UTILITY_ASSETS, DEMO_ACCESS_POINTS, findDemoUtilityConflicts } from '${path.join(ROOT, 'src/sim/utilityCoordinationDemo.ts')}';
import { evaluateDemoReferralPrecheck } from '${path.join(ROOT, 'src/sim/utilityReferralDemo.ts')}';
import { screenSyntheticUtilities } from '${path.join(ROOT, 'src/sim/utilitySpatialScreen.ts')}';
import { buildXrayCoverage } from '${path.join(ROOT, 'src/sim/xrayCoverage.ts')}';
import { addDemoCampaign, addDemoVisit, recordDemoOutreachResult } from '${path.join(ROOT, 'src/sim/xrayOutreachDemo.ts')}';
import { auditUrbanStructure, buildTowReceiptPrintHtml, createTowAwayCase, estimateCraneOperation, lookupImpoundedCarByPlate } from '${path.join(ROOT, 'src/sim/urbanStructures.ts')}';

function memStore() {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, v); },
  } as Storage;
}

(async () => {
  const st = memStore();
  st.setItem('shiraz_parking_wallet_v1', JSON.stringify({ balanceToman: 55000 }));
  const mig = runClientMigrations(st);
  assert.equal(mig.snapshotSaved, true);
  const bundle = await exportFullClientBackupJson(st);
  const bad = await restoreFullClientBackupJson(JSON.stringify({ ...bundle, data: { ...bundle.data, shiraz_parking_wallet_v1: '{"balanceToman":999}' } }), st);
  assert.equal(bad.ok, false);
  assert.equal(JSON.parse(st.getItem('shiraz_parking_wallet_v1')!).balanceToman, 55000);

  const net: any = {
    tenantId: 'tenant_shiraz',
    edges: {
      e_t: { id: 'e_t', name: 'زیرگذر <script>x</script>', elevation: -1, lanesForward: 2, lanesBackward: 2, closed: false },
      e_n: { id: 'e_n', name: 'بلوار عادی', elevation: 0, lanesForward: 2, lanesBackward: 2, closed: false },
    },
    nodes: {}, curbs: {},
    urbanFrictionCases: {
      g1: { id: 'g1', kind: 'alley_gate_closure', title: 'گیت', edgeId: 'e_n', active: true, peakStartHour: 0, peakEndHour: 23, encroachedWidthM: 3.5, sidewalkClearM: 0.5, gateLegality: 'unauthorized_illegal' },
    },
    smartParkingLots: {
      p1: { id: 'p1', name: 'طبقاتی', kind: 'multistory', x: 0, y: 0, totalSpaces: 100, baseOccupied: 90, baseHourlyRateToman: 20000, dynamicPricingEnabled: true, reservationEnabled: true, evChargers: 2, disabledSpots: 2 },
      pu: { id: 'pu', name: 'زیرزمینی', kind: 'underground', x: 5, y: 5, totalSpaces: 50, baseOccupied: 10, baseHourlyRateToman: 15000, dynamicPricingEnabled: false, reservationEnabled: true, evChargers: 0, disabledSpots: 1 },
    },
    parkingReservations: [],
  };

  applyCrisisMode(net, 'flash_flood');
  assert.equal(net.edges.e_t.closed, true);
  assert.equal(net.smartParkingLots.p1.baseHourlyRateToman, 0);
  assert.equal(net.smartParkingLots.pu.baseHourlyRateToman, 15000);
  assert.equal(detectActiveCrisisSnapshot(net).activeClosedByCrisis, 1);
  applyCrisisMode(net, 'normal');
  assert.equal(net.edges.e_t.closed, false);
  assert.equal(net.smartParkingLots.p1.baseHourlyRateToman, 20000);

  const wi = evaluateWhatIfScenario(net, { removeIllegalGates: true, clearClinicDoubleParking: false, expandParkingCapacityPct: 30 }, 18);
  assert.equal(net.urbanFrictionCases.g1.active, true);
  assert.ok(wi.avgSpeedFactorAfter > wi.avgSpeedFactorBefore);

  const d = buildWeeklyHotspotDigest(net, 18, 12);
  const html = buildHotspotDigestPrintHtml(d);
  assert.ok(!html.includes('<script>') && html.includes('dir="rtl"'));

  // Phase BR/CD: BOQ v4 catalog (42 items) & full map-to-BOQ auto-counting
  assert.equal(Object.keys(BOQ_UNIT_RATES).length, 42);
  const boqNet: any = {
    nodes: { n1: { id: 'n1', x: 0, y: 0 }, n2: { id: 'n2', x: 100, y: 0 } },
    edges: {
      e1: {
        id: 'e1', from: 'n1', to: 'n2', lanesForward: 2, lanesBackward: 2, median: true, speedLimit: 50,
        trafficSigns: [
          { id: 's1', stationM: 10, kind: 'stop', side: 1, enabled: true },
          { id: 's2', stationM: 20, kind: 'school_zone', side: 1, enabled: true },
          { id: 's3', stationM: 30, kind: 'tow_away', side: 1, enabled: true },
        ],
        crosswalks: [{ id: 'cw1', stationM: 50, widthM: 4, pedFlowPerHour: 120, enabled: true }],
        safetyFeatures: [{ id: 'sf1', kind: 'school_ahead_text', startM: 10, endM: 60, side: 0, enabled: true }],
        workZones: [{ id: 'wz1', startM: 20, endM: 50, anchor: 'right_curb', offsetFromAnchorM: 0, blockedWidthM: 2, taperInM: 10, taperOutM: 10, barrier: 'cones', enabled: true }],
        busLaneSegments: [{ id: 'bl1', startM: 0, endM: 50, dir: 'fwd', laneIndex: 0, hasPlasticSeparator: true, brokenGapStationsM: [15, 35], exclusive: true }],
      },
    },
  };
  const boq = estimateNetworkBoq(boqNet, { crewCount: 2, vatPct: 10, includeBaselineMarkings: true });
  const hasKind = (k: string) => boq.items.some((i) => i.kind === k);
  assert.ok(hasKind('regulatory_sign_post') && hasKind('warning_sign_post') && hasKind('crosswalk_zebra_thermo'));
  assert.ok(hasKind('traffic_cone') && hasKind('solar_flashing_beacon') && hasKind('flexible_cylinder') && hasKind('road_text_marking'));
  assert.ok(boq.wasteTotalToman > 0 && boq.vatToman > 0 && boq.annualMaintenanceTotalToman > 0);
  const bCsv = exportBoqCsv(boq);
  assert.ok(bCsv.startsWith('\\uFEFF') && bCsv.includes('TR-DL-05'));
  const bHtml = buildPrintableBoqHtml(boq, 'گزارش <script>x</script>');
  assert.ok(!bHtml.includes('<script>') && bHtml.includes('LCC'));
  const catCsv = exportBoqCatalogCsv();
  assert.ok(catCsv.includes('TR-DS-01') && catCsv.includes('TR-DL-04'));
  const imp = importBoqCatalogCsv(catCsv);
  assert.equal(imp.skippedCount, 0);

  // Phase BS: Map-placed standalone furnitureAssets auto-count in BOQ v2
  const furnNet: any = {
    nodes: { n1: { id: 'n1', x: 0, y: 0 }, n2: { id: 'n2', x: 120, y: 0 } },
    edges: {
      e1: {
        id: 'e1', from: 'n1', to: 'n2', lanesForward: 2, lanesBackward: 2, median: false, speedLimit: 60,
        furnitureAssets: [
          { id: 'f1', stationM: 20, kind: 'directional_sign_overhead', quantity: 8, side: 0, enabled: true },
          { id: 'f2', stationM: 40, kind: 'convex_mirror', quantity: 2, side: 1, enabled: true },
          { id: 'f3', stationM: 60, kind: 'cat_eyes_solar', quantity: 10, side: 0, enabled: true },
          { id: 'f4', stationM: 75, kind: 'flexible_cylinder', quantity: 6, side: 0, enabled: true },
          { id: 'f5', stationM: 90, kind: 'traffic_cone', quantity: 5, side: 1, enabled: true },
        ],
      },
    },
  };
  const furnBoq = estimateNetworkBoq(furnNet, { includeBaselineMarkings: false });
  assert.ok(furnBoq.items.some((i) => i.kind === 'directional_sign_overhead' && i.quantity === 8));
  assert.ok(furnBoq.items.some((i) => i.kind === 'convex_mirror' && i.quantity === 2));
  assert.ok(furnBoq.items.some((i) => i.kind === 'cat_eyes_solar' && i.quantity === 10));
  assert.ok(furnBoq.items.some((i) => i.kind === 'flexible_cylinder' && i.quantity === 6));
  assert.ok(furnBoq.items.some((i) => i.kind === 'traffic_cone' && i.quantity === 5));
  assert.ok(boq.items.some((i) => i.kind === 'tow_away_sign_post' && i.quantity === 1));

  // Phase BT: Urban structures audit, crane logistics & tow-away impound workflow
  const ovpAudit = auditUrbanStructure({
    id: 'o1', kind: 'ped_overpass', title: 'پل نمونه', edgeId: 'e1', areaM2: 100, clearanceM: 5.0, weightTon: 40,
    hasEscalator: true, escalatorOperational: false, monthlyAdRevenueToman: 90e6, monthlyPowerMaintToman: 20e6, installCostToman: 4200e6,
  });
  assert.equal(ovpAudit.pedestrianBypassRisk, 'high');
  assert.ok(ovpAudit.warnings.length >= 2 && ovpAudit.paybackYears === 5);

  const ledAudit = auditUrbanStructure({
    id: 'l1', kind: 'urban_led_wall', title: 'تلویزیون شهری', edgeId: 'e1', areaM2: 30, clearanceM: 6.5, weightTon: 5,
    nightBrightnessPct: 65, distanceToSignalM: 25, monthlyAdRevenueToman: 200e6, monthlyPowerMaintToman: 30e6, installCostToman: 2040e6,
  });
  assert.ok(ledAudit.warnings.some((w) => w.includes('billboard_block')) && ledAudit.warnings.some((w) => w.includes('Glare')));

  const craneNet: any = { edges: { e_low: { id: 'e_low', name: 'زیرگذر کوتاه', clearanceM: 4.1 } } };
  const cPlan = estimateCraneOperation(craneNet, { loadWeightTon: 30, liftRadiusM: 12, liftHeightM: 12, transportHeightM: 4.6, nightShifts: 2, escortVehicles: 1, edgeId: 'e_low' });
  assert.equal(cPlan.recommendedCraneTons, 100);
  assert.equal(cPlan.clearanceConflicts.length, 1);

  const noSignRes = createTowAwayCase({ edges: { e_plain: { id: 'e_plain', name: 'معبر ساده', trafficSigns: [] } }, smartParkingLots: {} } as any, {
    plate: '11الف111-63', edgeId: 'e_plain', reason: 'no_stopping_tow_zone', photoEvidenceAttached: true,
  });
  assert.equal(noSignRes.ok, false);

  const noPhotoRes = createTowAwayCase({ edges: { e_tow: { id: 'e_tow', name: 'خیابان زند', trafficSigns: [{ id: 't1', stationM: 5, kind: 'tow_away', side: 1, enabled: true }] } }, smartParkingLots: {} } as any, {
    plate: '11الف111-63', edgeId: 'e_tow', reason: 'no_stopping_tow_zone', photoEvidenceAttached: false,
  });
  assert.equal(noPhotoRes.ok, false);

  const towNet: any = { edges: { e_tow: { id: 'e_tow', name: 'زند <script>x</script>', trafficSigns: [{ id: 't1', stationM: 5, kind: 'tow_away', side: 1, enabled: true }] } }, smartParkingLots: {} };
  const towFull = createTowAwayCase(towNet, { plate: '62ب314-63', edgeId: 'e_tow', reason: 'no_stopping_tow_zone', photoEvidenceAttached: true, distanceKm: 4 });
  const towDrop = createTowAwayCase(towNet, { plate: '62ب314-63', edgeId: 'e_tow', reason: 'no_stopping_tow_zone', photoEvidenceAttached: true, distanceKm: 4, ownerArrivedBeforeDeparture: true });
  assert.ok(towFull.ok && towDrop.ok && towDrop.record.storageFeeToman === 0 && towDrop.record.towFeeToman < towFull.record.towFeeToman);
  assert.equal(lookupImpoundedCarByPlate([towFull.record], '62ب314').length, 1);
  assert.ok(!buildTowReceiptPrintHtml(towFull.record).includes('<script>'));

  // Phase BV: Map-placed urbanStructures auto-count into BOQ v3
  const stNet: any = {
    nodes: { n1: { id: 'n1', x: 0, y: 0 }, n2: { id: 'n2', x: 100, y: 0 } },
    edges: { e1: { id: 'e1', from: 'n1', to: 'n2', lanesForward: 2, lanesBackward: 2, median: false, speedLimit: 50 } },
    urbanStructures: [
      { id: 'u1', kind: 'ped_overpass', title: 'پل عابر', edgeId: 'e1', areaM2: 70, clearanceM: 5.8, weightTon: 35, hasEscalator: true, escalatorOperational: true, monthlyAdRevenueToman: 90e6, monthlyPowerMaintToman: 20e6, installCostToman: 4000e6 },
      { id: 'u2', kind: 'billboard', title: 'بیلبورد', edgeId: 'e1', areaM2: 24, clearanceM: 6, weightTon: 4, monthlyAdRevenueToman: 50e6, monthlyPowerMaintToman: 5e6, installCostToman: 700e6 },
      { id: 'u3', kind: 'urban_led_wall', title: 'LED', edgeId: 'e1', areaM2: 18, clearanceM: 6.2, weightTon: 3, nightBrightnessPct: 30, monthlyAdRevenueToman: 120e6, monthlyPowerMaintToman: 20e6, installCostToman: 1800e6 },
      { id: 'u4', kind: 'vms_sign', title: 'VMS', edgeId: 'e1', areaM2: 10, clearanceM: 6.2, weightTon: 2, monthlyAdRevenueToman: 0, monthlyPowerMaintToman: 5e6, installCostToman: 500e6 },
    ],
  };
  const stBoq = estimateNetworkBoq(stNet, { includeBaselineMarkings: false });
  for (const k of ['ped_overpass_steel', 'overpass_escalator', 'billboard_structure', 'urban_led_wall', 'vms_traffic_sign']) {
    assert.ok(stBoq.items.some((i) => i.kind === k), 'Missing BOQ item for urbanStructure: ' + k);
  }

  // Phase BY: Jalali calendar, recurrence engine & 7 scheduled event archetypes
  assert.equal(isJalaliLeapYear(1403), true);
  assert.equal(isJalaliLeapYear(1404), false);
  const gSample = new Date(2026, 2, 21); // 1 Farvardin 1405
  const jRound = gregorianToJalali(gSample);
  assert.deepEqual(jRound, { jy: 1405, jm: 1, jd: 1 });
  const gBack = jalaliToGregorian(jRound);
  assert.equal(gBack.getFullYear(), 2026);
  assert.equal(gBack.getMonth(), 2);
  assert.equal(gBack.getDate(), 21);

  const nowruz = buildEventPreset('seasonal_override', ['e1', 'e2'], { jy: 1405, jm: 1, jd: 1 });
  assert.equal(doesEventOccurOnJalaliDate(nowruz.schedule, { jy: 1405, jm: 12, jd: 28 }), true);
  assert.equal(doesEventOccurOnJalaliDate(nowruz.schedule, { jy: 1406, jm: 1, jd: 10 }), true);
  assert.equal(doesEventOccurOnJalaliDate(nowruz.schedule, { jy: 1405, jm: 6, jd: 15 }), false);

  const friday = buildEventPreset('directional_plan', ['e_musalla'], { jy: 1405, jm: 1, jd: 1 });
  const upcomingFridays = listUpcomingOccurrences(friday.schedule, new Date(2026, 2, 21), 21, 3);
  assert.equal(upcomingFridays.length, 3);
  const friGreg = jalaliToGregorian(upcomingFridays[0]);
  const friIngress = evaluateEventAtDate(friday, new Date(friGreg.getFullYear(), friGreg.getMonth(), friGreg.getDate(), 10, 30));
  assert.equal(friIngress.directionMode, 'ingress');
  const friEgress = evaluateEventAtDate(friday, new Date(friGreg.getFullYear(), friGreg.getMonth(), friGreg.getDate(), 13, 15));
  assert.equal(friEgress.directionMode, 'egress_reverse');

  const muharram = buildEventPreset('moving_procession', ['e1', 'e2', 'e3', 'e4'], { jy: 1405, jm: 4, jd: 10 });
  muharram.edgeIds = ['e1', 'e2', 'e3', 'e4'];
  const mDay = jalaliToGregorian({ jy: 1405, jm: 4, jd: 10 });
  const mEarly = evaluateEventAtDate(muharram, new Date(mDay.getFullYear(), mDay.getMonth(), mDay.getDate(), 19, 45));
  const mLate = evaluateEventAtDate(muharram, new Date(mDay.getFullYear(), mDay.getMonth(), mDay.getDate(), 22, 10));
  assert.ok(mEarly.activeEdgeIds.includes('e1') && !mEarly.activeEdgeIds.includes('e4'));
  assert.ok(mLate.activeEdgeIds.includes('e4') && !mLate.activeEdgeIds.includes('e1'));

  const market = buildEventPreset('static_road_closure', ['e1'], { jy: 1405, jm: 4, jd: 10 });
  market.schedule.mode = 'once';
  market.schedule.exceptionDates = [formatJalaliKey({ jy: 1405, jm: 4, jd: 10 })];
  assert.equal(doesEventOccurOnJalaliDate(market.schedule, { jy: 1405, jm: 4, jd: 10 }), false);

  const badCorridor = { ...market, emergencyCorridorM: 2.5, schedule: { ...market.schedule, exceptionDates: [] } };
  const conf = checkScheduledEventConflicts(badCorridor, [badCorridor, muharram], new Set(['e1']), new Set(['e1']));
  assert.equal(conf.severity, 'critical');
  assert.ok(conf.issues.length >= 3);

  // Phase BZ: Team ACL, classification ceiling, PII redaction, k-anonymity & Jalali subscription quotes
  const teams = seedDefaultTeams('tenant_shiraz');
  const engTeam = teams.find((t) => t.id === 'team_engineering');
  const polTeam = teams.find((t) => t.id === 'team_police');
  const dist3 = teams.find((t) => t.id === 'team_district3');
  assert.equal(evaluateTeamAccess(engTeam, { ownerTeamId: 'team_police', classification: 'secret_pii', visibility: 'private_team' }, []).allowed, false);
  assert.equal(evaluateTeamAccess(polTeam, { ownerTeamId: 'team_police', classification: 'secret_pii', visibility: 'private_team' }, []).allowed, true);
  assert.equal(evaluateTeamAccess(dist3, { ownerTeamId: 'team_engineering', classification: 'internal_shared', visibility: 'org_published', district: 5 }, []).allowed, false);
  assert.equal(evaluateTeamAccess(dist3, { ownerTeamId: 'team_engineering', classification: 'internal_shared', visibility: 'org_published', district: 3 }, []).allowed, true);
  const expShare = {
    id: 'sh1', resourceId: 'r1', resourceType: 'scenario', resourceTitle: 'طرح تست',
    ownerTeamId: 'team_engineering', targetTeamId: 'team_police', classification: 'internal_shared',
    permission: 'comment', redactPii: true, expiresAtJalali: { jy: 1405, jm: 1, jd: 1 }, createdAtIso: '',
  };
  assert.equal(evaluateTeamAccess(polTeam, { ownerTeamId: 'team_engineering', classification: 'internal_shared', visibility: 'private_team' }, [expShare], new Date(2026, 2, 20)).allowed, true);
  assert.equal(evaluateTeamAccess(polTeam, { ownerTeamId: 'team_engineering', classification: 'internal_shared', visibility: 'private_team' }, [expShare], new Date(2026, 3, 10)).allowed, false);
  assert.ok(!redactPlateAndPhone('تماس 09171234567 پلاک 62ب314-63', 'masked_pii').includes('09171234567'));
  assert.equal(suppressSmallCounts(3, 5), '<k');
  assert.equal(suppressSmallCounts(8, 5), 8);

  // Jalali leap-year safe month addition (30 Esfand 1403 -> 29 Esfand 1404)
  assert.deepEqual(addJalaliMonths({ jy: 1403, jm: 12, jd: 30 }, 12), { jy: 1404, jm: 12, jd: 29 });
  const subAnnual = computeJalaliSubscriptionQuote({ cycle: 'annual_jalali', scope: 'team_group', seats: 12, startJalali: { jy: 1405, jm: 1, jd: 1 } });
  assert.equal(subAnnual.volumeDiscountPct, 12);
  assert.equal(subAnnual.annualDiscountPct, 18);
  assert.equal(subAnnual.graceDays, 14);
  assert.ok(subAnnual.totalToman > subAnnual.subtotalToman);

  // Phase CA: Emergency override snapshot/detour/extend/staged-reopen/atomic-rollback & work-zone estimator
  const emgNet: any = {
    nodes: { n1: { id: 'n1', x: 0, y: 0 }, n2: { id: 'n2', x: 100, y: 0 }, n3: { id: 'n3', x: 100, y: 100 } },
    edges: {
      e1: { id: 'e1', fromNodeId: 'n1', toNodeId: 'n2', cx: 50, cy: 0, closed: false, lanesForward: 2, lanesBackward: 2, speedLimit: 50 },
      e2: { id: 'e2', fromNodeId: 'n2', toNodeId: 'n3', cx: 100, cy: 50, closed: false, lanesForward: 2, lanesBackward: 2, speedLimit: 60 },
    },
    scheduledEvents: [market],
  };
  const emgRec = applyEmergencyOverride(emgNet, {
    kind: 'security_assembly',
    title: 'جزئیات حساس انتظامی',
    closedEdgeIds: ['e1'],
    durationHours: 2,
  });
  assert.equal(emgNet.edges.e1.closed, true);
  assert.ok(emgRec.detourEdgeIds.includes('e2'));
  assert.ok(emgRec.suspendedEventIds.includes(market.id));
  assert.ok(!formatEmergencyVmsMessage(emgRec).includes('جزئیات حساس'));
  assert.ok(extendEmergencyOverride(emgNet, emgRec.id, 3) !== null);
  assert.equal(stageReopenEmergencyOverride(emgNet, emgRec.id), true);
  assert.equal(emgNet.edges.e1.closed, false);
  assert.equal(emgNet.edges.e1.speedLimit, 30);
  const revOut = revertEmergencyOverride(emgNet, emgRec.id);
  assert.equal(revOut.ok, true);
  assert.equal(emgNet.edges.e1.closed, false);
  assert.equal(emgNet.edges.e1.speedLimit, 50);

  const wzEst = estimateWorkZoneEquipment({
    taskKind: 'excavation_trench',
    lengthM: 60,
    widthM: 3.5,
    approachSpeedKmh: 60,
    durationDays: 3,
    isNightWork: true,
  });
  assert.ok(wzEst.taperLengthM > 70 && wzEst.newJerseyBarriers >= 60 && wzEst.trafficCones > 20 && wzEst.restorationAsphaltTons > 0);
  assert.ok(wzEst.estimatedCostToman > 10_000_000);

  // Phase CB: XSS-safe permit HTML & confidential live navigator sanitizer
  const permitHtml = buildWorkZonePermitPrintHtml(wzEst, { streetName: '<script>alert(1)</script>بلوار' });
  assert.ok(!permitHtml.includes('<script>alert(1)</script>'));
  const redLive = sanitizePublicNavEvent({
    id: 'l1', rev: 1, kind: 'emergency_applied', edgeIds: ['e1'],
    message: 'راز امنیتی', confidential: true, priority: 'P0', atIso: '',
  });
  assert.ok(!redLive.message.includes('راز امنیتی'));

  // Phase CC: Fast heading-aware auto-reroute & live closure intersection guard
  assert.equal(evaluateFastReroute({ driftM: 90, gpsAccuracyM: 85, speedKmh: 40, prevOffRouteTicks: 0, msSinceLastReroute: 5000 }).shouldReroute, false);
  assert.equal(evaluateFastReroute({ driftM: 65, gpsAccuracyM: 12, speedKmh: 45, prevOffRouteTicks: 0, msSinceLastReroute: 3000 }).reason, 'large_drift');
  const tick1 = evaluateFastReroute({ driftM: 42, gpsAccuracyM: 10, speedKmh: 45, prevOffRouteTicks: 0, msSinceLastReroute: 5000 });
  assert.equal(tick1.shouldReroute, false);
  assert.equal(tick1.nextOffRouteTicks, 1);
  const tick2 = evaluateFastReroute({ driftM: 42, gpsAccuracyM: 10, speedKmh: 45, prevOffRouteTicks: tick1.nextOffRouteTicks, msSinceLastReroute: 5000 });
  assert.equal(tick2.shouldReroute, true);
  assert.equal(tick2.reason, 'sustained_drift');
  assert.equal(evaluateFastReroute({ driftM: 22, gpsAccuracyM: 10, speedKmh: 35, driverHeadingDeg: 180, routeHeadingDeg: 10, prevOffRouteTicks: 0, msSinceLastReroute: 5000 }).reason, 'wrong_heading');
  assert.equal(doesLiveEventBlockRoute(['e1', 'e2', 'e3'], 'emergency_applied', ['e2']), true);
  assert.equal(doesLiveEventBlockRoute(['e1', 'e2'], 'parking_updated', ['e2']), false);

  // Phase CD: Parametric material catalog + spacing BOQ + EN 124 drainage designer + SVG XSS safety
  const ltCmp = compareMaterialVariants('lighting_pole', 90, { bothSides: true });
  assert.equal(ltCmp.length, 2);
  const ltEst = computeMaterialVariantEstimate('lt_oct_9m_led', 90, { bothSides: true });
  assert.ok(ltEst !== null && ltEst.qty.netCount === 8 && ltEst.qty.concreteFootingM3 > 0);
  const drSpec: any = {
    id: 'dr1', edgeId: 'e1', label: 'کانال <script>alert(9)</script>بلوار', startM: 0, endM: 60,
    side: 'both', innerWidthMm: 300, innerDepthMm: 350, slopePct: 0.8, loadClass: 'C250',
    grateMaterial: 'ductile_iron', bodyMaterial: 'polymer_concrete', catchBasinIntervalM: 25,
    slotWidthMm: 12, lockedBoltAntiTheft: false, catchmentWidthM: 8, enabled: true,
  };
  const drHyd = evaluateDrainageHydraulics(drSpec, 55, 'arterial');
  assert.ok(drHyd.capacityLs > 50 && drHyd.warnings.some((w: string) => w.includes('EN 124')));
  assert.ok(drHyd.warnings.some((w: string) => w.includes('ضدسرقت')));
  const drBoq = estimateDrainageChannelBoq(drSpec);
  assert.equal(drBoq.totalLengthM, 120);
  assert.ok(drBoq.capexTotalToman > 100_000_000);
  const drSvg = buildDrainageCrossSectionSvg(drSpec, drHyd);
  assert.ok(!drSvg.includes('<script>alert(9)</script>'));
  const drHtml = buildDrainagePrintHtml(drSpec, drHyd, drBoq);
  assert.ok(!drHtml.includes('<script>alert(9)</script>'));
  const drNet: any = { ...boqNet, drainageChannels: [drSpec] };
  const boqV4 = estimateNetworkBoq(drNet, { includeBaselineMarkings: false });
  assert.ok(boqV4.items.some((i) => i.kind === 'drainage_channel_body' && i.quantity === 120));
  assert.ok(boqV4.items.some((i) => i.kind === 'drainage_grate_panel' && i.quantity === 126));

  // Phase CE: Owner-isolated inter-agency permit workflow, budget/tender, treasury verification & anti-collusion guards
  const pc1 = buildCitizenSewerPermitCase({ id: 'sew1', edgeId: 'e1', district: 3 });
  assert.equal(verifyCaseAuditChain(pc1).ok, true);
  // Strict owner isolation + masked applicant PII + independent per-agency fee ledger
  const vOwner = readPermitCaseForAgency(pc1, 'water_wastewater');
  const vMun = readPermitCaseForAgency(pc1, 'municipality');
  assert.ok(vOwner.ownerPrivate !== null && vOwner.ownLedger.length === 1);
  assert.equal(vMun.ownerPrivate, null);
  assert.equal(vMun.ownLedger.length, 2);
  assert.ok(vMun.applicant !== null && !vMun.applicant.phone.includes('09171234567'));
  // Atomic budget reservation & deficit block
  assert.equal(reserveBudgetLine(pc1.ownerPrivate.budgetLines[0], 100_000_000).ok, true);
  assert.equal(reserveBudgetLine(pc1.ownerPrivate.budgetLines[0], 900_000_000).ok, false);
  // 3-envelope tender awarding restricted to owner & honors minTechnicalScore (b2=62 disqualified even though cheapest)
  assert.equal(awardThreeEnvelopeTender(pc1, pc1.ownerPrivate.tenders[0].id, 'municipality', 'm1').ok, false);
  const aw = awardThreeEnvelopeTender(pc1, pc1.ownerPrivate.tenders[0].id, 'water_wastewater', 'wf_chair');
  assert.equal(aw.ok, true);
  assert.equal(aw.winner?.contractorId, 'c_pars');
  // Fee gate stops step approval before webhook match
  assert.equal(advanceReferralStep(pc1, 's1_water', 'approved', 'water_wastewater', 'wf_mgr').ok, false);
  const gRefs = new Set<string>();
  const gRHashes = new Set<string>();
  // Block Four-Eyes self-verification
  assert.equal(verifyAgencyFeePayment(pc1, 'water_wastewater', 'fee_wf_sew1', {
    treasuryRef: 'T1', bankWebhookStatus: 'matched', paidAmountToman: 24_000_000, receiptSha256: deterministicHex64('r1'),
    verifiedByActorId: 'wf_clerk_1', verifiedAtIso: new Date().toISOString(), gatewayChannel: 'shaparak_gov',
  }, gRefs, gRHashes).ok, false);
  // Valid payment verification clears s1_water -> s2_mun
  assert.equal(verifyAgencyFeePayment(pc1, 'water_wastewater', 'fee_wf_sew1', {
    treasuryRef: 'T1', bankWebhookStatus: 'matched', paidAmountToman: 24_000_000, receiptSha256: deterministicHex64('r1'),
    verifiedByActorId: 'treasury_sys', verifiedAtIso: new Date().toISOString(), gatewayChannel: 'shaparak_gov',
  }, gRefs, gRHashes).ok, true);
  assert.equal(advanceReferralStep(pc1, 's1_water', 'approved', 'water_wastewater', 'wf_mgr').ok, true);
  // Duplicate treasuryRef blocked globally
  assert.equal(verifyAgencyFeePayment(pc1, 'municipality', 'fee_mun_sew1', {
    treasuryRef: 'T1', bankWebhookStatus: 'matched', paidAmountToman: 18_500_000, receiptSha256: deterministicHex64('r2'),
    verifiedByActorId: 'treasury_sys', verifiedAtIso: new Date().toISOString(), gatewayChannel: 'shaparak_gov',
  }, gRefs, gRHashes).ok, false);
  assert.equal(verifyAgencyFeePayment(pc1, 'municipality', 'fee_mun_sew1', {
    treasuryRef: 'T2', bankWebhookStatus: 'matched', paidAmountToman: 18_500_000, receiptSha256: deterministicHex64('r2'),
    verifiedByActorId: 'treasury_sys', verifiedAtIso: new Date().toISOString(), gatewayChannel: 'shaparak_gov',
  }, gRefs, gRHashes).ok, true);
  assert.equal(verifyAgencyFeePayment(pc1, 'municipality', 'dep_mun_sew1', {
    treasuryRef: 'T3', bankWebhookStatus: 'matched', paidAmountToman: 15_000_000, receiptSha256: deterministicHex64('r3'),
    verifiedByActorId: 'treasury_sys', verifiedAtIso: new Date().toISOString(), gatewayChannel: 'shaparak_gov',
  }, gRefs, gRHashes).ok, true);
  assert.equal(advanceReferralStep(pc1, 's2_mun', 'approved', 'municipality', 'mun_d3').ok, true);
  assert.equal(advanceReferralStep(pc1, 's3_gas', 'approved', 'gas_utility', 'gas_1').ok, true);
  assert.equal(advanceReferralStep(pc1, 's3_power', 'approved_conditional', 'power_utility', 'pwr_1').ok, true);
  assert.equal(advanceReferralStep(pc1, 's4_police', 'approved', 'traffic_police', 'pol_1').ok, true);
  // Anti-collusion restoration gate blocks incomplete submission
  assert.equal(evaluateRestorationApprovalGuard(pc1, new Set()).ok, false);
  const excFin = Date.now() - 30 * 60_000;
  pc1.restoration.excavationFinishedAtIso = new Date(excFin).toISOString();
  const insRes = assignBlindRestorationInspector(pc1, [
    { actorId: 'ins_d1', district: 1, agencyId: 'municipality' },
    { actorId: 'ins_d3', district: 3, agencyId: 'municipality' },
  ], ['wf_clerk_1']);
  assert.equal(insRes.district, 1); // Always cross-district when available
  pc1.restoration.evidence = (['before', 'during_backfill', 'after_asphalt'] as const).map((ph, i) => ({
    id: 'p' + i, phase: ph, sha256: deterministicHex64('ph_' + ph), gpsDistanceM: 10,
    capturedAtIso: new Date(excFin + (i + 1) * 5 * 60_000).toISOString(), uploadedByActorId: 'ins_d1',
  }));
  pc1.restoration.checklist = { compactionTestPassed: true, asphaltThicknessOk: true, flushLevelOk: true, sawCutSealed: true, debrisCleared: true };
  pc1.restoration.inspectorSignedAtIso = new Date(excFin + 20 * 60_000).toISOString();
  pc1.restoration.supervisorActorId = 'ins_d1'; // Same actor must fail!
  pc1.restoration.supervisorSignedAtIso = new Date(excFin + 25 * 60_000).toISOString();
  assert.equal(evaluateRestorationApprovalGuard(pc1, new Set()).ok, false);
  pc1.restoration.supervisorActorId = 'sup_senior';
  if (pc1.restoration.requiresIndependentAudit) {
    pc1.restoration.independentAuditorActorId = 'auditor_9';
    pc1.restoration.auditorSignedAtIso = new Date(excFin + 28 * 60_000).toISOString();
  }
  assert.equal(advanceReferralStep(pc1, 's5_restore', 'approved', 'municipality', 'sup_senior').ok, true);
  assert.equal(pc1.status, 'closed');
  assert.equal(pc1.agencyLedgers.municipality?.[1].status, 'deposit_released');
  assert.equal(verifyCaseAuditChain(pc1).ok, true);
  // Dig Once & XSS/CSV safety
  const pcA = buildCitizenSewerPermitCase({ id: 'da', edgeId: 'e9', district: 3 });
  const pcB = buildCitizenSewerPermitCase({ id: 'db', edgeId: 'e9', district: 3 });
  pcB.ownerAgencyId = 'gas_utility';
  assert.equal(detectDigOnceConflicts([pcA, pcB]).length, 1);
  pcA.title = '=cmd|<script>alert(1)</script>';
  assert.ok(!buildPermitCertificatePrintHtml(pcA, 'municipality').includes('<script>alert(1)</script>'));
  assert.ok(exportPermitCasesCsv([pcA], 'municipality').includes("'=cmd|"));

  // Phase CF: Civil project WBS, CPM critical path, EVM (SPI/CPI/EAC), S-Curve SVG XSS safety & closure calendar export
  const civProj = buildUrbanRoadRehabProject(['e1', 'e2']);
  const cpm = computeCpmSchedule(civProj);
  assert.equal(cpm.hasCycle, false);
  assert.equal(cpm.totalDurationDays, 24); // t1(3)+t2(2)+t3(8)+t5(6)+t6(3)+t7(2) = 24
  assert.ok(cpm.criticalPathIds.includes('t3') && !cpm.criticalPathIds.includes('t4'));
  assert.ok(cpm.peakResources.workers >= 20 && cpm.peakResources.dumpTrucks >= 4);
  const evm = computeEarnedValueAndSCurve(civProj, cpm, 10);
  assert.ok(evm.bacToman === 1_600_000_000 && evm.spi > 0 && evm.cpi > 0 && evm.sCurve.length >= 5);
  const closures = buildClosuresFromWbs(cpm, civProj.title);
  assert.ok(closures.length === 4);
  const civProjXss = { ...civProj, title: '<script>alert(7)</script>پروژه' };
  assert.ok(!buildCivilReportPrintHtml(civProjXss, cpm, evm).includes('<script>alert(7)</script>'));
  assert.ok(buildSCurveSvg(evm, cpm.totalDurationDays).includes('polyline'));
  assert.ok(exportWbsCsv(civProj, cpm).includes('بحرانی'));

  // Phase CG: Highway Amenities Strip projection + Safety-Gated Geo-Ads (5 hard gates) + Quote + Share Links
  const pts = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 3000, y: 0 }];
  assert.equal(isIntercityRoute(12_500), true);
  assert.equal(isIntercityRoute(2_500), false);
  const demoAm = buildDemoShirazHighwayAmenities(pts);
  const projAm = projectHighwayAmenities(pts, demoAm, { maxLateralM: 400, progressedM: 100 });
  assert.ok(projAm.length >= 4 && projAm[0].distanceAheadM < projAm[projAm.length - 1].distanceAheadM);
  const farAm = [{ id: 'far', kind: 'fuel' as const, name: 'دور', x: 1000, y: 900, open24h: true, rating: 4, corridorName: '' }];
  assert.equal(projectHighwayAmenities(pts, farAm, { maxLateralM: 400 }).length, 0);
  // Ads hard safety gates
  const baseAd = { speedKmh: 0, stoppedDwellMs: 4000, currentlyVisible: false, nextManeuverDistM: 300, hasActiveHazard: false, hasEmergencyP0P1: false, msSinceLastAd: 200_000, adsShownInTrip: 1, userDismissed: false };
  assert.equal(evaluateAdEligibility(baseAd).allowed, true);
  assert.equal(evaluateAdEligibility({ ...baseAd, speedKmh: 15 }).allowed, false);
  assert.equal(evaluateAdEligibility({ ...baseAd, currentlyVisible: true, speedKmh: 14 }).fadeOutMs < 300, true);
  assert.equal(evaluateAdEligibility({ ...baseAd, stoppedDwellMs: 1500 }).allowed, false);
  assert.equal(evaluateAdEligibility({ ...baseAd, nextManeuverDistM: 120 }).allowed, false);
  assert.equal(evaluateAdEligibility({ ...baseAd, hasEmergencyP0P1: true }).allowed, false);
  assert.equal(evaluateAdEligibility({ ...baseAd, msSinceLastAd: 60_000 }).allowed, false);
  assert.equal(evaluateAdEligibility({ ...baseAd, adsShownInTrip: 4 }).allowed, false);
  const adQuote = computeAdCampaignQuote({ billingModel: 'CPM', rateToman: 40_000, bundleWithLedBillboard: true }, 10_000);
  assert.equal(adQuote.netToman, 340_000);
  assert.ok(buildShareLinks('تست', 29.6, 52.5).snappUrl.includes('dest_lat=29.60000'));

  // Phase CH: Property dossiers, encroachment escalation ladder, Article 100 3-member ruling, regional zoning revenue & clearance gate
  const prop = buildSamplePropertyDossier('e1');
  const h1 = deterministicHex64('ev_1');
  const h2 = deterministicHex64('ev_2');
  const hDoor = deterministicHex64('door_qr');
  // GPS > 25m blocked
  assert.equal(recordEncroachmentPatrol(prop, { description: 'سدمعبر', inspectorActorId: 'p1', inspectorDistrict: 3, evidenceHashes: [h1, h2], gpsDistanceM: 35, smsTrackingCode: 'S1', doorQrPhotoSha256: hDoor, recipientStatus: 'signed' }).ok, false);
  // Repeat escalation: 1=warning_1, 2=warning_2 + referred receivable, 3=seizure_report
  const e1 = recordEncroachmentPatrol(prop, { description: 'سدمعبر ۱', inspectorActorId: 'p1', inspectorDistrict: 3, evidenceHashes: [h1, h2], gpsDistanceM: 8, smsTrackingCode: 'S1', doorQrPhotoSha256: hDoor, recipientStatus: 'signed' });
  const e2 = recordEncroachmentPatrol(prop, { description: 'سدمعبر ۲', inspectorActorId: 'p1', inspectorDistrict: 3, evidenceHashes: [h1, h2], gpsDistanceM: 8, smsTrackingCode: 'S2', doorQrPhotoSha256: hDoor, recipientStatus: 'refused_with_witness', witnessActorId: 'w2' });
  const e3 = recordEncroachmentPatrol(prop, { description: 'سدمعبر ۳', inspectorActorId: 'p1', inspectorDistrict: 3, evidenceHashes: [h1, h2], gpsDistanceM: 8, smsTrackingCode: 'S3', doorQrPhotoSha256: hDoor, recipientStatus: 'signed' });
  assert.equal(e1.violation?.stage, 'warning_1');
  assert.equal(e2.violation?.stage, 'warning_2');
  assert.ok(e2.receivable !== undefined && e2.receivable.status === 'referred');
  assert.equal(e3.violation?.stage, 'seizure_report');
  // Clearance blocked by open seizure + unpaid receivables
  assert.equal(evaluatePropertyClearanceGate(prop).cleared, false);
  // Surprise construction inspection -> stop-work & Article 100 referral
  const conRes = recordConstructionInspection(prop, { description: 'طبقه اضافه', extraAreaM2: 40, floorLevel: 4, phase: 'structure', inspectorActorId: 'ins_c', inspectorDistrict: 1, evidenceHashes: [h1, h2], gpsDistanceM: 10, smsTrackingCode: 'C1', doorQrPhotoSha256: hDoor });
  assert.ok(conRes.ok && conRes.article100 !== undefined);
  // Article 100 requires 3 distinct members & forbids inspector self-ruling
  assert.equal(issueArticle100Ruling(prop, conRes.article100!.id, 'fine', ['m1', 'm2'], 'clerk').ok, false);
  assert.equal(issueArticle100Ruling(prop, conRes.article100!.id, 'fine', ['ins_c', 'm2', 'm3'], 'clerk').ok, false);
  const a100Rule = issueArticle100Ruling(prop, conRes.article100!.id, 'fine', ['j1', 'i2', 'c3'], 'clerk');
  assert.ok(a100Rule.ok && a100Rule.receivable !== undefined);
  // Regional zoning tariff scales Z1 > Z5
  assert.ok(computeRegionalFeeBreakdown({ zoneCode: 'Z1', usageKind: 'commercial', feeKind: 'article_100_fine', areaM2: 30 }).principalToman > computeRegionalFeeBreakdown({ zoneCode: 'Z5', usageKind: 'residential', feeKind: 'article_100_fine', areaM2: 30 }).principalToman);
  // Installment plan enforces >= 25% down payment
  assert.equal(createInstallmentPlan(prop, a100Rule.receivable!.id, 6, 100, { jy: 1405, jm: 10, jd: 1 }, 'rev1').ok, false);
  assert.equal(createInstallmentPlan(prop, a100Rule.receivable!.id, 6, Math.round(a100Rule.receivable!.principalToman * 0.3), { jy: 1405, jm: 10, jd: 1 }, 'rev1').ok, true);
  // Verified collection (Four-Eyes + webhook) & dashboard KPIs
  const revRefs = new Set<string>();
  const revHashes = new Set<string>();
  assert.equal(verifyReceivablePayment(prop, a100Rule.receivable!.id, { amountToman: 1_000_000, treasuryRef: 'RV1', receiptSha256: deterministicHex64('rv1'), bankWebhookStatus: 'matched', verifiedByActorId: 'clerk' }, revRefs, revHashes).ok, false);
  assert.equal(verifyReceivablePayment(prop, a100Rule.receivable!.id, { amountToman: 1_000_000, treasuryRef: 'RV1', receiptSha256: deterministicHex64('rv1'), bankWebhookStatus: 'matched', verifiedByActorId: 'webhook_sys' }, revRefs, revHashes).ok, true);
  assert.ok(evaluateRevenueDashboard([prop]).collectedToman === 1_000_000);
  assert.equal(verifyDossierAuditChain(prop).ok, true);
  // XSS & CSV formula safety
  prop.violations[0].description = '<script>alert(5)</script>=cmd|';
  assert.ok(!buildPropertyDossierPrintHtml(prop, true).includes('<script>alert(5)</script>'));
  assert.ok(exportRevenueDebtCsv([prop]).includes('Z2'));

  // Phase CI: Fire dispatch, traffic-aware station selection, hydrants, safe EVP state machine & blind X-Ray nav
  const fDemo = buildDemoFireScenario(['e1', 'e2', 'e3']);
  assert.equal(evaluateFireConfirmation({ reporterIds: ['u1'], hasPhotoEvidence: false, dispatcherConfirmed: false }), 'preliminary');
  assert.equal(evaluateFireConfirmation({ reporterIds: ['u1', 'u2'], hasPhotoEvidence: false, dispatcherConfirmed: false }), 'confirmed_p0');
  const fPick = selectBestFireStation(fDemo.stations, { kind: 'highrise_fire', x: 110, y: 120 });
  assert.equal(fPick.primary?.station.id, 'st_102'); // Has ladder capability despite being farther!
  const hyd = findNearestHealthyHydrants(fDemo.hydrants, 260, 160, 2);
  assert.equal(hyd.length, 2);
  assert.ok(hyd.every((h) => h.status === 'healthy') && Boolean(hyd[0].warning));
  // Safe EVP: normal -> yellow_clear(3s) -> all_red_clear(2s) -> preempt_green -> rollback_sync -> normal (restores savedPhaseIndex)
  let evpS = createEvpController('n1', 1);
  evpS = stepEvpSignal(evpS, { dtSec: 1, requestActive: true, distanceToNodeM: 180, vehiclePassedNode: false, targetFirePhaseIndex: 3 });
  assert.equal(evpS.state, 'yellow_clear');
  evpS = stepEvpSignal(evpS, { dtSec: 3, requestActive: true, distanceToNodeM: 140, vehiclePassedNode: false, targetFirePhaseIndex: 3 });
  assert.equal(evpS.state, 'all_red_clear');
  evpS = stepEvpSignal(evpS, { dtSec: 2, requestActive: true, distanceToNodeM: 110, vehiclePassedNode: false, targetFirePhaseIndex: 3 });
  assert.equal(evpS.state, 'preempt_green');
  assert.equal(evpS.currentPhaseIndex, 3);
  evpS = stepEvpSignal(evpS, { dtSec: 1, requestActive: true, distanceToNodeM: 25, vehiclePassedNode: true, targetFirePhaseIndex: 3 });
  assert.equal(evpS.state, 'rollback_sync');
  assert.equal(evpS.lastRollbackReason, 'vehicle_passed');
  evpS = stepEvpSignal(evpS, { dtSec: 2, requestActive: true, distanceToNodeM: 50, vehiclePassedNode: true, targetFirePhaseIndex: 3 });
  assert.equal(evpS.state, 'normal');
  assert.equal(evpS.currentPhaseIndex, 1); // Exact restored snapshot!
  // Watchdog timeout protects intersection if GPS drops
  let evpW = createEvpController('n2', 0);
  evpW = stepEvpSignal(evpW, { dtSec: 1, requestActive: true, distanceToNodeM: 200, vehiclePassedNode: false, targetFirePhaseIndex: 2 });
  evpW = stepEvpSignal(evpW, { dtSec: 3, requestActive: true, distanceToNodeM: 200, vehiclePassedNode: false, targetFirePhaseIndex: 2 });
  evpW = stepEvpSignal(evpW, { dtSec: 2, requestActive: true, distanceToNodeM: 200, vehiclePassedNode: false, targetFirePhaseIndex: 2 });
  evpW = stepEvpSignal(evpW, { dtSec: 90, requestActive: true, distanceToNodeM: 200, vehiclePassedNode: false, targetFirePhaseIndex: 2 });
  assert.equal(evpW.state, 'rollback_sync');
  assert.equal(evpW.lastRollbackReason, 'watchdog_timeout');
  // Time-boxed X-Ray access & Blind Egress avoiding HAZMAT + SVG XSS safety
  assert.equal(canViewXRayPlan('preliminary', 'fire_dept'), false);
  assert.equal(canViewXRayPlan('closed', 'fire_dept'), false);
  assert.equal(canViewXRayPlan('en_route', 'citizen'), false);
  assert.equal(canViewXRayPlan('en_route', 'fire_dept'), true);
  const eg = computeBlindEgressRoute(fDemo.xrayPlan, 'in', ['exit']);
  assert.ok(eg.ok && !eg.pathNodeIds.includes('haz') && eg.steps.length >= 2);
  const xPlanXss = { ...fDemo.xrayPlan, floorLabel: '<script>alert(3)</script>همکف' };
  assert.ok(!buildXRayFloorSvg(xPlanXss, eg.pathNodeIds).includes('<script>alert(3)</script>'));

  // Phase CJ: EMS (115) triage, ALS/capability hospital routing, PHI isolation, stretcher route, MCI & EVP queue
  const eDemo = buildDemoEmsScenario(['e1', 'e2', 'e3']);
  assert.equal(isEvpEligibleForTriage('P0'), true);
  assert.equal(isEvpEligibleForTriage('P2'), false);
  const ambPick = selectBestAmbulanceUnit(eDemo.units, { triageLevel: 'P0', clinicalKind: 'cardiac_arrest', x: 105, y: 112 });
  assert.equal(ambPick.primary?.unit.id, 'ems_202'); // ALS_ICU wins over closer BLS ems_201!
  const hospPick = selectBestHospital(eDemo.hospitals, { clinicalKind: 'major_trauma', x: 150, y: 130 });
  assert.equal(hospPick.primary?.hospital.id, 'h_namazi'); // Skips closer h_rajaii (divertActive / 0 beds)!
  const hospCath = selectBestHospital(eDemo.hospitals, { clinicalKind: 'cardiac_arrest', x: 150, y: 130 });
  assert.equal(hospCath.primary?.hospital.id, 'h_kowsar'); // Capability cardiac_cath match!
  // Strict PHI stripping & role gating
  const eRec = {
    id: 'ems_t1',
    trackingCode: '115-T1',
    triageLevel: 'P0',
    clinicalKind: 'cardiac_arrest',
    status: 'transporting',
    edgeId: 'e1',
    x: 100,
    y: 100,
    mciActive: false,
    indoorAccessActive: true,
    createdAtIso: '2026-12-17T14:00:00Z',
    clinical: {
      patientName: 'PRIVATE_PATIENT_X',
      nationalId: '2291112223',
      phone: '09170000000',
      chiefComplaint: 'chest pain',
      vitals: { hrBpm: 140, spo2Pct: 89, bpSystolic: 85, bpDiastolic: 50, gcs: 12, ecgSummary: '<script>x</script>STEMI', recordedAtIso: '2026-12-17T14:00:00Z' },
    },
  };
  assert.equal(JSON.stringify(projectTrafficSafeEmsSummary(eRec)).includes('PRIVATE_PATIENT_X'), false);
  assert.equal(canViewEmsClinicalPhi('transporting', 'traffic_control'), false);
  assert.equal(canViewEmsClinicalPhi('closed', 'hospital_er'), false);
  assert.equal(canViewEmsClinicalPhi('transporting', 'hospital_er'), true);
  assert.ok(!buildErPreNotificationHtml(eRec, 'کوثر').includes('<script>x</script>'));
  // Stretcher route enforces >=1.2m width, skips broken elevator & stairs
  const stRoute = computeStretcherRoute(eDemo.indoorPlan, 'ent', 'pat');
  assert.ok(stRoute.ok && stRoute.pathNodeIds.includes('elev_bed') && !stRoute.pathNodeIds.includes('elev_old') && !stRoute.pathNodeIds.includes('st_narrow'));
  // EVP queue drops P2, sorts P0 before P1, and stepEmsEvpSignal refuses P2
  const qEms = arbitrateEvpQueue([
    { incidentId: 'a', vehicleCode: 'P2', triageLevel: 'P2', distanceToNodeM: 10, targetPhaseIndex: 0 },
    { incidentId: 'b', vehicleCode: 'P1', triageLevel: 'P1', distanceToNodeM: 20, targetPhaseIndex: 1 },
    { incidentId: 'c', vehicleCode: 'P0', triageLevel: 'P0', distanceToNodeM: 120, targetPhaseIndex: 2 },
  ]);
  assert.deepEqual(qEms.map((x) => x.vehicleCode), ['P0', 'P1']);
  const p2Ctrl = stepEmsEvpSignal(createEvpController('n_p2', 1), { dtSec: 1, triageLevel: 'P2', distanceToNodeM: 50, vehiclePassedNode: false, targetPhaseIndex: 0 });
  assert.equal(p2Ctrl.state, 'normal');
  // MCI allocation distributes patients across non-diverted hospitals
  const mciAlloc = allocateMciPatients(eDemo.hospitals, 4, 5);
  assert.ok(mciAlloc.every((a) => a.hospitalId !== 'h_rajaii'));
  assert.equal(mciAlloc.reduce((s, a) => s + a.assignedRed, 0), 4);
  assert.equal(mciAlloc.reduce((s, a) => s + a.assignedYellow, 0), 5);

  // Phase CK: Remote crisis media validation, adaptive low-bandwidth plan, dual-signature & XSS-safe briefing/SVG
  const cmDemo = buildDemoCrisisMediaScenario(['e1', 'e2']);
  const cmValOk = validateCrisisMediaSubmission(cmDemo.media, new Set());
  assert.equal(cmValOk.ok, true);
  assert.equal(validateCrisisMediaSubmission(cmDemo.media, new Set([cmDemo.media.sha256Hash])).ok, false);
  assert.equal(validateCrisisMediaSubmission({ ...cmDemo.media, gpsDistanceM: 300 }, new Set()).ok, false);
  assert.equal(validateCrisisMediaSubmission({ ...cmDemo.media, expertSafetyConfirmed: false }, new Set()).ok, false);
  const cmAdapt = chooseAdaptiveMediaPlan(300, 2000);
  assert.equal(cmAdapt.mode, 'keyframe_plus_chunked_queue');
  assert.equal(cmAdapt.offlineQueueRecommended, true);
  assert.equal(evaluateCrisisDecision({ mediaId: 'm1', assetName: 'پل', riskLevel: 'red', fieldExpertId: 'e1', dutyManagerId: 'e1' }).ok, false);
  const cmRed = evaluateCrisisDecision({ mediaId: 'm1', assetName: 'پل', riskLevel: 'red', fieldExpertId: 'e1', dutyManagerId: 'm2' });
  assert.equal(cmRed.ok, true);
  assert.equal(cmRed.decision?.rerouteFireAndEms, true);
  assert.equal(canShareCrisisMediaExternally(cmDemo.media, 'public_media'), false);
  assert.equal(canShareCrisisMediaExternally({ ...cmDemo.media, redactedForPublic: true }, 'public_media'), true);
  const xssAnn = [{ ...cmDemo.annotations[0], note: '<script>alert(9)</script>ترک' }];
  assert.ok(!buildCrisisBriefingHtml(cmDemo.media, xssAnn, cmRed.decision).includes('<script>alert(9)</script>'));
  assert.ok(!buildBridgeFrameSvg('<script>x</script>پل', 'red', xssAnn).includes('<script>x</script>'));

  const regions = [{ id: 'r1', name: '۱', registerComplete: true, submissionsComplete: true }, { id: 'r2', name: '۲', registerComplete: false, submissionsComplete: false }, { id: 'r3', name: '۳', registerComplete: true, submissionsComplete: true }];
  const props = [{ id: 'p1', regionId: 'r1', label: '۱', address: 'الف' }, { id: 'p2', regionId: 'r1', label: '۲', address: 'ب' }, { id: 'p3', regionId: 'r2', label: '۳', address: 'پ' }, { id: 'p4', regionId: 'r2', label: '۴', address: 'ت' }];
  const coverage = buildXrayCoverage(regions, props, [{ propertyId: 'p1', version: 2, status: 'received' }, { propertyId: 'p1', version: 1, status: 'approved' }, { propertyId: 'p1', version: 2, status: 'received' }, { propertyId: 'p3', version: 1, status: 'received' }, { propertyId: 'unknown', version: 1, status: 'received' }]);
  assert.deepEqual(coverage.rows.map(r => r.status), ['submitted', 'not_submitted', 'submitted', 'unknown']);
  assert.equal(coverage.summaries[0].submitted, 1); assert.equal(coverage.summaries[0].coveragePercent, 50);
  assert.equal(coverage.rows[1].address, 'ب');
  let outreach = addDemoCampaign([], 'c1', 'r1', regions.map(r => r.id));
  assert.throws(() => addDemoCampaign(outreach, 'c2', 'other', regions.map(r => r.id)));
  outreach = addDemoVisit(outreach, 'v1', coverage.rows[1]);
  assert.throws(() => addDemoVisit(outreach, 'v2', coverage.rows[1]));
  assert.throws(() => addDemoVisit(outreach, 'v2', coverage.rows[3]));
  outreach = recordDemoOutreachResult(outreach, 'v1', 'follow_up');
  assert.throws(() => addDemoVisit(outreach, 'v2', coverage.rows[1]));
  outreach = recordDemoOutreachResult(outreach, 'v1', 'informed');
  assert.equal(outreach[1].status, 'informed'); assert.equal(coverage.rows[1].status, 'not_submitted');
  assert.throws(() => recordDemoOutreachResult(outreach, 'v1', 'not_reached'));
  outreach = addDemoVisit(outreach, 'v2', coverage.rows[1]); assert.equal(outreach.length, 3);
  assert.equal(coverage.rows[0].reviewStatus, 'received'); assert.equal(coverage.rows[1].reviewStatus, 'none');
  assert.equal(coverage.summaries[0].awaitingReview, 1); assert.equal(coverage.summaries[0].latestApproved, 0);
  assert.equal(coverage.rows[2].reviewStatus, 'unknown'); assert.equal(coverage.summaries[1].awaitingReview, null);
  assert.throws(() => buildXrayCoverage(regions, props, [{ propertyId: 'p1', version: 1, status: 'received' }, { propertyId: 'p1', version: 1, status: 'approved' }]));
  assert.throws(() => buildXrayCoverage(regions, props, [{ propertyId: 'p1', version: 0, status: 'received' }]));
  assert.equal(coverage.summaries[1].coveragePercent, null); assert.equal(coverage.summaries[1].notSubmitted, null);
  assert.equal(coverage.summaries[2].coveragePercent, null);
  assert.equal(buildXrayCoverage([{ ...regions[0], submissionsComplete: false }], props.slice(0, 2), []).rows[0].status, 'unknown');
  assert.throws(() => buildXrayCoverage(regions, [props[0], props[0]], []));
  assert.throws(() => buildXrayCoverage(regions, [{ ...props[0], regionId: 'wrong' }], []));
  const rect = { minX: 10, minY: 10, maxX: 20, maxY: 20 };
  const line = (id, points, uncertaintyM = 0) => ({ id, agency: 'demo', label: id, points, uncertaintyM });
  const spatial = screenSyntheticUtilities(rect, [
    line('cross', [{x:0,y:15}, {x:30,y:15}]), line('touch', [{x:0,y:10}, {x:10,y:10}]),
    line('near', [{x:0,y:8}, {x:30,y:8}], 2), line('far', [{x:0,y:7}, {x:30,y:7}], 2),
    line('point', [{x:12,y:12}, {x:12,y:12}]), line('outside', [{x:30,y:30}, {x:30,y:30}]),
    line('bend', [{x:0,y:0}, {x:15,y:15}, {x:30,y:30}])
  ]);
  assert.deepEqual(spatial.candidates.map(c => c.id), ['cross', 'touch', 'near', 'point', 'bend']);
  assert.equal(spatial.datasetComplete, false);
  assert.equal(screenSyntheticUtilities(rect, []).datasetComplete, false);
  assert.throws(() => screenSyntheticUtilities({ ...rect, minX: 21 }, []));
  assert.throws(() => screenSyntheticUtilities(rect, [line('bad', [{x:0,y:NaN}, {x:1,y:1}])]));
  assert.throws(() => screenSyntheticUtilities(rect, [line('bad', [{x:0,y:0}, {x:1,y:1}], -1)]));
  assert.throws(() => screenSyntheticUtilities(rect, [line('dup', [{x:0,y:0}, {x:1,y:1}]), line('dup', [{x:0,y:0}, {x:1,y:1}])]));
  const referralBase = { scopeRevision: 'v1', requiredAgencies: ['water', 'gas'], requirementsReviewed: true,
    referrals: ['water', 'gas'].map(agencyId => ({ agencyId, scopeRevision: 'v1', status: 'no_objection', evidenceReference: 'demo', receivedAt: 5, expiresAt: 20 })),
    fieldRecord: { scopeRevision: 'v1', documented: true, evidenceReference: 'demo' } };
  assert.equal(evaluateDemoReferralPrecheck(referralBase, 10).readyForHumanReview, true);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, requirementsReviewed: false }, 10).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, requiredAgencies: [] }, 10).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, scopeRevision: 'v2' }, 10).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, referrals: referralBase.referrals.slice(0, 1) }, 10).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, referrals: [referralBase.referrals[0], referralBase.referrals[0], referralBase.referrals[1]] }, 10).readyForHumanReview, false);
  for (const status of ['conditional', 'rejected', 'pending']) assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, referrals: [{ ...referralBase.referrals[0], status }, referralBase.referrals[1]] }, 10).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck(referralBase, 20).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, fieldRecord: { ...referralBase.fieldRecord, documented: false } }, 10).readyForHumanReview, false);
  assert.equal(evaluateDemoReferralPrecheck({ ...referralBase, referrals: [{ ...referralBase.referrals[0], evidenceReference: ' ' }, referralBase.referrals[1]] }, 10).readyForHumanReview, false);
  const dummyConflicts = findDemoUtilityConflicts({ corridor: 'demo-road', startM: 37, endM: 37 }, DEMO_UTILITY_ASSETS);
  assert.ok(dummyConflicts.some(a => a.id === 'u1')); // uncertainty extends the possible interval
  assert.ok(dummyConflicts.some(a => a.id === 'u2')); // exact uncertainty boundary
  assert.equal(findDemoUtilityConflicts({ corridor: 'elsewhere', startM: 1, endM: 3 }, DEMO_UTILITY_ASSETS).length, 0);
  assert.throws(() => findDemoUtilityConflicts({ corridor: 'demo-road', startM: 20, endM: 10 }, DEMO_UTILITY_ASSETS));
  assert.throws(() => findDemoUtilityConflicts({ corridor: 'demo-road', startM: NaN, endM: 10 }, DEMO_UTILITY_ASSETS));
  assert.throws(() => findDemoUtilityConflicts({ corridor: 'demo-road', startM: 0, endM: 10 }, [{ ...DEMO_UTILITY_ASSETS[0], uncertaintyM: -1 }]));
  assert.deepEqual(new Set(DEMO_ACCESS_POINTS.map(p => p.kind)), new Set(['surface_inlet', 'storm_inspection', 'sewer_manhole']));
  assert.deepEqual(visibleDemoContracts(DEMO_CONTRACTS, 'contracts8').map(c => c.id), ['c1', 'c2', 'c5']);
  assert.deepEqual(visibleDemoContracts(DEMO_CONTRACTS, 'supervisor').map(c => c.id), ['c1']);
  assert.deepEqual(visibleDemoContracts(DEMO_CONTRACTS, 'contractor').map(c => c.id), ['c1', 'c3', 'c4', 'c5']);
  const caseOne = DEMO_CONTRACTS[0];
  assert.equal(transitionDemoInvoice(caseOne, 'contracts8', 'return'), caseOne);
  assert.equal(transitionDemoInvoice(DEMO_CONTRACTS[1], 'supervisor', 'return'), DEMO_CONTRACTS[1]);
  const returned = transitionDemoInvoice(caseOne, 'supervisor', 'return');
  assert.equal(returned.invoiceStatus, 'returned');
  assert.equal(resubmitDemoInvoice(returned, 'supervisor', 125, 'شرح جدید'), returned);
  assert.equal(resubmitDemoInvoice(returned, 'contractor', 0, 'شرح جدید'), returned);
  assert.equal(resubmitDemoInvoice(returned, 'contractor', 125, '  '), returned);
  const revised = resubmitDemoInvoice(returned, 'contractor', 125, 'شرح جدید');
  assert.equal(revised.invoiceStatus, 'resubmitted');
  assert.equal(revised.versions.length, 2);
  assert.equal(revised.versions[0].amount, 120);
  assert.equal(revised.versions[1].amount, 125);
  assert.equal(transitionDemoInvoice(revised, 'contracts8', 'finance'), revised);
  const reviewed = transitionDemoInvoice(revised, 'supervisor', 'review');
  assert.equal(reviewed.invoiceStatus, 'technical_reviewed');
  const pendingFinance = transitionDemoInvoice(reviewed, 'contracts8', 'finance');
  assert.equal(pendingFinance.invoiceStatus, 'finance_pending');
  assert.equal(reviewDemoFinance(pendingFinance, 'contractor', 5, 'نمونه'), pendingFinance);
  assert.equal(reviewDemoFinance(pendingFinance, 'finance8', 126, 'نمونه'), pendingFinance);
  assert.equal(reviewDemoFinance(pendingFinance, 'finance8', 5, ''), pendingFinance);
  const approvedFinance = reviewDemoFinance(pendingFinance, 'finance8', 5, 'کسور فرضی');
  assert.equal(approvedFinance.finance.netCents, 12000);
  assert.equal(recordDemoPayment(approvedFinance, 'finance8', 121), approvedFinance);
  assert.equal(recordDemoPayment(approvedFinance, 'contractor', 30), approvedFinance);
  const partial = recordDemoPayment(approvedFinance, 'finance8', 30);
  assert.deepEqual(partial.finance.paymentsCents, [3000]);
  assert.equal(recordDemoPayment(partial, 'finance8', 90.01), partial);
  assert.deepEqual(recordDemoPayment(partial, 'finance8', 90).finance.paymentsCents, [3000, 9000]);
  assert.equal(approvedFinance.finance.paymentsCents.length, 0);
  assert.equal(parseDemoAmount('۱۲۰٫۵۰'), 120.5);
  assert.equal(parseDemoAmount('١٬٢٣٤٫٥'), 1234.5);
  assert.equal(parseDemoAmount('1,234.50'), 1234.5);
  for (const value of ['', '۱۲,۳۴', '۱٫۲۳۴', '-۵', 'abc']) assert.equal(parseDemoAmount(value), null);
  const summary = summarizeDemoFinance([partial, DEMO_CONTRACTS[1]]);
  assert.deepEqual(summary, { reviewed: 1, unreviewed: 1, netCents: 12000, paidCents: 3000, balanceCents: 9000 });
  const grouped = groupDemoFinanceByCompany([partial, DEMO_CONTRACTS[1], DEMO_CONTRACTS[4]]);
  assert.equal(grouped.length, 2);
  const companyA = grouped.find(g => g.companyId === 'a');
  assert.equal(companyA.contracts.length, 2);
  assert.equal(companyA.totals.balanceCents, 9000);
  assert.equal(companyA.totals.paidCents, 3000);
  assert.equal(companyA.totals.unreviewed, 1);
  assert.equal(grouped.find(g => g.companyId === 'b').totals.unreviewed, 1);
  assert.deepEqual(groupDemoFinanceByCompany([]), []);
  assert.deepEqual(summarizeArticleWork(ARTICLE_ASSIGNMENTS), { pending: 3, late: 1, done: 1 });
  assert.deepEqual(summarizeArticleWork([]), { pending: 0, late: 0, done: 0 });
  assert.deepEqual(selectWorkflowNode(['a'], 'b', false, false), ['b']);
  assert.deepEqual(selectWorkflowNode(['a'], 'b', false, true), ['a', 'b']);
  assert.deepEqual(selectWorkflowNode(['a'], 'a', false, true), ['a']);
  assert.deepEqual(selectWorkflowNode(['a', 'b'], 'a', true, false), ['b']);
  assert.deepEqual(selectWorkflowNode(['a'], 'b', true, false), ['a', 'b']);
  assert.equal(movedPastClickThreshold(3, 4), false);
  assert.equal(movedPastClickThreshold(6, 0), true);
  const boxNodes = [{ id: 'a', x: 10, y: 10, width: 20, height: 20 }, { id: 'b', x: 90, y: 90, width: 20, height: 20 }];
  assert.deepEqual(nodesInsideSelection({ x: 0, y: 0 }, { x: 100, y: 100 }, boxNodes), ['a', 'b']);
  assert.deepEqual(nodesInsideSelection({ x: 100, y: 100 }, { x: 0, y: 0 }, boxNodes), ['a', 'b']);
  assert.deepEqual(nodesInsideSelection({ x: 20, y: 20 }, { x: 21, y: 21 }, boxNodes), ['a']);
  assert.deepEqual(nodesInsideSelection({ x: 40, y: 40 }, { x: 60, y: 60 }, boxNodes), []);
  assert.equal(workflowShortcutKey('KeyA', 'ش'), 'a');
  assert.equal(workflowShortcutKey('KeyZ', 'ظ'), 'z');
  assert.equal(workflowShortcutKey('', 'Y'), 'y');
  const horizontalEdge = boardEdgeGeometry({ x: 100, y: 100 }, { x: 400, y: 130 }, 180, 90);
  assert.deepEqual(horizontalEdge.start, { x: 190, y: 100 });
  assert.deepEqual(horizontalEdge.end, { x: 310, y: 130 });
  const verticalEdge = boardEdgeGeometry({ x: 100, y: 100 }, { x: 120, y: 400 }, 180, 90);
  assert.deepEqual(verticalEdge.start, { x: 100, y: 145 });
  assert.deepEqual(verticalEdge.end, { x: 120, y: 355 });
  assert.equal(boardEdgeGeometry({ x: 100, y: 100 }, { x: 150, y: 120 }, 180, 90).overlap, true);
  const orthogonal = boardEdgeGeometry({ x: 100, y: 100 }, { x: 400, y: 300 }, 180, 90, 'right', 'left', 'orthogonal', 40);
  assert.equal(orthogonal.path.includes(' C '), false);
  assert.deepEqual(orthogonal.start, { x: 190, y: 100 });
  assert.deepEqual(orthogonal.end, { x: 310, y: 300 });
  assert.equal(orthogonal.handle.x, 290);
  const attachments = boardAttachmentOffsets([{ from: 'a', to: 'b', startPort: 'right', endPort: 'top' }, { from: 'b', to: 'c', startPort: 'top', endPort: 'left' }], 180, 90);
  assert.deepEqual(attachments, [{ from: 0, to: -12 }, { from: 12, to: 0 }]);
  const attached = boardEdgeGeometry({ x: 100, y: 100 }, { x: 400, y: 300 }, 180, 90, 'right', 'top', 'curve', 0, 0, attachments[0].to);
  assert.deepEqual(attached.end, { x: 388, y: 255 });
  const movedAttached = boardEdgeGeometry({ x: 100, y: 100 }, { x: 450, y: 320 }, 180, 90, 'right', 'top', 'curve', 0, 0, attachments[0].to);
  assert.deepEqual(movedAttached.end, { x: 438, y: 275 });
  const fixedPorts = boardEdgeGeometry({ x: 100, y: 100 }, { x: 400, y: 300 }, 180, 90, 'top', 'right');
  assert.deepEqual(fixedPorts.start, { x: 100, y: 55 });
  assert.deepEqual(fixedPorts.end, { x: 490, y: 300 });
  assert.equal(nearestBoardPort({ x: 310, y: 130 }, [{ id: 'b', center: { x: 400, y: 130 } }], 180, 90, 15)?.port, 'left');
  assert.equal(nearestBoardPort({ x: 0, y: 0 }, [{ id: 'b', center: { x: 400, y: 130 } }], 180, 90, 15), null);
  const wf = { nodes: [{ id: 'a', name: 'آغاز', role: 'کارشناس' }, { id: 'b', name: 'پایان', role: 'مسئول' }], edges: [{ from: 'a', to: 'b', condition: 'تأیید' }] };
  assert.deepEqual(validateWorkflowDraft(wf), []);
  assert.equal(demoPacketProgress(0.05, 1), null);
  assert.equal(demoPacketProgress(0, 0), 0);
  assert.equal(demoPacketProgress(1, 2), 1);
  assert.ok(searchDemoDirectory('region8', 'role', '').every(p => p.unitId === 'region8' && p.type === 'سمت فرضی'));
  assert.equal(searchDemoDirectory('finance', 'role', 'شهردار').length, 0);
  assert.equal(searchDemoDirectory('region8', 'person', 'الف').length, 1);
  assert.equal(searchDemoDirectory('missing', 'stage', '').length, 0);
  assert.deepEqual(previewTemplateScope({ creator: 'region8', scope: 'owner', selected: [] }).targets, ['region8']);
  assert.ok(previewTemplateScope({ creator: 'central', scope: 'owner', selected: [] }).error);
  assert.ok(previewTemplateScope({ creator: 'central', scope: 'selected', selected: [] }).error);
  assert.deepEqual(previewTemplateScope({ creator: 'central', scope: 'selected', selected: ['region1', 'region1', 'missing'] }).targets, ['region1']);
  assert.equal(previewTemplateScope({ creator: 'central', scope: 'all', selected: [] }).targets.length, 3);
  assert.equal(demoInboxRowTone(initialDemoReferrals, 'letter-1', 'letter', false, 0), 'unread');
  assert.equal(demoInboxRowTone(initialDemoReferrals, 'letter-1', 'letter', true, 0), 'selected-unread');
  assert.equal(demoInboxRowTone(initialDemoReferrals, 'task-1', 'task', false, 1), 'stripe');
  assert.equal(demoInboxRowTone(initialDemoReferrals, 'letter-1', 'task', false, 0), 'plain');
  const openedReferral = openDemoReferral(initialDemoReferrals, 'current-referral-1', '2026-01-01T10:00:00.000Z');
  assert.equal(openedReferral[1].unread, false);
  assert.equal(openedReferral[1].firstObservedAt, '2026-01-01T10:00:00.000Z');
  assert.deepEqual(openedReferral[0], initialDemoReferrals[0]);
  assert.equal(demoInboxRowTone(openedReferral, 'letter-1', 'letter', false, 0), 'plain');
  assert.equal(demoInboxRowTone(openedReferral, 'letter-1', 'letter', true, 0), 'selected');
  const unreadAgain = markDemoReferralUnread(openedReferral, 'current-referral-1');
  assert.equal(demoInboxRowTone(unreadAgain, 'letter-1', 'letter', false, 0), 'unread');
  assert.equal(unreadAgain[1].unread, true);
  assert.equal(unreadAgain[1].firstObservedAt, '2026-01-01T10:00:00.000Z');
  assert.equal(openDemoReferral(unreadAgain, 'current-referral-1', '2026-01-02T10:00:00.000Z')[1].firstObservedAt, '2026-01-01T10:00:00.000Z');
  assert.equal(initialDemoReferrals[1].firstObservedAt, null);
  assert.ok(INBOX_DRAG_GHOST_Z_INDEX > PROCESS_CATALOG_Z_INDEX);
  assert.equal(clampInboxWidth(-5), INBOX_COLUMN_MIN_WIDTH);
  assert.equal(clampInboxWidth(9999), INBOX_COLUMN_MAX_WIDTH);
  assert.equal(clampInboxWidth(NaN), INBOX_COLUMN_DEFAULT_WIDTH);
  assert.equal(INBOX_CHECKBOX_WIDTH + INBOX_ROW_NUMBER_WIDTH, 60);
  const oldLayout = normalizeInboxLayout({ order: ['title'], hidden: [] });
  assert.equal(oldLayout.widths.title, INBOX_COLUMN_DEFAULT_WIDTH);
  const sizedLayout = normalizeInboxLayout({ widths: { title: 250, sender: 2, recipient: 9999, letterId: '200', unknown: 50 } });
  assert.equal(sizedLayout.widths.title, 250);
  assert.equal(sizedLayout.widths.sender, INBOX_COLUMN_MIN_WIDTH);
  assert.equal(sizedLayout.widths.recipient, INBOX_COLUMN_MAX_WIDTH);
  assert.equal(sizedLayout.widths.letterId, INBOX_COLUMN_DEFAULT_WIDTH);
  assert.equal(moveInboxColumn(sizedLayout, 'title', 'sender').widths.title, 250);
  const inboxLayout = normalizeInboxLayout({ order: ['sender', 'unknown', 'sender'], hidden: ['title', 'status', 'status'] });
  assert.equal(inboxLayout.order[0], 'sender');
  assert.equal(inboxLayout.order.length, defaultInboxLayout().order.length);
  assert.deepEqual(inboxLayout.hidden, ['status']);
  const colDefault = defaultInboxLayout();
  assert.deepEqual(moveInboxColumn(colDefault, 'title', 'letterId').order.slice(0, 2), ['letterId', 'title']);
  assert.deepEqual(moveInboxColumn(colDefault, 'letterId', 'title').order.slice(0, 2), ['letterId', 'title']);
  // RTL source 300..476; neighbor 124..300: one quarter overlap triggers preview.
  assert.equal(previewInboxColumn(colDefault, 'title', 'letterId', 260, 436, 124, 300), colDefault);
  const previewLeft = previewInboxColumn(colDefault, 'title', 'letterId', 256, 432, 124, 300);
  assert.deepEqual(previewLeft.order.slice(0, 2), ['letterId', 'title']);
  assert.deepEqual(colDefault.order.slice(0, 2), ['title', 'letterId']);
  assert.equal(previewInboxColumn(previewLeft, 'title', 'letterId', 90, 250, 300, 476), previewLeft);
  assert.deepEqual(previewInboxColumn(previewLeft, 'title', 'letterId', 168, 344, 300, 476).order, colDefault.order);
  assert.equal(previewInboxColumn(colDefault, 'title', 'letterId', NaN, 436, 124, 300), colDefault);
  assert.deepEqual(previewInboxColumn(colDefault, 'title', 'letterId', 0, 100, 124, 300).order.slice(0, 2), ['letterId', 'title']);
  assert.equal(previewInboxColumn(colDefault, 'title', 'letterId', 281, 481, 100, 300), colDefault);
  assert.deepEqual(previewInboxColumn(colDefault, 'title', 'letterId', 250, 450, 100, 300).order.slice(0, 2), ['letterId', 'title']);

  assert.equal(sortInboxItems(inboxDemoItems, { column: 'letterId', direction: 'asc' })[0].letterId, '۱۲۳۴۵۶');
  assert.equal(sortInboxItems(inboxDemoItems, { column: 'letterId', direction: 'desc' })[0].letterId, '۱۲۳۴۵۸');
  assert.equal(sortInboxItems(inboxDemoItems, { column: 'registrationDate', direction: 'desc' }).at(-1).registrationDate, null);
  assert.equal(inboxDemoDate('۱۴۰۴/۳/۱۰'), 14040310);
  assert.equal(inboxDemoDate('۱۴۰۴/۰۷/۳۱'), null);
  assert.equal(inboxDemoDate('۱۴۰۳/۱۲/۳۰'), 14031230);
  assert.ok(inboxDemoDateError({ kind: 'all', status: 'all', query: '', fromDate: '۱۴۰۴/۴/۱', toDate: '۱۴۰۴/۳/۱' }));
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'all', status: 'all', query: '', sender: 'کارشناس', recipient: 'مدیر', subject: 'خرید', fromDate: '۱۴۰۴/۳/۱', toDate: '۱۴۰۴/۳/۲۰' }).length, 1);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'letter', status: 'all', query: '123456' }).length, 1);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'all', status: 'all', query: '', fromDate: 'اشتباه' }).length, 0);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'letter', status: 'all', query: '' }).length, 3);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'task', status: 'needs-action', query: '۱۰۱' }).length, 1);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'letter', status: 'needs-action', query: '' }).length, 0);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'all', status: 'all', query: 'ناموجود' }).length, 0);
  assert.equal(inboxDemoItems.find(i => i.id === 'letter-1').reference, inboxDemoItems.find(i => i.id === 'task-1').reference);
  assert.equal(inboxDemoImageZoom(50), 100);
  assert.equal(inboxDemoImageZoom(126), 125);
  assert.equal(inboxDemoImageZoom(250), 200);
  assert.equal(inboxDemoImageZoom(NaN), 100);
  const indicatorLetter = inboxDemoItems.find(i => i.id === 'letter-1');
  const indicatorImage = inboxDemoItems.find(i => i.id === 'letter-image');
  const indicatorDraft = inboxDemoItems.find(i => i.id === 'letter-draft');
  const indicatorTask = inboxDemoItems.find(i => i.id === 'task-1');
  assert.deepEqual(inboxDemoIndicators(indicatorLetter), { hasAttachments: true, hasImage: true, attachmentCount: 2 });
  assert.deepEqual(inboxDemoIndicators(indicatorImage), { hasAttachments: false, hasImage: true, attachmentCount: 0 });
  assert.deepEqual(inboxDemoIndicators(indicatorDraft), { hasAttachments: false, hasImage: false, attachmentCount: 0 });
  assert.deepEqual(inboxDemoIndicators(indicatorTask), { hasAttachments: false, hasImage: false, attachmentCount: 0 });
  assert.equal(inboxDemoCanOpenAttachments(inboxDemoItems, ['letter-1']), true);
  assert.equal(inboxDemoCanOpenAttachments(inboxDemoItems, []), false);
  assert.equal(inboxDemoCanOpenAttachments(inboxDemoItems, ['letter-image']), false);
  assert.equal(inboxDemoCanOpenAttachments(inboxDemoItems, ['task-1']), false);
  assert.equal(inboxDemoCanOpenAttachments(inboxDemoItems, ['missing']), false);
  assert.equal(inboxDemoCanOpenAttachments(inboxDemoItems, ['letter-1', 'letter-image']), false);
  const defaultPage = defaultDemoPageLayout();
  assert.equal(defaultPage.showPageNumber, false);
  assert.equal(normalizeDemoPageLayout({ showPageNumber: true }).showPageNumber, true);
  assert.equal(normalizeDemoPageLayout({ showPageNumber: 'true' }).showPageNumber, false);
  assert.equal(normalizeDemoPageLayout({ showPageNumber: 1 }).showPageNumber, false);
  assert.notEqual(demoPageLayoutKey(defaultPage), demoPageLayoutKey({ ...defaultPage, showPageNumber: true }));

  assert.deepEqual(demoPageDimensions(defaultPage), { width: 210, height: 297 });
  const customizedPage = normalizeDemoPageLayout({ size: 'A5', orientation: 'landscape', margins: { top: 5, right: 30, bottom: 15, left: 10 }, header: 'سربرگ فرضی', footer: 'پانوشت فرضی' });
  assert.deepEqual(demoPageDimensions(customizedPage), { width: 210, height: 148 });
  assert.equal(demoPageLayoutKey(customizedPage), demoPageLayoutKey({ ...customizedPage, margins: { ...customizedPage.margins } }));
  assert.notEqual(demoPageLayoutKey(customizedPage), demoPageLayoutKey({ ...customizedPage, header: 'تغییر' }));
  assert.notEqual(demoPageLayoutKey(customizedPage), demoPageLayoutKey({ ...customizedPage, margins: { ...customizedPage.margins, right: 25 } }));
  assert.equal(demoPageLayoutKey(null), demoPageLayoutKey(defaultDemoPageLayout()));

  const preciseMargins = normalizeDemoPageLayout({ margins: { top: 7, right: 35, bottom: 49, left: 50 } });
  assert.deepEqual(preciseMargins.margins, { top: 7, right: 35, bottom: 49, left: 50 });
  assert.deepEqual(normalizeDemoPageLayout({ margins: { top: 5.5, right: 51, bottom: 4, left: NaN } }).margins, defaultPage.margins);
  assert.equal(customizedPage.margins.right, 30);
  assert.equal(customizedPage.header, 'سربرگ فرضی');
  const invalidPage = normalizeDemoPageLayout({ size: 'unknown', orientation: 'bad', margins: { top: -100, right: '20', bottom: 0, left: 999 }, header: 'س'.repeat(130) });
  assert.deepEqual(invalidPage.margins, defaultPage.margins);
  assert.equal(invalidPage.header.length, 120);
  assert.deepEqual(demoPageDimensions(invalidPage), { width: 210, height: 297 });
  const fakeEdit = { sender: 'سمت اصلاح‌شده فرضی', recipient: 'گیرنده فرضی', subject: 'موضوع جدید', body: 'متن جدید فرضی', cc: 'رونوشت نمونه' };
  assert.deepEqual(detectDemoReferences('پیرو نامه شماره ۵۶۷۸ و صورتجلسه ٨٧٩٠'), ['sample-letter-5678', 'sample-letter-5678-other', 'sample-minutes-8790']);
  assert.deepEqual(detectDemoReferences('شماره ۵۶۷۸ بدون نوع'), []);
  assert.deepEqual(detectDemoReferences('نامه شماره ۵۶۷۸۹'), []);
  assert.equal(searchDemoReferences('٥٦٧٨').length, 2);
  assert.equal(searchDemoReferences('').length, 0);
  assert.equal(validDemoReferenceIds(['sample-letter-5678']), true);
  assert.equal(validDemoReferenceIds(['sample-letter-5678', 'sample-letter-5678']), false);
  assert.equal(validDemoReferenceIds(['invalid']), false);
  assert.equal(DEMO_REFERENCE_DOCUMENTS.length, 3);
  const signedLetter = inboxDemoItems.find(i => i.id === 'letter-1');
  const draftLetter = inboxDemoItems.find(i => i.id === 'letter-draft');
  const imageLetter = inboxDemoItems.find(i => i.id === 'letter-image');
  assert.equal(demoAttachmentFileAllowed({ name: 'sample.pdf', size: 100 }), true);
  assert.equal(demoAttachmentFileAllowed({ name: 'sample.DOCX', size: 100 }), true);
  assert.equal(demoAttachmentFileAllowed({ name: 'sample.doc', size: 100 }), false);
  assert.equal(demoAttachmentFileAllowed({ name: 'sample.exe', size: 100 }), false);
  assert.equal(demoAttachmentFileAllowed({ name: 'sample.pdf', size: DEMO_ATTACHMENT_MAX_SIZE + 1 }), false);
  assert.equal(searchDemoAttachmentLetters(inboxDemoItems, draftLetter.id, '123456')[0].id, signedLetter.id);
  assert.equal(searchDemoAttachmentLetters(inboxDemoItems, draftLetter.id, '۱۴۰۴/۵۶۵۴۶۷')[0].id, signedLetter.id);
  assert.equal(searchDemoAttachmentLetters(inboxDemoItems, draftLetter.id, 'بررسی خرید')[0].id, signedLetter.id);
  assert.equal(searchDemoAttachmentLetters(inboxDemoItems, draftLetter.id, '۱۲۳۴۵۷').length, 0);
  const addLetterResult = addDemoAttachmentLetter([], signedLetter, draftLetter.id);
  assert.equal(addLetterResult.status, 'added');
  assert.equal(addLetterResult.value[0].linkedLetterId, signedLetter.id);
  assert.equal(addDemoAttachmentLetter(addLetterResult.value, signedLetter, draftLetter.id).status, 'duplicate');
  assert.equal(addDemoAttachmentLetter([], draftLetter, draftLetter.id).status, 'invalid');
  assert.equal(addDemoAttachmentLetter([], inboxDemoItems.find(item => item.kind === 'task'), draftLetter.id).status, 'invalid');
  const linkAttachment = { id: 'letter:letter-1', name: 'نامه فرضی', kind: 'letter', linkedLetterId: 'letter-1' };
  assert.equal(validDemoAttachments([linkAttachment], draftLetter.id), true);
  assert.equal(validDemoAttachments([linkAttachment, linkAttachment], draftLetter.id), false);
  assert.equal(validDemoAttachments([linkAttachment], 'letter-1'), false);
  assert.equal(editInboxDemoDraft(draftLetter, { ...fakeEdit, attachments: [linkAttachment] }).resource.attachments[0].linkedLetterId, 'letter-1');
  assert.equal(editInboxDemoDraft(draftLetter, { ...fakeEdit, attachments: [{ ...linkAttachment, linkedLetterId: draftLetter.id }] }), draftLetter);
  assert.equal(editInboxDemoDraft(signedLetter, fakeEdit), signedLetter);
  assert.equal(demoLetterContactSearch('').length, 0);
  assert.equal(demoLetterContactSearch('  ').length, 0);
  assert.equal(demoLetterContactSearch('مدير واحد').length, 1);
  assert.equal(demoLetterContactSearch('نام ناموجود').length, 0);
  assert.deepEqual(normalizeDemoPins(['person-a', 'unknown', 'person-b', 'person-a']), ['person-a', 'person-b']);
  assert.deepEqual(normalizeDemoPins('bad'), []);
  assert.deepEqual(moveDemoPin(['person-a', 'person-b'], 'person-a', 'person-b'), ['person-b', 'person-a']);
  assert.deepEqual(moveDemoPin(['person-a', 'person-b'], 'invalid', 'person-b'), ['person-a', 'person-b']);
  const pinRows = [{ id: 'person-a', left: 0, right: 100, top: 0, bottom: 40 }, { id: 'person-b', left: 0, right: 100, top: 40, bottom: 80 }, { id: 'role-c', left: 0, right: 100, top: 80, bottom: 120 }];
  const basePins = ['person-a', 'person-b', 'role-c'];
  assert.deepEqual(previewDemoPinMove(basePins, 'person-a', { left: 0, right: 100, top: 8, bottom: 48 }, pinRows, 1), basePins);
  assert.deepEqual(previewDemoPinMove(basePins, 'person-a', { left: 0, right: 100, top: 12, bottom: 52 }, pinRows, 1), ['person-b', 'person-a', 'role-c']);
  assert.deepEqual(previewDemoPinMove(basePins, 'person-a', { left: 110, right: 210, top: 12, bottom: 52 }, pinRows, 1), basePins);
  assert.deepEqual(previewDemoPinMove(basePins, 'person-a', { left: 0, right: 100, top: 12, bottom: 52 }, pinRows, -1), basePins);
  assert.deepEqual(previewDemoPinMove(basePins, 'role-c', { left: 0, right: 100, top: 70, bottom: 110 }, pinRows, -1), ['person-a', 'role-c', 'person-b']);
  assert.deepEqual(previewDemoPinMove(basePins, 'unknown', { left: 0, right: 100, top: 12, bottom: 52 }, pinRows, 1), basePins);

  const checkedRecipient = demoRecipientFromContact(DEMO_LETTER_CONTACTS[0]);
  const otherCheckedRecipient = demoRecipientFromContact(DEMO_LETTER_CONTACTS[1]);
  const correctAddress = 'سرکار خانم ' + checkedRecipient.name + String.fromCharCode(10) + checkedRecipient.role;
  assert.deepEqual(demoRecipientTextIssues(correctAddress, [checkedRecipient]), []);
  assert.equal(demoRecipientTextIssues('متن بدون نام', [checkedRecipient])[0].kind, 'name_missing');
  assert.equal(demoRecipientTextIssues('سرکار خانم ' + checkedRecipient.name + String.fromCharCode(10) + 'سمت تغییرکرده', [checkedRecipient])[0].kind, 'role_not_next_line');
  assert.equal(demoRecipientTextIssues('سرکار خانم ' + checkedRecipient.name + String.fromCharCode(10) + String.fromCharCode(10) + checkedRecipient.role, [checkedRecipient])[0].kind, 'role_not_next_line');
  assert.equal(demoRecipientTextIssues('سرکار خانم ' + checkedRecipient.name + String.fromCharCode(10) + 'سمت دیگر' + String.fromCharCode(10) + checkedRecipient.role, [checkedRecipient])[0].kind, 'role_not_next_line');
  assert.equal(demoRecipientTextIssues(correctAddress, [checkedRecipient, otherCheckedRecipient])[0].recipient.key, otherCheckedRecipient.key);
  assert.deepEqual(demoRecipientTextIssues('کارمند نمونه الف' + String.fromCharCode(10) + 'مدير واحد نمونه', [checkedRecipient]), []);
  assert.equal(checkedRecipient.contactId, 'person-a');
  const selectedActors = { senderId: 'person-a', recipientId: 'person-b', copies: [] };
  const senderLabel = DEMO_LETTER_CONTACTS[0].name + ' · ' + DEMO_LETTER_CONTACTS[0].role;
  assert.equal(demoDirectorySelectionValid(selectedActors, senderLabel, DEMO_LETTER_CONTACTS[1].name, ''), true);
  assert.equal(demoDirectorySelectionValid({ ...selectedActors, recipientId: 'person-a' }, senderLabel, DEMO_LETTER_CONTACTS[0].name, ''), false);
  assert.equal(demoDirectorySelectionValid(selectedActors, 'متن دستی', DEMO_LETTER_CONTACTS[1].name, ''), false);
  assert.equal(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), copies: [{ id: 'person-a', line: senderLabel }, { id: 'person-a', line: senderLabel }] }, '', '', senderLabel), false);
  assert.equal(demoDirectorySelectionValid({ ...selectedActors, copies: [{ id: 'person-a', line: senderLabel }] }, senderLabel, DEMO_LETTER_CONTACTS[1].name, senderLabel), false);
  assert.equal(demoDirectorySelectionValid({ ...emptyDemoDirectorySelection(), copies: [{ id: 'person-a', line: senderLabel + ' — جهت ' }] }, '', '', senderLabel + ' — جهت '), true);
  const ccAddition = appendDemoCopyRecipient('رونوشت دستی', DEMO_LETTER_CONTACTS[0], 'جهت اطلاع');
  assert.equal(ccAddition.status, 'added');
  const customPurposeCopy = appendDemoCopyRecipient('', DEMO_LETTER_CONTACTS[1], 'جهت استحضار و اقدام دلخواه');
  assert.ok(customPurposeCopy.value.includes('جهت استحضار و اقدام دلخواه'));
  assert.ok(appendDemoCopyRecipient('', DEMO_LETTER_CONTACTS[1], 'ر'.repeat(100)).value.endsWith('ر'.repeat(60)));
  assert.ok(ccAddition.value.startsWith('رونوشت دستی' + String.fromCharCode(10)) && ccAddition.value.includes('جهت اطلاع'));
  assert.equal(appendDemoCopyRecipient(ccAddition.value, DEMO_LETTER_CONTACTS[0], 'جهت اطلاع').status, 'duplicate');
  assert.equal(appendDemoCopyRecipient(ccAddition.value, DEMO_LETTER_CONTACTS[0], 'جهت اقدام').status, 'added');
  const fullCc = 'الف'.repeat(DEMO_CC_MAX);
  assert.deepEqual(appendDemoCopyRecipient(fullCc, DEMO_LETTER_CONTACTS[0], ''), { value: fullCc, status: 'full' });
  const structure = normalizeDemoLetterStructure({ enabled: true, organization: 'سازمان فرضی', motto: 'شعار فرضی', salutation: 'سرکار خانم', recipientRole: 'مدیر نمونه', signerName: 'امضاکننده نمایشی', signerRole: 'سمت فرضی' });
  assert.equal(normalizeDemoLetterStructure({ enabled: 'true', organization: 'الف'.repeat(130), motto: null }).enabled, false);
  assert.equal(normalizeDemoLetterStructure({ organization: 'الف'.repeat(130) }).organization.length, 120);
  assert.equal(normalizeDemoLetterStructure(null).signerName, '');
  const multiSelection = { senderId: null, recipientId: null, copies: [] };
  assert.equal(demoDefaultSalutation('female'), 'سرکار خانم');
  assert.equal(demoDefaultSalutation('male'), 'جناب آقای');
  assert.equal(demoDefaultSalutation('unknown'), '');
  const recA = demoRecipientFromContact(DEMO_LETTER_CONTACTS[0]);
  const recB = demoRecipientFromContact(DEMO_LETTER_CONTACTS[1]);
  const external = { key: 'external:1', kind: 'external', name: 'سازمان بیرونی نمونه', role: 'واحد فرضی' };
  const multiRecipients = [recA, recB, external];
  const address = demoRecipientAddressParagraphs(multiRecipients, '');
  // Probe only a single local name; failures and privacy restrictions remain inconclusive.
  const seenFontSources = [];
  class PresentFont { constructor(family, source) { seenFontSources.push([family, source]); } load() { return Promise.resolve(); } }
  class AbsentFont { load() { return Promise.reject(new Error('not available')); } }
  class BlockedFont { constructor() { throw new Error('blocked'); } }
  class SlowFont { load() { return new Promise(() => {}); } }
  assert.equal(await probeDemoLocalMitra(PresentFont), 'available');
  assert.deepEqual(seenFontSources, [['__letter_local_mitra_probe__', 'local("B Mitra")']]);
  assert.equal(await probeDemoLocalMitra(AbsentFont), 'unconfirmed');
  assert.equal(await probeDemoLocalMitra(BlockedFont), 'unconfirmed');
  assert.equal(await probeDemoLocalMitra(SlowFont, 1), 'unconfirmed');
  assert.equal(await probeDemoLocalMitra(undefined), 'unsupported');
  assert.equal(DEMO_LETTER_TEMPLATE.font, 'B Mitra');
  assert.equal(DEMO_LETTER_TEMPLATE.bodyPt, 13.5);
  assert.equal(DEMO_LETTER_TEMPLATE.addressPt, 14);
  assert.equal(DEMO_LETTER_TEMPLATE.copyPt, 12);
  assert.equal(demoCopyHasHeading('رونوشت: مثال'), true);
  assert.equal(demoCopyHasHeading('شخص الف'), false);
  assert.equal(address[0].attrs.demoSpaceBefore, '0px');
  assert.equal(address[0].attrs.demoSpaceAfter, '0px');
  assert.ok(address[0].content[0].marks.some(mark => mark.type === 'bold'));
  assert.ok(address[0].content[0].marks.some(mark => mark.type === 'textStyle' && mark.attrs.fontFamily === 'B Mitra' && mark.attrs.fontSize === '14pt'));

  assert.equal(address[0].content[0].text, 'سرکار خانم ' + recA.name);
  assert.ok(address.some(block => block.content[0].text === 'جناب آقای ' + recB.name));
  assert.ok(address.some(block => block.content[0].text === external.name));
  assert.equal(demoRecipientAddressParagraphs([{ ...recA, salutation: 'مخاطب گرامی' }], '')[0].content[0].text, 'مخاطب گرامی ' + recA.name);

  assert.equal(demoRecipientsValid(multiRecipients, multiSelection), true);
  assert.equal(demoRecipientsValid([recA, recA], multiSelection), false);
  assert.equal(recA.salutation, 'سرکار خانم');
  assert.equal(recB.salutation, 'جناب آقای');
  assert.equal(demoRecipientsValid([{ ...recA, salutation: 'عنوان دلخواه' }], multiSelection), true);
  assert.equal(demoRecipientsValid([{ ...recA, salutation: 'الف'.repeat(61) }], multiSelection), false);
  assert.equal(demoRecipientsValid([recA], { ...multiSelection, senderId: recA.contactId }), false);
  assert.equal(demoRecipientsValid([recA], { ...multiSelection, copies: [{ id: recA.contactId, line: 'x' }] }), false);
  assert.equal(demoRecipientsValid([{ ...recA, role: 'دستکاری' }], multiSelection), false);
  assert.equal(demoRecipientsValid([], multiSelection), false);
  assert.deepEqual(moveDemoRecipientKeys(['external:1', recA.key], recA.key, 'external:1'), [recA.key, 'external:1']);
  assert.equal(demoLegacyRecipients('نام قدیمی', null)[0].kind, 'manual');
  const multiEdit = { ...fakeEdit, recipient: demoRecipientSummary(multiRecipients), directorySelection: multiSelection, recipients: multiRecipients };
  const multiDraft = editInboxDemoDraft(draftLetter, multiEdit);
  assert.deepEqual(multiDraft.resource.recipients, multiRecipients);
  assert.equal(multiDraft.recipient, multiEdit.recipient);
  assert.equal(editInboxDemoDraft(draftLetter, { ...multiEdit, recipients: [recA, recA] }), draftLetter);
  assert.equal(editInboxDemoDraft(draftLetter, { ...multiEdit, recipient: 'ناسازگار' }), draftLetter);
  const contactEdit = { ...fakeEdit, sender: senderLabel, recipient: DEMO_LETTER_CONTACTS[1].name, directorySelection: selectedActors };
  const identifiedDraft = editInboxDemoDraft(draftLetter, contactEdit);
  assert.deepEqual(identifiedDraft.resource.directorySelection, selectedActors);
  assert.equal(editInboxDemoDraft(draftLetter, { ...contactEdit, directorySelection: { ...selectedActors, recipientId: 'person-a' } }), draftLetter);
  const structuredDraft = editInboxDemoDraft(draftLetter, { ...fakeEdit, structure });
  assert.deepEqual(structuredDraft.resource.structure, structure);
  assert.deepEqual(editInboxDemoDraft(structuredDraft, fakeEdit).resource.structure, structure);
  assert.equal(editInboxDemoDraft(imageLetter, { ...fakeEdit, structure }).resource.structure, undefined);

  const unchangedSigned = { sender: signedLetter.sender, recipient: signedLetter.recipient, subject: signedLetter.resource.subject, body: signedLetter.resource.body, cc: '' };
  const auditAt = '2026-12-15T12:34:00.000Z';
  assert.equal(editSignedInboxDemo(signedLetter, unchangedSigned, 'دلیل بدون تغییر', auditAt), signedLetter);
  assert.equal(editSignedInboxDemo(signedLetter, { ...contactEdit, directorySelection: { ...selectedActors, recipientId: 'person-a' } }, '', auditAt), signedLetter);
  assert.deepEqual(editSignedInboxDemo(signedLetter, contactEdit, '', auditAt).resource.directorySelection, selectedActors);
  const multiSigned = editSignedInboxDemo(signedLetter, multiEdit, '', auditAt);
  assert.equal(multiSigned.signatureDemo.state, 'awaiting-resign');
  assert.deepEqual(multiSigned.resource.recipients, multiRecipients);
  const resignedMulti = resignInboxDemo(multiSigned, DEMO_SIGNER_ID, auditAt);
  const reordered = [recB, recA, external];
  const changedTitle = [{ ...recA, salutation: 'عنوان دلخواه' }, recB, external];
  assert.equal(editSignedInboxDemo(resignedMulti, { ...multiEdit, recipients: changedTitle }, '', auditAt).signatureDemo.state, 'awaiting-resign');
  const reorderedSigned = editSignedInboxDemo(resignedMulti, { ...multiEdit, recipients: reordered, recipient: demoRecipientSummary(reordered) }, '', auditAt);
  assert.equal(reorderedSigned.signatureDemo.state, 'awaiting-resign');
  assert.equal(editSignedInboxDemo(signedLetter, { ...unchangedSigned, directorySelection: multiSelection, recipients: demoLegacyRecipients(signedLetter.recipient, null) }, '', auditAt), signedLetter);
  const refEdited = editSignedInboxDemo(signedLetter, { ...unchangedSigned, linkedReferences: ['sample-letter-5678'] }, 'ارجاع نمونه', auditAt);
  assert.equal(refEdited.signatureDemo.state, 'awaiting-resign');
  assert.deepEqual(refEdited.resource.linkedReferences, ['sample-letter-5678']);
  assert.equal(editSignedInboxDemo(signedLetter, { ...unchangedSigned, linkedReferences: ['invalid'] }, '', auditAt), signedLetter);
  assert.equal(editSignedInboxDemo(signedLetter, { ...unchangedSigned, linkedReferences: [] }, '', auditAt), signedLetter);
  const refDraft = editInboxDemoDraft(draftLetter, { ...fakeEdit, linkedReferences: ['sample-minutes-8790'] });
  assert.deepEqual(refDraft.resource.linkedReferences, ['sample-minutes-8790']);
  assert.equal(editInboxDemoDraft(draftLetter, { ...fakeEdit, linkedReferences: ['invalid'] }), draftLetter);
  const structuredSigned = editSignedInboxDemo(signedLetter, { ...unchangedSigned, structure }, '', auditAt);
  assert.deepEqual(structuredSigned.resource.structure, structure);
  assert.equal(structuredSigned.signatureDemo.state, 'awaiting-resign');
  assert.equal(structuredSigned.signatureDemo.events[0].invalidated, true);
  assert.equal(editSignedInboxDemo(signedLetter, { ...unchangedSigned, structure: normalizeDemoLetterStructure(null) }, '', auditAt), signedLetter);

  assert.equal(editSignedInboxDemo(signedLetter, { ...unchangedSigned, richBody: { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: null, demoDirection: null }, content: [{ type: 'text', text: signedLetter.resource.body }] }] }, pageLayout: defaultPage }, '', auditAt), signedLetter);
  assert.equal(editSignedInboxDemo(signedLetter, { ...fakeEdit, sender: ' ' }, '', auditAt), signedLetter);
  assert.equal(editSignedInboxDemo(signedLetter, fakeEdit, '', 'not-a-date'), signedLetter);
  assert.equal(editSignedInboxDemo(draftLetter, fakeEdit, '', auditAt), draftLetter);
  const unchangedWithAttachments = { sender: signedLetter.sender, recipient: signedLetter.recipient, subject: signedLetter.resource.subject, body: signedLetter.resource.body, cc: signedLetter.resource.cc ?? '' };
  assert.equal(editSignedInboxDemo(signedLetter, { ...unchangedWithAttachments, attachments: signedLetter.resource.attachments }, '', auditAt), signedLetter);
  const signedAttachmentEdit = editSignedInboxDemo(signedLetter, { ...unchangedWithAttachments, attachments: [] }, '', auditAt);
  assert.equal(signedAttachmentEdit.signatureDemo.state, 'awaiting-resign');
  assert.equal(signedAttachmentEdit.signatureDemo.events.at(-1).invalidated, true);
  const editedSigned = editSignedInboxDemo(signedLetter, fakeEdit, ' تصحیح نمونه ', auditAt);
  assert.equal(editedSigned.signatureDemo.state, 'awaiting-resign');
  assert.equal(editedSigned.registrationNumber, signedLetter.registrationNumber);
  assert.equal(editedSigned.signatureDemo.signerName, signedLetter.signatureDemo.signerName);
  assert.equal(editedSigned.signatureDemo.events.length, 1);
  assert.deepEqual(editedSigned.signatureDemo.events[0], { type: 'edit', actor: 'ویرایشگر نمونه', at: auditAt, reason: 'تصحیح نمونه', invalidated: true });
  assert.equal(editedSigned.resource.body, fakeEdit.body);
  assert.ok(!JSON.stringify(editedSigned.signatureDemo).includes(signedLetter.resource.body));
  assert.equal(resignInboxDemo(editedSigned, 'wrong-signer', auditAt), editedSigned);
  const editedAgain = editSignedInboxDemo(editedSigned, { ...fakeEdit, body: 'متن دیگر' }, '', auditAt);
  assert.equal(editedAgain.signatureDemo.events[1].invalidated, false);
  assert.equal(editedAgain.signatureDemo.events[1].reason, undefined);
  const resigned = resignInboxDemo(editedAgain, DEMO_SIGNER_ID, auditAt);
  assert.equal(resigned.signatureDemo.state, 'signed');
  assert.equal(resigned.signatureDemo.events[2].actor, signedLetter.signatureDemo.signerName);
  assert.equal(resignInboxDemo(resigned, DEMO_SIGNER_ID, auditAt), resigned);
  assert.equal(editSignedInboxDemo(resigned, { ...fakeEdit, body: 'تغییر پس از امضا' }, '', auditAt).signatureDemo.events[3].invalidated, true);

  const pagedDraft = editInboxDemoDraft(draftLetter, { ...fakeEdit, pageLayout: customizedPage });
  assert.deepEqual(pagedDraft.resource.pageLayout, customizedPage);
  const pageNumberDraft = editInboxDemoDraft(draftLetter, { ...fakeEdit, pageLayout: { ...customizedPage, showPageNumber: true } });
  assert.equal(pageNumberDraft.resource.pageLayout.showPageNumber, true);
  assert.equal(normalizeDemoPageLayout(JSON.parse(JSON.stringify(pageNumberDraft.resource.pageLayout))).showPageNumber, true);
  assert.equal(editInboxDemoDraft(signedLetter, { ...fakeEdit, pageLayout: { ...customizedPage, showPageNumber: true } }), signedLetter);

  assert.deepEqual(editInboxDemoDraft(pagedDraft, fakeEdit).resource.pageLayout, customizedPage);
  assert.equal(editInboxDemoDraft(signedLetter, { ...fakeEdit, pageLayout: customizedPage }), signedLetter);
  assert.equal(editInboxDemoDraft(imageLetter, { ...fakeEdit, pageLayout: customizedPage }).resource.pageLayout, undefined);

  assert.equal(editInboxDemoDraft(draftLetter, fakeEdit).sender, 'سمت اصلاح‌شده فرضی');
  assert.equal(editInboxDemoDraft(draftLetter, { ...fakeEdit, sender: ' ' }), draftLetter);
  assert.equal(editInboxDemoDraft(imageLetter, fakeEdit).resource.body, '');
  const letterSchema = demoLetterSchema();
  const initialInlineDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('متن اصلی'));
  let inlineState = EditorState.create({ doc: initialInlineDoc, plugins: [history()] });
  const insertedInline = insertDemoInlineRecipient(inlineState.tr, demoRecipientFromContact(DEMO_LETTER_CONTACTS[0]), '');
  inlineState = inlineState.apply(insertedInline);
  inlineState = inlineState.apply(closeHistory(inlineState.tr));
  assert.equal(inlineState.doc.child(0).textContent, 'سرکار خانم ' + DEMO_LETTER_CONTACTS[0].name);
  assert.equal(inlineState.doc.child(1).textContent, DEMO_LETTER_CONTACTS[0].role);
  assert.equal(inlineState.doc.child(2).textContent, 'متن اصلی');
  assert.equal(undo(inlineState, transaction => { inlineState = inlineState.apply(transaction); }), true);
  assert.ok(inlineState.doc.eq(initialInlineDoc));
  assert.equal(redo(inlineState, transaction => { inlineState = inlineState.apply(transaction); }), true);
  assert.equal(inlineState.doc.child(0).textContent, 'سرکار خانم ' + DEMO_LETTER_CONTACTS[0].name);
  // The metadata step must follow the document through both history directions.
  let historyWithRecipient = EditorState.create({ doc: initialInlineDoc, plugins: [history()] });
  const recordedPerson = demoRecipientFromContact(DEMO_LETTER_CONTACTS[0]);
  const withRecipient = insertDemoInlineRecipient(historyWithRecipient.tr, recordedPerson, '').step(new DemoRecipientHistoryStep(recordedPerson, 'add'));
  historyWithRecipient = historyWithRecipient.apply(withRecipient);
  historyWithRecipient = historyWithRecipient.apply(closeHistory(historyWithRecipient.tr));
  let historyActions = [];
  assert.equal(undo(historyWithRecipient, tr => { historyActions = tr.steps.filter(step => step instanceof DemoRecipientHistoryStep).map(step => step.action); historyWithRecipient = historyWithRecipient.apply(tr); }), true);
  assert.deepEqual(historyActions, ['remove']);
  assert.ok(historyWithRecipient.doc.eq(initialInlineDoc));
  assert.equal(redo(historyWithRecipient, tr => { historyActions = tr.steps.filter(step => step instanceof DemoRecipientHistoryStep).map(step => step.action); historyWithRecipient = historyWithRecipient.apply(tr); }), true);
  assert.deepEqual(historyActions, ['add']);
  const allowedAdd = (person, current) => !current.some(entry => entry.key === person.key);
  assert.deepEqual(applyDemoRecipientHistory([], [new DemoRecipientHistoryStep(recordedPerson, 'add')], allowedAdd), [recordedPerson]);
  assert.equal(applyDemoRecipientHistory([{ ...recordedPerson }], [new DemoRecipientHistoryStep(recordedPerson, 'remove')], allowedAdd), null);
  assert.equal(applyDemoRecipientHistory([recordedPerson], [new DemoRecipientHistoryStep(recordedPerson, 'add')], allowedAdd), null);
  let guardPeople = [];
  let guardedState = EditorState.create({ doc: initialInlineDoc, plugins: [history(), new Plugin({ filterTransaction(tr) {
    const actions = tr.steps.filter(step => step instanceof DemoRecipientHistoryStep);
    return applyDemoRecipientHistory(guardPeople, actions, allowedAdd) !== null;
  } })] });
  const guardedApply = tr => { const actions = tr.steps.filter(step => step instanceof DemoRecipientHistoryStep); const result = guardedState.applyTransaction(tr); if (result.transactions.includes(tr)) guardPeople = applyDemoRecipientHistory(guardPeople, actions, allowedAdd); guardedState = result.state; };
  guardedApply(insertDemoInlineRecipient(guardedState.tr, recordedPerson, '').step(new DemoRecipientHistoryStep(recordedPerson, 'add')));
  guardedApply(closeHistory(guardedState.tr));
  assert.equal(guardPeople.length, 1);
  undo(guardedState, guardedApply); assert.equal(guardPeople.length, 0); assert.ok(guardedState.doc.eq(initialInlineDoc));
  // A conflicting recipient must block the entire redo, including document text.
  guardPeople = [{ ...recordedPerson }];
  redo(guardedState, guardedApply); assert.ok(guardedState.doc.eq(initialInlineDoc)); assert.equal(guardPeople.length, 1);
  guardPeople = [];
  redo(guardedState, guardedApply); assert.equal(guardPeople[0], recordedPerson); assert.equal(guardedState.doc.child(0).textContent, 'سرکار خانم ' + recordedPerson.name);
  // An independently replaced entry must never be removed by undo.
  guardPeople = [{ ...recordedPerson }];
  const beforeBlockedUndo = guardedState.doc;
  undo(guardedState, guardedApply); assert.ok(guardedState.doc.eq(beforeBlockedUndo)); assert.equal(guardPeople.length, 1);
  // Repeated insertions preserve selection order before the pre-existing body.
  const personB = demoRecipientFromContact(DEMO_LETTER_CONTACTS[1]);
  let orderedState = EditorState.create({ doc: initialInlineDoc, plugins: [history()] });
  let addA = insertDemoInlineRecipient(orderedState.tr, recordedPerson, '', 0);
  let nextPosition = addA.mapping.map(0, 1);
  orderedState = orderedState.apply(addA); orderedState = orderedState.apply(closeHistory(orderedState.tr));
  let addB = insertDemoInlineRecipient(orderedState.tr, personB, '', nextPosition);
  orderedState = orderedState.apply(addB);
  assert.equal(orderedState.doc.child(0).textContent, 'سرکار خانم ' + recordedPerson.name);
  assert.equal(orderedState.doc.child(2).textContent, 'جناب آقای ' + personB.name);
  assert.equal(orderedState.doc.lastChild.textContent, 'متن اصلی');
  assert.equal(demoRecipientPromptPosition(orderedState.doc, [recordedPerson, personB], ''), orderedState.doc.child(0).nodeSize + orderedState.doc.child(1).nodeSize + orderedState.doc.child(2).nodeSize + orderedState.doc.child(3).nodeSize);
  assert.equal(demoRecipientPromptPosition(initialInlineDoc, [recordedPerson], ''), 0);
  assert.equal(demoRecipientPromptPosition(orderedState.doc, [recordedPerson, { ...recordedPerson, key: 'duplicate' }], ''), 0);
  assert.equal(demoRecipientPromptPosition(orderedState.doc, [], ''), 0);
  undo(orderedState, tr => { orderedState = orderedState.apply(tr); });
  assert.equal(orderedState.doc.child(0).textContent, 'سرکار خانم ' + recordedPerson.name);
  assert.equal(orderedState.doc.lastChild.textContent, 'متن اصلی');
  // Inserting inside a paragraph must split it, not delete the user's text.
  const positioned = insertDemoInlineRecipient(EditorState.create({ doc: initialInlineDoc }).tr, personB, '', 4);
  positioned.doc.check();
  assert.ok(positioned.doc.textContent.includes('متن'));
  assert.ok(positioned.doc.textContent.includes(' اصلی'));
  assert.ok(positioned.doc.textContent.includes(personB.name));
  assert.throws(() => insertDemoInlineRecipient(EditorState.create({ doc: initialInlineDoc }).tr, personB, '', -1));
  // The query itself is real editable text; choosing replaces only its paragraph,
  // then places the caret on the next line in the same history event.
  const queryDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('کارمند' + String.fromCodePoint(10) + 'متن نمونه'));
  let queryState = EditorState.create({ doc: queryDoc, plugins: [history()] });
  const queryEnd = queryDoc.child(0).nodeSize;
  const queryTr = replaceDemoRecipientQuery(queryState.tr, 0, queryEnd, 'کارمند', recordedPerson, '').step(new DemoRecipientHistoryStep(recordedPerson, 'add'));
  queryState = queryState.apply(queryTr); queryState.doc.check();
  assert.equal(queryState.doc.child(0).textContent, 'سرکار خانم ' + recordedPerson.name);
  assert.equal(queryState.doc.child(2).textContent, '');
  assert.equal(queryState.selection.$from.parent.textContent, '');
  assert.equal(queryState.doc.lastChild.textContent, 'متن نمونه');
  undo(queryState, tr => { queryState = queryState.apply(tr); });
  assert.ok(queryState.doc.eq(queryDoc));
  redo(queryState, tr => { queryState = queryState.apply(tr); });
  assert.equal(queryState.doc.lastChild.textContent, 'متن نمونه');
  assert.throws(() => replaceDemoRecipientQuery(EditorState.create({ doc: queryDoc }).tr, 0, queryEnd, 'متن دیگر', recordedPerson, ''));
  const roleInline = insertDemoInlineRecipient(EditorState.create({ doc: initialInlineDoc }).tr, demoRecipientFromContact(DEMO_LETTER_CONTACTS[2]), '');
  assert.equal(roleInline.doc.child(0).textContent, DEMO_LETTER_CONTACTS[2].name);

  // References use real IDs from this in-memory inbox, never access control or real links.
  assert.deepEqual(demoInlineNumberAtCursor('شماره 1234', '56 ادامه'), { query: '123456', left: 4, right: 2 });
  assert.deepEqual(demoInlineNumberAtCursor('شماره ۱۴۰۴/', '۵۶۵۴۶۷ متن'), { query: '۱۴۰۴/۵۶۵۴۶۷', left: 5, right: 6 });
  assert.equal(demoInlineNumberAtCursor('شماره ', '123456'), null);
  assert.equal(demoInlineNumberAtCursor('شماره 1', ''), null);
  assert.equal(demoInlineNumberAtCursor('1'.repeat(65), ''), null);
  assert.equal(demoInlineNumberAtCursor('/123', ''), null);
  assert.equal(searchDemoInlineLetters(inboxDemoItems, 'letter-draft', '123456')[0].item.id, 'letter-1');
  assert.equal(searchDemoInlineLetters(inboxDemoItems, 'letter-1', '۱۲۳۴۵۶').length, 0);
  assert.equal(searchDemoInlineLetters(inboxDemoItems, 'letter-draft', '۱۴۰۴/۵۶۵')[0].number, '۱۴۰۴/۵۶۵۴۶۷');
  const sameNumber = { ...inboxDemoItems[0], id: 'another-letter', title: 'دیگر', sender: 'فرستنده دیگر' };
  assert.deepEqual(searchDemoInlineLetters([...inboxDemoItems, sameNumber], 'letter-draft', '۱۲۳۴۵۶').map(result => result.item.id), ['letter-1', 'another-letter']);
  assert.equal(normalizeDemoRegistrationDate('۱۴۰۴/۳/۵'), '1404/03/05');
  assert.equal(normalizeDemoRegistrationDate('۱۴۰۴/۱۳/۰۱'), null);
  assert.equal(normalizeDemoRegistrationDate('۱۴۰۴/۰۲/۳۲'), null);
  assert.equal(normalizeDemoRegistrationDate('تاریخ نامعلوم'), null);
  assert.equal(planDemoReferenceDate(' ادامه', '۱۴۰۴/۰۳/۱۰').kind, 'insert');
  assert.equal(planDemoReferenceDate(' مورخ، ادامه', '۱۴۰۴/۰۳/۱۰').kind, 'fill');
  assert.equal(planDemoReferenceDate(' مورخ 1404/3/10 ادامه', '۱۴۰۴/۰۳/۱۰').kind, 'same');
  assert.equal(planDemoReferenceDate(' مورخ ۱۴۰۳/۰۱/۰۱ ادامه', '۱۴۰۴/۰۳/۱۰').kind, 'conflict');
  assert.equal(planDemoReferenceDate(' مورخ پانزدهم فروردین', '۱۴۰۴/۰۳/۱۰').kind, 'ambiguous');
  assert.equal(planDemoReferenceDate(' مورخ ۱۴۰۳نامشخص', '۱۴۰۴/۰۳/۱۰').kind, 'ambiguous');
  assert.equal(planDemoReferenceDate(' مورخ ' + '۱'.repeat(40), '۱۴۰۴/۰۳/۱۰').kind, 'ambiguous');
  assert.equal(planDemoReferenceDate('، مورخ ۱۴۰۳/۰۱/۰۱ ادامه', '۱۴۰۴/۰۳/۱۰').kind, 'conflict');
  assert.equal(planDemoReferenceDate(' ادامه', null).kind, 'no_date');
  assert.equal(validDemoInlineReferences([{ occurrenceId: 'ref-date', targetId: 'letter-1', number: '۱۲۳۴۵۶', registrationDate: '۱۴۰۴/۰۳/۱۰' }], 'letter-draft'), true);
  assert.equal(validDemoInlineReferences([{ occurrenceId: 'ref-date', targetId: 'letter-1', number: '۱۲۳۴۵۶', registrationDate: '۱۴۰۴/۱۳/۱۰' }], 'letter-draft'), false);
  const datedRef = { occurrenceId: 'ref-date', targetId: 'letter-1', number: '۱۲۳۴۵۶', registrationDate: '۱۴۰۴/۰۳/۱۰' };
  const datedStart = 'شماره '.length + 1;
  const originalDated = letterSchema.nodeFromJSON(demoLetterDocumentFromText('شماره 123 ادامه'));
  let datedState = EditorState.create({ doc: originalDated, plugins: [history()] }), datedRefs = [];
  const applyDated = tr => { const steps = tr.steps.filter(step => step instanceof DemoInlineReferenceStep); datedState = datedState.apply(tr); if (steps.length) datedRefs = applyDemoInlineReferenceHistory(datedRefs, steps); };
  const initialPlan = planDemoReferenceDate(' ادامه', datedRef.registrationDate);
  applyDated(insertDemoInlineReference(datedState.tr, datedStart, datedStart + 3, '123', datedRef, { suffix: ' ادامه', start: initialPlan.start, end: initialPlan.end, replacement: initialPlan.text }));
  applyDated(closeHistory(datedState.tr));
  assert.equal(datedState.doc.textContent, 'شماره ۱۲۳۴۵۶ مورخ ۱۴۰۴/۰۳/۱۰ ادامه');
  assert.deepEqual(demoInlineReferenceDateStatus(datedState.doc, datedRef, '1404/3/10'), { textMismatch: false, sourceChanged: false });
  assert.deepEqual(demoInlineReferenceDateStatus(datedState.doc, datedRef, '۱۴۰۴/۰۳/۱۱'), { textMismatch: false, sourceChanged: true });
  assert.deepEqual(demoInlineReferenceDateStatus(datedState.doc, datedRef, null), { textMismatch: false, sourceChanged: true });
  const dateStart = datedStart + datedRef.number.length + ' مورخ '.length;
  const changedDateDoc = datedState.tr.insertText('۱۴۰۳/۰۱/۰۱', dateStart, dateStart + datedRef.registrationDate.length).doc;
  assert.equal(demoInlineReferenceDateStatus(changedDateDoc, datedRef, '۱۴۰۴/۰۳/۱۰').textMismatch, true);
  assert.equal(demoInlineReferenceDateStatus(changedDateDoc, { ...datedRef, registrationDate: undefined }, '۱۴۰۴/۰۳/۱۰').textMismatch, false);
  undo(datedState, applyDated); assert.ok(datedState.doc.eq(originalDated)); assert.equal(datedRefs.length, 0);
  redo(datedState, applyDated); assert.equal(datedRefs.length, 1); assert.ok(datedState.doc.textContent.includes('مورخ ۱۴۰۴/۰۳/۱۰'));
  const existingSuffix = ' مورخ ۱۴۰۳/۰۱/۰۱ و ادامه';
  const existingDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('شماره 123' + existingSuffix));
  const conflictPlan = planDemoReferenceDate(existingSuffix, datedRef.registrationDate);
  const conflictKeep = insertDemoInlineReference(EditorState.create({ doc: existingDoc }).tr, datedStart, datedStart + 3, '123', datedRef, { suffix: existingSuffix, start: conflictPlan.start, end: conflictPlan.end, replacement: null });
  assert.equal(conflictKeep.doc.textContent, 'شماره ۱۲۳۴۵۶' + existingSuffix);
  assert.equal(demoInlineReferenceDateStatus(conflictKeep.doc, datedRef, datedRef.registrationDate).textMismatch, true);
  const conflictReplace = insertDemoInlineReference(EditorState.create({ doc: existingDoc }).tr, datedStart, datedStart + 3, '123', datedRef, { suffix: existingSuffix, start: conflictPlan.start, end: conflictPlan.end, replacement: conflictPlan.text });
  assert.equal(conflictReplace.doc.textContent, 'شماره ۱۲۳۴۵۶ مورخ ۱۴۰۴/۰۳/۱۰ و ادامه');
  assert.equal(demoInlineReferenceDateStatus(conflictReplace.doc, datedRef, datedRef.registrationDate).textMismatch, false);
  assert.throws(() => insertDemoInlineReference(EditorState.create({ doc: existingDoc }).tr, datedStart, datedStart + 3, '123', datedRef, { suffix: 'متن دیگر', start: 0, end: 0, replacement: ' مورخ' }));
  const ref = { occurrenceId: 'ref-1', targetId: 'letter-1', number: '۱۲۳۴۵۶' };
  assert.equal(validDemoInlineReferences([ref], 'letter-draft'), true);
  assert.equal(validDemoInlineReferences([ref, ref], 'letter-draft'), false);
  assert.equal(validDemoInlineReferences([ref], 'letter-1'), false);
  const refDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('شماره 123'));
  let refState = EditorState.create({ doc: refDoc, plugins: [history()] }), refs = [];
  const applyRef = tr => { const steps = tr.steps.filter(step => step instanceof DemoInlineReferenceStep); const result = refState.applyTransaction(tr); if (result.transactions.includes(tr) && steps.length) refs = applyDemoInlineReferenceHistory(refs, steps); refState = result.state; };
  const start = 'شماره '.length + 1;
  applyRef(insertDemoInlineReference(refState.tr, start, start + 3, '123', ref));
  applyRef(closeHistory(refState.tr));
  assert.equal(refs[0], ref); assert.ok(demoInlineReferenceMatches(refState.doc, ref));
  assert.equal(refState.doc.textContent, 'شماره ۱۲۳۴۵۶');
  assert.equal(demoInlineReferenceRanges(refState.doc, ref).length, 1);
  const refWord = await makeDemoWordBlob(refState.doc);
  const refXml = strFromU8(unzipSync(new Uint8Array(await refWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(refXml.includes('۱۲۳۴۵۶') && !refXml.includes('targetId'));
  assert.ok(refWord.warnings.some(w => w.includes('فقط به‌صورت متن')));
  undo(refState, applyRef); assert.equal(refs.length, 0); assert.ok(refState.doc.eq(refDoc));
  redo(refState, applyRef); assert.equal(refs.length, 1); assert.ok(demoInlineReferenceMatches(refState.doc, ref));
  const range = demoInlineReferenceRanges(refState.doc, ref)[0];
  applyRef(refState.tr.insertText('9999', range.from, range.to));
  assert.equal(refs.length, 1); assert.equal(demoInlineReferenceMatches(refState.doc, ref), false);
  applyRef(detachDemoInlineReference(refState.tr, ref)); applyRef(closeHistory(refState.tr));
  assert.equal(refs.length, 0); assert.ok(refState.doc.textContent.includes('9999'));
  undo(refState, applyRef); assert.equal(refs.length, 1); assert.equal(demoInlineReferenceMatches(refState.doc, ref), false);
  assert.throws(() => insertDemoInlineReference(refState.tr, start, start + 4, 'bad', ref));
  assert.throws(() => reattachDemoInlineReference(refState.tr.setSelection(TextSelection.create(refState.doc, start, start + 4)), ref));
  applyRef(refState.tr.insertText('123456', start, start + 4)); applyRef(closeHistory(refState.tr));
  const selectedRef = refState.tr.setSelection(TextSelection.create(refState.doc, start, start + 6));
  applyRef(reattachDemoInlineReference(selectedRef, ref)); applyRef(closeHistory(refState.tr));
  assert.ok(demoInlineReferenceMatches(refState.doc, ref)); assert.equal(refs[0].targetId, 'letter-1');
  undo(refState, applyRef); assert.equal(demoInlineReferenceMatches(refState.doc, ref), false); assert.equal(refs.length, 1);
  redo(refState, applyRef); assert.ok(demoInlineReferenceMatches(refState.doc, ref));
  const otherRef = { occurrenceId: 'ref-2', targetId: 'letter-image', number: '۱۲۳۴۵۶' };
  assert.throws(() => reattachDemoInlineReference(refState.tr.setSelection(TextSelection.create(refState.doc, start, start + 6)), otherRef));


  // DOCX declares the Persian font and complex-script sizes; the font is not embedded.
  const addressDoc = letterSchema.nodeFromJSON({ type: 'doc', content: demoRecipientAddressParagraphs([recordedPerson], '') });
  const addressWord = await makeDemoWordBlob(addressDoc);
  const addressZip = unzipSync(new Uint8Array(await addressWord.blob.arrayBuffer()));
  const addressXml = strFromU8(addressZip['word/document.xml']);
  const defaultStylesXml = strFromU8(addressZip['word/styles.xml']);
  assert.ok(addressXml.includes('w:cs="B Mitra"'));
  assert.ok(addressXml.includes('<w:bCs'));
  assert.ok(addressXml.includes('<w:szCs w:val="28"'));
  assert.ok(defaultStylesXml.includes('w:cs="B Mitra"'));
  assert.ok(defaultStylesXml.includes('<w:szCs w:val="27"'));
  assert.ok(addressWord.warnings.some(warning => warning.includes('B Mitra')));
  const encoder = new TextEncoder();
  const plainInput = 'متن فارسی' + String.fromCodePoint(13, 10) + '<img src=x>' + String.fromCodePoint(13) + 'پایان';
  const decodedPlain = decodeDemoPlainText(encoder.encode(plainInput));
  assert.equal(decodedPlain, 'متن فارسی' + String.fromCodePoint(10) + '<img src=x>' + String.fromCodePoint(10) + 'پایان');
  const plainImportDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText(decodedPlain)); plainImportDoc.check();
  assert.equal(plainImportDoc.child(1).textContent, '<img src=x>');
  assert.equal(plainImportDoc.child(1).child(0).type.name, 'text');
  assert.equal(exportDemoPlainText(plainImportDoc), decodedPlain);
  assert.equal(decodeDemoPlainText(encoder.encode(String.fromCodePoint(0xfeff) + 'نمونه')), 'نمونه');
  assert.throws(() => decodeDemoPlainText(new Uint8Array([])));
  assert.throws(() => decodeDemoPlainText(new Uint8Array([0xff, 0xff])));
  assert.throws(() => decodeDemoPlainText(encoder.encode('الف' + String.fromCodePoint(0) + 'ب')));
  assert.throws(() => decodeDemoPlainText(new Uint8Array(DEMO_TEXT_FILE_MAX_BYTES + 1)));
  assert.throws(() => decodeDemoPlainText(encoder.encode('x' + (String.fromCodePoint(10) + 'x').repeat(DEMO_TEXT_FILE_MAX_LINES))));
  assert.equal(decodeDemoPlainText(encoder.encode('x' + (String.fromCodePoint(10) + 'x').repeat(DEMO_TEXT_FILE_MAX_LINES - 1))).split(String.fromCodePoint(10)).length, DEMO_TEXT_FILE_MAX_LINES);

  const sampleStatText = 'می' + String.fromCodePoint(0x200c) + 'روم خانه' + String.fromCodePoint(10) + '😀!';
  const statResult = demoTextStats(sampleStatText);
  assert.equal(statResult.words, 2);
  assert.equal(statResult.characters, Array.from(sampleStatText).length);
  assert.equal(demoTextStats('۱۲۳، ۴۵۶').words, 2);
  assert.equal(demoTextStats('😀 !').words, 0);
  assert.equal(demoTextStats('الف' + String.fromCodePoint(0xfffc) + 'ب').words, 2);
  assert.equal(demoTextStats('الف' + String.fromCodePoint(0xfffc) + 'ب').characters, 4);
  const statsDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'اول' }, { type: 'hardBreak' }, { type: 'text', text: 'دوم' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'سوم' }] }] });
  assert.equal(demoTextStats(demoDocumentText(statsDoc)).words, 3);
  assert.equal(demoDocumentText(statsDoc).split(String.fromCodePoint(10)).length, 3);
  assert.equal(exportDemoPlainText(statsDoc).split(String.fromCodePoint(10)).length, 3);
  const statsSelection = TextSelection.create(statsDoc, 1, 4);
  assert.equal(demoSelectedText(statsDoc, statsSelection), 'اول');
  assert.equal(demoSelectedText(statsDoc, TextSelection.create(statsDoc, 1)), null);

  assert.equal(normalizeDemoSearch('كيك ۱۲٣ ABC'), 'کیک 123 abc');
  assert.equal(normalizeDemoSearch('می\u200cروم'), 'می\u200cروم');
  const searchDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'سلا', marks: [{ type: 'bold' }] }, { type: 'text', text: 'م كی ۱۲' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'سلام کی 12' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'یک' }, { type: 'hardBreak' }, { type: 'text', text: 'دو' }] },
  ] });
  const searchMatches = findDemoLetterMatches(searchDoc, 'سلام کی 12');
  assert.equal(searchMatches.matches.length, 2);
  assert.equal(searchMatches.truncated, false);
  assert.equal(findDemoLetterMatches(searchDoc, 'یکدو').matches.length, 0);
  assert.equal(findDemoLetterMatches(searchDoc, '۱۲سلام').matches.length, 0);
  assert.equal(findDemoLetterMatches(searchDoc, 'سلام', 1).truncated, true);
  assert.equal(findDemoLetterMatches(searchDoc, '').matches.length, 0);
  assert.equal(findDemoLetterMatches(searchDoc, 'x'.repeat(101)).matches.length, 0);
  const navigationMatches = findDemoLetterMatches(searchDoc, 'سلام').matches;
  assert.equal(navigateDemoLetterMatch([], 0, 0, 1), -1);
  assert.equal(navigateDemoLetterMatch(navigationMatches, 0, 0, 1), 0);
  assert.equal(navigateDemoLetterMatch(navigationMatches, 0, 0, -1), 1);
  assert.equal(navigateDemoLetterMatch(navigationMatches, navigationMatches[0].from, navigationMatches[0].to, 1), 1);
  assert.equal(navigateDemoLetterMatch(navigationMatches, navigationMatches[0].from, navigationMatches[0].to, -1), 1);
  assert.equal(navigateDemoLetterMatch(navigationMatches, navigationMatches[0].to, navigationMatches[0].to, 1), 1);
  assert.equal(navigateDemoLetterMatch(navigationMatches, searchDoc.content.size, searchDoc.content.size, 1), 0);
  let highlightState = EditorState.create({ doc: searchDoc, plugins: [history(), demoSearchHighlightPlugin()] });
  const originalSearchJSON = highlightState.doc.toJSON();
  highlightState = highlightState.apply(highlightState.tr.setMeta(demoSearchHighlightKey, 'سلام').setMeta('addToHistory', false));
  let highlightPluginState = demoSearchHighlightKey.getState(highlightState);
  assert.equal(highlightPluginState.matches.length, 2);
  assert.equal(highlightPluginState.decorations.find().length, 2);
  assert.deepEqual(highlightState.doc.toJSON(), originalSearchJSON);
  highlightState = highlightState.apply(highlightState.tr.setSelection(TextSelection.create(highlightState.doc, navigationMatches[0].from, navigationMatches[0].to)));
  highlightPluginState = demoSearchHighlightKey.getState(highlightState);
  assert.ok(highlightPluginState.decorations.find()[0].type.attrs.class.includes('letter-search-match-active'));
  assert.ok(!highlightPluginState.decorations.find()[1].type.attrs.class.includes('letter-search-match-active'));
  highlightState = highlightState.apply(highlightState.tr.insertText('تغییر', navigationMatches[0].from, navigationMatches[0].to));
  assert.equal(demoSearchHighlightKey.getState(highlightState).matches.length, 1);
  assert.equal(undo(highlightState, transaction => { highlightState = highlightState.apply(transaction); }), true);
  assert.equal(demoSearchHighlightKey.getState(highlightState).matches.length, 2);
  assert.deepEqual(highlightState.doc.toJSON(), originalSearchJSON);
  highlightState = highlightState.apply(highlightState.tr.setMeta(demoSearchHighlightKey, '').setMeta('addToHistory', false));
  assert.equal(demoSearchHighlightKey.getState(highlightState).decorations.find().length, 0);
  assert.equal(undo(highlightState, transaction => { highlightState = highlightState.apply(transaction); }), false);

  let replaceState = EditorState.create({ doc: searchDoc, plugins: [history()] });
  const replacementTr = replaceState.tr;
  assert.equal(replaceDemoLetterMatches(replacementTr, searchMatches.matches, 'درود'), true);
  replaceState = replaceState.apply(replacementTr);
  assert.equal(replaceState.doc.child(0).textContent, 'درود');
  assert.equal(replaceState.doc.child(1).textContent, 'درود');
  assert.equal(replaceState.doc.child(0).child(0).marks.some(mark => mark.type.name === 'bold'), true);
  assert.equal(undo(replaceState, transaction => { replaceState = replaceState.apply(transaction); }), true);
  assert.deepEqual(replaceState.doc.toJSON(), searchDoc.toJSON());
  assert.equal(replaceDemoLetterMatches(replaceState.tr, [{ from: 4, to: 8 }, { from: 5, to: 9 }], 'x'), false);
  assert.equal(replaceDemoLetterMatches(replaceState.tr, searchMatches.matches, 'x'.repeat(501)), false);
  let groupedSearch = EditorState.create({ doc: letterSchema.nodeFromJSON(demoLetterDocumentFromText('متن')), plugins: [history()] });
  groupedSearch = groupedSearch.apply(groupedSearch.tr.insertText(' الف', 4));
  const groupedMatches = findDemoLetterMatches(groupedSearch.doc, 'متن').matches;
  const isolatedReplace = closeHistory(groupedSearch.tr);
  assert.equal(replaceDemoLetterMatches(isolatedReplace, groupedMatches, 'نامه'), true);
  groupedSearch = groupedSearch.apply(isolatedReplace);
  groupedSearch = groupedSearch.apply(closeHistory(groupedSearch.tr));
  groupedSearch = groupedSearch.apply(groupedSearch.tr.insertText(' ب', groupedSearch.doc.content.size - 1));
  assert.equal(undo(groupedSearch, transaction => { groupedSearch = groupedSearch.apply(transaction); }), true);
  assert.equal(groupedSearch.doc.textContent.includes(' ب'), false);
  assert.equal(undo(groupedSearch, transaction => { groupedSearch = groupedSearch.apply(transaction); }), true);
  assert.equal(groupedSearch.doc.textContent, 'متن الف');


  assert.equal(demoImageFileAllowed('image/jpeg', DEMO_IMAGE_MAX_BYTES), true);
  assert.equal(demoImageFileAllowed('image/jpeg', DEMO_IMAGE_MAX_BYTES + 1), false);
  assert.equal(demoImageFileAllowed('image/svg+xml', 10), false);
  assert.equal(demoImageFileAllowed('image/png', 0), false);
  assert.equal(demoImageDataUrlAllowed('data:image/png;base64,aGVsbG8='), true);
  assert.equal(demoImageDataUrlAllowed('https://example.test/image.png'), false);
  assert.equal(demoImageDataUrlAllowed('data:image/svg+xml;base64,aGVsbG8='), false);
  assert.equal(demoImageDataUrlAllowed('data:image/png;base64,@@@@'), false);
  const imageDocument = { type: 'doc', content: [{ type: 'paragraph' }, { type: 'image', attrs: { src: 'data:image/png;base64,aGVsbG8=', alt: 'تصویر نمونه', width: 320 } }] };
  assert.equal(countDemoLetterImages(imageDocument), 1);
  assert.equal(countDemoLetterImages(demoLetterDocumentFromText('نمونه')), 0);
  const imgDoc = letterSchema.nodeFromJSON(imageDocument); imgDoc.check();
  assert.equal(demoTextStats(demoDocumentText(imgDoc)).words, 0);
  assert.equal(demoDocumentText(imgDoc).includes('تصویر نمونه'), false);
  assert.equal(exportDemoPlainText(imgDoc).includes('تصویر نمونه'), false);
  assert.equal(exportDemoPlainText(imgDoc).includes('data:image'), false);
  const imgNode = imgDoc.child(1);
  assert.equal(imgNode.attrs.alt, 'تصویر نمونه');
  assert.equal(letterSchema.nodes.image.spec.toDOM(imgNode)[1].src, 'data:image/png;base64,aGVsbG8=');
  const unsafeImage = letterSchema.nodeFromJSON({ type: 'image', attrs: { src: 'https://example.test/pixel.png' } });
  assert.equal(letterSchema.nodes.image.spec.toDOM(unsafeImage)[1].src, undefined);
  assert.equal((letterSchema.nodes.image.spec.parseDOM ?? []).length, 0);

  assert.equal(DEMO_SYMBOLS.find(symbol => symbol.label === 'نیم‌فاصله').text, '\u200c');
  assert.equal(DEMO_SYMBOLS.find(symbol => symbol.label === 'فاصله نشکن').text, '\u00a0');
  const blockDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('اول\\nدوم'));
  let blockState = EditorState.create({ doc: blockDoc, selection: TextSelection.create(blockDoc, 1, blockDoc.content.size - 1), plugins: [history()] });
  let blockTransaction = blockState.tr;
  assert.equal(setDemoBlockAttribute(blockTransaction, 'demoLineHeight', '1.5'), true);
  blockState = blockState.apply(blockTransaction);
  assert.equal(blockState.doc.child(0).attrs.demoLineHeight, '1.5');
  assert.equal(blockState.doc.child(1).attrs.demoLineHeight, '1.5');
  blockTransaction = blockState.tr;
  assert.equal(setDemoBlockAttribute(blockTransaction, 'demoSpaceBefore', '8px'), true);
  assert.equal(setDemoBlockAttribute(blockTransaction, 'demoSpaceAfter', '16px'), true);
  blockState = blockState.apply(blockTransaction);
  assert.equal(blockState.doc.child(0).attrs.demoSpaceBefore, '8px');
  assert.equal(blockState.doc.child(1).attrs.demoSpaceAfter, '16px');
  assert.equal(setDemoBlockAttribute(blockState.tr, 'demoSpaceAfter', '9999px'), false);
  const spacingRendered = letterSchema.nodes.paragraph.spec.toDOM(blockState.doc.child(0));
  assert.ok(spacingRendered[1].style.includes('margin-top: 8px'));
  assert.ok(spacingRendered[1].style.includes('margin-bottom: 16px'));

  blockTransaction = blockState.tr;
  assert.equal(setDemoBlockAttribute(blockTransaction, 'demoDirection', 'ltr'), true);
  blockState = blockState.apply(blockTransaction);
  assert.equal(letterSchema.nodeFromJSON(blockState.doc.toJSON()).child(0).attrs.demoDirection, 'ltr');
  assert.equal(getDemoBlockStyle(blockState.tr), '0');
  let styleTransaction = closeHistory(blockState.tr);
  assert.equal(setDemoBlockStyle(styleTransaction, 2), true);
  blockState = blockState.apply(styleTransaction);
  assert.equal(getDemoBlockStyle(blockState.tr), '2');
  assert.equal(blockState.doc.child(0).attrs.demoDirection, 'ltr');
  assert.equal(blockState.doc.child(1).attrs.demoSpaceAfter, '16px');
  assert.equal(blockState.doc.child(0).attrs.demoLineHeight, '1.5');
  blockState.doc.check();
  assert.equal(letterSchema.nodeFromJSON(blockState.doc.toJSON()).child(0).attrs.level, 2);
  const mixedDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'عنوان' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'متن' }] }] });
  const mixedState = EditorState.create({ doc: mixedDoc, selection: TextSelection.create(mixedDoc, 1, mixedDoc.content.size - 1) });
  assert.equal(getDemoBlockStyle(mixedState.tr), 'mixed');
  const mixedTransaction = mixedState.tr;
  assert.equal(setDemoBlockStyle(mixedTransaction, 0), true);
  assert.equal(mixedTransaction.doc.child(0).type.name, 'paragraph');
  mixedTransaction.doc.check();

  assert.equal(undo(blockState, transaction => { blockState = blockState.apply(transaction); }), true);
  assert.equal(blockState.doc.child(0).type.name, 'paragraph');
  assert.equal(redo(blockState, transaction => { blockState = blockState.apply(transaction); }), true);
  assert.equal(blockState.doc.child(1).type.name, 'heading');
  styleTransaction = blockState.tr;
  assert.equal(setDemoBlockStyle(styleTransaction, 0), true);
  blockState = blockState.apply(styleTransaction);
  assert.equal(blockState.doc.child(0).attrs.demoDirection, 'ltr');

  assert.equal(setDemoBlockAttribute(blockState.tr, 'demoLineHeight', 'unsafe-value'), false);
  assert.equal(undo(blockState, transaction => { blockState = blockState.apply(transaction); }), true);
  blockState.doc.check();
  const oneLine = letterSchema.nodeFromJSON(demoLetterDocumentFromText('کاربر'));
  let symbolState = EditorState.create({ doc: oneLine, selection: TextSelection.create(oneLine, 4), plugins: [history()] });
  symbolState = symbolState.apply(symbolState.tr.insertText('\u200c'));
  assert.equal(symbolState.doc.textContent.includes('\u200c'), true);
  assert.equal(undo(symbolState, transaction => { symbolState = symbolState.apply(transaction); }), true);
  assert.equal(symbolState.doc.textContent, 'کاربر');
  const listDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'bulletList', content: [
    { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'یک' }] }] },
    { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'دو' }] }] },
  ] }] });
  const listBlockState = EditorState.create({ doc: listDoc, selection: TextSelection.create(listDoc, 3) });
  const unsupportedListHeading = listBlockState.tr;
  assert.equal(setDemoBlockStyle(unsupportedListHeading, 1), false);
  listBlockState.doc.check();
  let secondListPos = -1, listItemsSeen = 0;
  listDoc.descendants((node, pos) => { if (node.type.name === 'listItem' && ++listItemsSeen === 2) secondListPos = pos; });
  let listState = EditorState.create({ doc: listDoc, selection: TextSelection.create(listDoc, secondListPos + 2) });
  assert.equal(sinkListItem(letterSchema.nodes.listItem)(listState, transaction => { listState = listState.apply(transaction); }), true);
  assert.equal(listState.doc.child(0).child(0).child(1).type.name, 'bulletList');
  assert.equal(liftListItem(letterSchema.nodes.listItem)(listState, transaction => { listState = listState.apply(transaction); }), true);
  assert.equal(listState.doc.child(0).childCount, 2);
  const styledList = listState.doc.child(0).type.create({ ...listState.doc.child(0).attrs, demoListStyle: 'square' }, listState.doc.child(0).content);
  const styledListDoc = letterSchema.nodes.doc.create(null, [styledList]); styledListDoc.check();
  const savedList = letterSchema.nodeFromJSON(styledListDoc.toJSON());
  assert.equal(savedList.child(0).attrs.demoListStyle, 'square');
  assert.ok(letterSchema.nodes.bulletList.spec.toDOM(savedList.child(0))[1].style.includes('list-style-type: square'));
  const invalidList = styledList.type.create({ ...styledList.attrs, demoListStyle: 'unexpected' }, styledList.content);
  assert.equal(letterSchema.nodes.bulletList.spec.toDOM(invalidList)[1].style, undefined);
  const persianList = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'orderedList', attrs: { start: 1, demoListStyle: 'persian' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'نمونه' }] }] }] }] });
  persianList.check();
  assert.equal(persianList.child(0).attrs.demoListStyle, 'persian');
  assert.ok(letterSchema.nodes.orderedList.spec.toDOM(persianList.child(0))[1].style.includes('list-style-type: persian'));

  const fontDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'قلم نمونه', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Tahoma' } }] }] }] });
  fontDoc.check();
  assert.equal(fontDoc.child(0).child(0).marks[0].attrs.fontFamily, 'Tahoma');
  assert.ok(letterSchema.marks.textStyle.spec.toDOM(fontDoc.child(0).child(0).marks[0])[1].style.includes('font-family: Tahoma'));
  const marksDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('آزمایش متن'));
  let marksState = EditorState.create({ doc: marksDoc, selection: TextSelection.create(marksDoc, 1, 7), plugins: [history()] });
  marksState = marksState.apply(marksState.tr.addMark(1, 7, letterSchema.marks.strike.create()).addMark(1, 7, letterSchema.marks.highlight.create({ color: '#fef08a' })).addMark(1, 7, letterSchema.marks.subscript.create()));
  const clearedMarks = marksState.apply(marksState.tr.removeMark(1, 7));
  assert.equal(clearedMarks.doc.child(0).child(0).marks.length, 0);
  assert.equal(clearedMarks.doc.textContent, marksState.doc.textContent);
  const selectedMarks = marksState.doc.child(0).child(0).marks;
  assert.deepEqual(selectedMarks.map(mark => mark.type.name).sort(), ['highlight', 'strike', 'subscript']);
  const markRoundtrip = letterSchema.nodeFromJSON(marksState.doc.toJSON()); markRoundtrip.check();
  assert.equal(markRoundtrip.child(0).child(0).marks.find(mark => mark.type.name === 'highlight').attrs.color, '#fef08a');
  const highlightDom = letterSchema.marks.highlight.spec.toDOM(markRoundtrip.child(0).child(0).marks.find(mark => mark.type.name === 'highlight'));
  assert.equal(highlightDom[0], 'mark'); assert.ok(highlightDom[1].style.includes('#fef08a'));
  marksState = marksState.apply(closeHistory(marksState.tr));
  marksState = marksState.apply(marksState.tr.addMark(1, 7, letterSchema.marks.superscript.create()));
  assert.ok(marksState.doc.child(0).child(0).marks.some(mark => mark.type.name === 'superscript'));
  assert.ok(!marksState.doc.child(0).child(0).marks.some(mark => mark.type.name === 'subscript'));
  assert.equal(undo(marksState, transaction => { marksState = marksState.apply(transaction); }), true);
  assert.ok(marksState.doc.child(0).child(0).marks.some(mark => mark.type.name === 'subscript'));
  assert.ok(!marksState.doc.child(0).child(0).marks.some(mark => mark.type.name === 'superscript'));
  assert.equal(redo(marksState, transaction => { marksState = marksState.apply(transaction); }), true);
  assert.ok(marksState.doc.child(0).child(0).marks.some(mark => mark.type.name === 'superscript'));



  const tableCell = (kind, text) => ({ type: kind, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
  const tableDocument = { type: 'doc', content: [{ type: 'paragraph' }, { type: 'table', content: [
    { type: 'tableRow', content: [tableCell('tableHeader', 'عنوان'), tableCell('tableHeader', 'مقدار')] },
    { type: 'tableRow', content: [tableCell('tableCell', 'کالا'), tableCell('tableCell', '۲')] },
  ] }, { type: 'paragraph' }] };
  const checkedDoc = letterSchema.nodeFromJSON(tableDocument); checkedDoc.check();
  const wordSnapshot = { doc: checkedDoc, layoutKey: demoPageLayoutKey(customizedPage) };
  assert.equal(demoWordSnapshotCurrent(wordSnapshot, checkedDoc, { ...customizedPage, margins: { ...customizedPage.margins } }), true);
  assert.equal(demoWordSnapshotCurrent(wordSnapshot, letterSchema.nodeFromJSON(tableDocument), customizedPage), false);
  assert.equal(demoWordSnapshotCurrent(wordSnapshot, checkedDoc, { ...customizedPage, footer: 'تغییر' }), false);
  assert.equal(demoWordSnapshotCurrent(wordSnapshot, checkedDoc, { ...customizedPage, showPageNumber: true }), false);
  assert.equal(demoWordSnapshotCurrent(wordSnapshot, checkedDoc, { ...customizedPage, margins: { ...customizedPage.margins, left: 25 } }), false);

  const wordSample = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2, demoDirection: 'rtl', textAlign: 'right', demoLineHeight: '1.5' }, content: [{ type: 'text', text: 'نامه <آزمایشی> &', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#b91c1c', fontSize: '16px', fontFamily: 'Tahoma' } }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'رنگ', marks: [{ type: 'highlight', attrs: { color: '#fef08a' } }] }, { type: 'hardBreak' }, { type: 'text', text: 'دوم' }] },
    ...listDoc.toJSON().content, ...tableDocument.content, ...imageDocument.content,
  ] });
  wordSample.check();
  assert.deepEqual(demoInlineGuideVisibility('', 0, ''), { recipient: true, sender: true, copy: true });
  assert.deepEqual(demoInlineGuideVisibility(' فرستنده ', 2, ' رونوشت '), { recipient: false, sender: false, copy: false });
  assert.deepEqual(demoInlineGuideVisibility('  ', 1, ' '), { recipient: false, sender: true, copy: true });
  assert.equal(demoLetterIdentifier('۱۲۳۴۵۷'), '۱۲۳۴۵۷');
  assert.equal(demoLetterIdentifier('123457'), '123457');
  assert.equal(demoLetterIdentifier('۱۲۳/۴'), null);
  assert.equal(demoLetterIdentifier('<bad>'), null);
  assert.equal(demoLetterIdentifier('1'.repeat(33)), null);
  assert.equal(filterInboxDemo(inboxDemoItems, { kind: 'all', status: 'all', query: '123457' })[0].id, 'letter-draft');
  const idWord = await makeDemoWordBlob(wordSample, undefined, { id: '۱۲۳۴۵۷', preparedAt: '2026-12-15T12:34:00.000Z' });
  const idZip = unzipSync(new Uint8Array(await idWord.blob.arrayBuffer()));
  const idXml = strFromU8(idZip['word/document.xml']);
  assert.ok(idXml.includes('شناسه نامه فرضی: ۱۲۳۴۵۷') && idXml.includes('فاقد امضای معتبر') && idXml.includes('2026-12-15T12:34:00.000Z'));
  assert.ok(idXml.indexOf('شناسه نامه فرضی: ۱۲۳۴۵۷') > idXml.indexOf('نامه &lt;آزمایشی&gt;'));
  assert.ok(idWord.warnings.some(w => w.includes('زمان تهیه فایل') && w.includes('نه چاپ')));
  const senderWord = await makeDemoWordBlob(wordSample, undefined, undefined, 'گیرنده رونوشت', 'فرستنده <الف> · مدیر نمونه');
  const senderXml = strFromU8(unzipSync(new Uint8Array(await senderWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(senderXml.indexOf('نامه &lt;آزمایشی&gt;') < senderXml.indexOf('فرستنده &lt;الف&gt;'));
  assert.ok(senderXml.indexOf('فرستنده &lt;الف&gt;') < senderXml.indexOf('مدیر نمونه') && senderXml.indexOf('مدیر نمونه') < senderXml.indexOf('رونوشت:'));
  const nameBlock = senderXml.slice(senderXml.lastIndexOf('<w:p>', senderXml.indexOf('فرستنده &lt;الف&gt;')), senderXml.indexOf('</w:p>', senderXml.indexOf('فرستنده &lt;الف&gt;')));
  const roleBlock = senderXml.slice(senderXml.lastIndexOf('<w:p>', senderXml.indexOf('مدیر نمونه')), senderXml.indexOf('</w:p>', senderXml.indexOf('مدیر نمونه')));
  assert.ok(nameBlock.includes('w:sz w:val="28"') && nameBlock.includes('w:szCs w:val="28"') && nameBlock.includes('B Mitra') && nameBlock.includes('<w:b') && nameBlock.includes('<w:bCs'));
  assert.ok(roleBlock.includes('w:sz w:val="28"') && roleBlock.includes('w:szCs w:val="28"') && roleBlock.includes('<w:b') && roleBlock.includes('<w:bCs'));
  assert.ok(roleBlock.includes('w:before="0"') && nameBlock.includes('w:after="0"'));
  const duplicateSender = await makeDemoWordBlob(wordSample, undefined, undefined, '', 'نامه <آزمایشی> · سمت');
  assert.ok(duplicateSender.warnings.some(w => w.includes('احتمال تکرار')));
  const ccWord = await makeDemoWordBlob(wordSample, undefined, undefined, 'رونوشت: گیرنده <اول> — جهت استحضار\\nگیرنده دوم — جهت اقدام');
  const ccXml = strFromU8(unzipSync(new Uint8Array(await ccWord.blob.arrayBuffer()))['word/document.xml']);
  assert.equal((ccXml.match(/رونوشت:/g) || []).length, 1);
  assert.ok(ccXml.indexOf('رونوشت:') > ccXml.indexOf('نامه &lt;آزمایشی&gt;'));
  assert.ok(ccXml.includes('گیرنده &lt;اول&gt; — جهت استحضار') && ccXml.includes('گیرنده دوم — جهت اقدام'));
  assert.ok(ccXml.includes('w:sz w:val="24"') && ccXml.includes('w:szCs w:val="24"'));
  assert.ok(/رونوشت:<\\/w:t>[\\s\\S]*?<\\/w:p>[\\s\\S]*?<w:p[ >][\\s\\S]*?گیرنده &lt;اول&gt;/u.test(ccXml));
  const copyHeadingBlock = ccXml.slice(ccXml.lastIndexOf('<w:p>', ccXml.indexOf('رونوشت:')), ccXml.indexOf('</w:p>', ccXml.indexOf('رونوشت:')));
  assert.ok(copyHeadingBlock.includes('w:sz w:val="24"') && copyHeadingBlock.includes('w:szCs w:val="24"') && copyHeadingBlock.includes('B Mitra'));
  const ccWithId = await makeDemoWordBlob(wordSample, undefined, { id: '123457', preparedAt: '2026-12-15T12:34:00.000Z' }, 'گیرنده');
  const ccWithIdXml = strFromU8(unzipSync(new Uint8Array(await ccWithId.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(ccWithIdXml.indexOf('رونوشت:') < ccWithIdXml.indexOf('شناسه نامه فرضی:'));
  const ccNoHeading = await makeDemoWordBlob(wordSample, undefined, undefined, 'گیرنده دستی');
  const ccNoHeadingXml = strFromU8(unzipSync(new Uint8Array(await ccNoHeading.blob.arrayBuffer()))['word/document.xml']);
  assert.equal((ccNoHeadingXml.match(/رونوشت:/g) || []).length, 1);
  const repeatedCc = await makeDemoWordBlob(wordSample, undefined, undefined, 'رونوشت: یک\\nرونوشت: دو');
  const repeatedXml = strFromU8(unzipSync(new Uint8Array(await repeatedCc.blob.arrayBuffer()))['word/document.xml']);
  assert.equal((repeatedXml.match(/رونوشت:/g) || []).length, 2);
  assert.ok(repeatedCc.warnings.some(w => w.includes('عنوان تکراری')));
  const emptyCc = await makeDemoWordBlob(wordSample, undefined, undefined, '  ');
  const emptyCcXml = strFromU8(unzipSync(new Uint8Array(await emptyCc.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!emptyCcXml.includes('رونوشت:'));
  const headingOnlyCc = await makeDemoWordBlob(wordSample, undefined, undefined, 'رونوشت:  ');
  const headingOnlyXml = strFromU8(unzipSync(new Uint8Array(await headingOnlyCc.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!headingOnlyXml.includes('رونوشت:')); assert.ok(headingOnlyCc.warnings.some(w => w.includes('بدون محتوای رونوشت')));
  const invalidIdWord = await makeDemoWordBlob(wordSample, undefined, { id: '<invalid>', preparedAt: 'invalid' });
  const invalidIdXml = strFromU8(unzipSync(new Uint8Array(await invalidIdWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!invalidIdXml.includes('شناسه نامه فرضی:') && invalidIdWord.warnings.some(w => w.includes('شناسه یا زمان')));
  const wordPrepared = await makeDemoWordBlob(wordSample);
  assert.ok(wordPrepared.blob.size > 0);
  assert.ok(wordPrepared.warnings.includes(DEMO_WORD_BASE_WARNING));
  assert.ok(wordPrepared.warnings.some(w => w.includes('تصاویر')));
  assert.ok(wordPrepared.warnings.some(w => w.includes('جدول')));
  assert.ok(wordPrepared.warnings.some(w => w.includes('فهرست')));
  assert.ok(wordPrepared.warnings.some(w => w.includes('برجسته')));
  assert.ok(wordPrepared.warnings.some(w => w.includes('فاصله خطوط')));
  const wordZip = unzipSync(new Uint8Array(await wordPrepared.blob.arrayBuffer()));
  assert.ok(wordZip['[Content_Types].xml']); assert.ok(wordZip['word/document.xml']);
  const portraitWordXml = strFromU8(wordZip['word/document.xml']);
  assert.ok(portraitWordXml.includes('w:w="11906"') && portraitWordXml.includes('w:h="16838"'));
  assert.ok(portraitWordXml.includes('w:orient="portrait"'));
  assert.ok(!portraitWordXml.includes('برای افزودن گیرنده کلیک کنید') && !portraitWordXml.includes('برای افزودن رونوشت کلیک کنید'));
  assert.ok(portraitWordXml.includes('w:top="1134"') && portraitWordXml.includes('w:left="1134"'));
  const preciseWord = await makeDemoWordBlob(wordSample, preciseMargins);
  const preciseXml = strFromU8(unzipSync(new Uint8Array(await preciseWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(preciseXml.includes('w:top="397"') && preciseXml.includes('w:right="1984"') && preciseXml.includes('w:bottom="2778"') && preciseXml.includes('w:left="2835"'));
  assert.ok(!portraitWordXml.includes('w:headerReference') && !portraitWordXml.includes('w:footerReference'));
  const wordPageLayout = { ...customizedPage, header: 'سربرگ <نمونه> & آزمایش' + String.fromCodePoint(1), footer: 'پایان & نمونه' };
  const wordPageSnapshot = JSON.stringify(wordPageLayout);
  const wordPage = await makeDemoWordBlob(wordSample, wordPageLayout);
  assert.equal(JSON.stringify(wordPageLayout), wordPageSnapshot);
  assert.ok(wordPage.warnings.some(w => w.includes('XML')));
  const wordPageZip = unzipSync(new Uint8Array(await wordPage.blob.arrayBuffer()));
  const pageXml = strFromU8(wordPageZip['word/document.xml']);
  const pageHeaderXml = strFromU8(wordPageZip['word/header1.xml']);
  const pageFooterXml = strFromU8(wordPageZip['word/footer1.xml']);
  assert.ok(pageXml.includes('w:w="11906"') && pageXml.includes('w:h="8391"') && pageXml.includes('w:orient="landscape"'));
  assert.ok(pageXml.includes('w:top="283"') && pageXml.includes('w:right="1701"') && pageXml.includes('w:bottom="850"') && pageXml.includes('w:left="567"'));
  assert.ok(pageXml.includes('w:header="142"') && pageXml.includes('w:footer="425"'));
  assert.ok(pageXml.includes('w:headerReference') && pageXml.includes('w:footerReference'));
  assert.ok(pageHeaderXml.includes('سربرگ &lt;نمونه&gt; &amp; آزمایش'));
  assert.ok(pageFooterXml.includes('پایان &amp; نمونه'));
  assert.ok(pageHeaderXml.includes('w:bidi') && pageFooterXml.includes('w:bidi'));
  assert.ok(!pageHeaderXml.includes(String.fromCodePoint(1)));
  assert.ok(!pageFooterXml.includes('w:fldChar') && !pageFooterXml.includes('w:instrText'));
  const numberedLayout = { ...customizedPage, footer: 'پانوشت ثابت', showPageNumber: true };
  const numberedResult = await makeDemoWordBlob(wordSample, numberedLayout);
  assert.ok(numberedResult.warnings.includes(DEMO_WORD_PAGE_FIELD_WARNING));
  assert.ok(!numberedResult.warnings.includes(DEMO_WORD_BASE_WARNING));
  const numberedZip = unzipSync(new Uint8Array(await numberedResult.blob.arrayBuffer()));
  const numberedFooter = strFromU8(numberedZip['word/footer1.xml']);
  const numberedSettings = strFromU8(numberedZip['word/settings.xml']);
  assert.ok(numberedFooter.includes('پانوشت ثابت'));
  assert.ok(numberedFooter.includes('صفحه '));
  assert.ok(numberedFooter.includes('w:instrText') && numberedFooter.includes('PAGE'));
  assert.ok(numberedFooter.includes('w:fldCharType="begin"'));
  assert.ok(numberedFooter.includes('w:fldCharType="end"'));
  assert.ok(numberedSettings.includes('w:updateFields'));
  const justNumber = await makeDemoWordBlob(wordSample, { ...defaultPage, showPageNumber: true });
  const justNumberZip = unzipSync(new Uint8Array(await justNumber.blob.arrayBuffer()));
  const justNumberFooter = strFromU8(justNumberZip['word/footer1.xml']);
  assert.ok(justNumberFooter.includes('PAGE'));
  assert.ok(!justNumberFooter.includes('>۱<') && !justNumberFooter.includes('>1<'));
  const disabledNumber = await makeDemoWordBlob(wordSample, { ...defaultPage, showPageNumber: false });
  const disabledZip = unzipSync(new Uint8Array(await disabledNumber.blob.arrayBuffer()));
  assert.ok(!disabledZip['word/footer1.xml']);


  const wordXml = strFromU8(wordZip['word/document.xml']);
  assert.ok(wordXml.includes('نامه &lt;آزمایشی&gt; &amp;'));
  assert.ok(wordXml.includes('w:line="360"') && wordXml.includes('w:lineRule="auto"'));
  assert.ok(wordXml.includes('w:bidi')); assert.ok(wordXml.includes('w:bCs'));
  assert.ok(wordXml.includes('b91c1c')); assert.ok(wordXml.includes('Tahoma'));
  assert.ok(wordXml.includes('عنوان')); assert.ok(wordXml.includes('کالا'));
  assert.ok(wordXml.includes('<w:tbl>')); assert.ok(wordXml.includes('w:bidiVisual'));
  assert.ok(wordXml.includes('w:tblHeader'));
  assert.ok(!wordPrepared.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(wordXml.includes('یک')); assert.ok(wordXml.includes('دو'));
  assert.ok(wordXml.includes('w:numPr'));
  const wordNumbering = strFromU8(wordZip['word/numbering.xml']);
  assert.ok(wordNumbering.includes('w:val="bullet"'));
  assert.ok(wordXml.includes('w:br')); assert.ok(!wordXml.includes('data:image'));
  assert.ok(!Object.keys(wordZip).some(name => name.startsWith('word/media/')));
  assert.deepEqual(demoWordParagraphSpacing({}), { invalid: false, approximate: false });
  assert.deepEqual(demoWordParagraphSpacing({ demoLineHeight: '1.15', demoSpaceBefore: '0px', demoSpaceAfter: '8px' }), { invalid: false, approximate: true, spacing: { before: 0, beforeAutoSpacing: false, after: 120, afterAutoSpacing: false, line: 276, lineRule: 'auto' } });
  assert.deepEqual(demoWordParagraphSpacing({ demoLineHeight: '99', demoSpaceBefore: '-10px', demoSpaceAfter: '24px' }), { invalid: true, approximate: true, spacing: { after: 360, afterAutoSpacing: false } });
  assert.equal(demoWordParagraphSpacing({ demoLineHeight: '1' }).spacing.line, 240);
  assert.equal(demoWordParagraphSpacing({ demoLineHeight: '2' }).spacing.line, 480);
  const spacingDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2, demoLineHeight: '1.5', demoSpaceBefore: '8px', demoSpaceAfter: '16px' }, content: [{ type: 'text', text: 'بند عنوان' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'بند پیش‌فرض' }] },
    { type: 'paragraph', attrs: { demoLineHeight: '99', demoSpaceBefore: '-10px', demoSpaceAfter: '24px' }, content: [{ type: 'text', text: 'بند نامعتبر' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', attrs: { demoLineHeight: '1.15', demoSpaceBefore: '4px' }, content: [{ type: 'text', text: 'بند فهرست' }] }] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', attrs: { demoLineHeight: '2', demoSpaceBefore: '0px', demoSpaceAfter: '24px' }, content: [{ type: 'text', text: 'بند خانه' }] }] }] }] },
  ] }); spacingDoc.check();
  const spacingWord = await makeDemoWordBlob(spacingDoc);
  const spacingXml = strFromU8(unzipSync(new Uint8Array(await spacingWord.blob.arrayBuffer()))['word/document.xml']);
  const paragraphXml = text => { const pos = spacingXml.indexOf(text); assert.ok(pos >= 0); const start = spacingXml.lastIndexOf('<w:p>', pos); const end = spacingXml.indexOf('</w:p>', pos); assert.ok(start >= 0 && end > pos); return spacingXml.slice(start, end + 6); };
  const titleSpacingXml = paragraphXml('بند عنوان');
  assert.ok(titleSpacingXml.includes('w:line="360"') && titleSpacingXml.includes('w:before="120"') && titleSpacingXml.includes('w:after="240"'));
  const defaultSpacingXml = paragraphXml('بند پیش‌فرض');
  assert.ok(!defaultSpacingXml.includes('<w:spacing'));
  const invalidSpacingXml = paragraphXml('بند نامعتبر');
  assert.ok(!invalidSpacingXml.includes('w:line=') && !invalidSpacingXml.includes('w:before=') && invalidSpacingXml.includes('w:after="360"'));
  const listSpacingXml = paragraphXml('بند فهرست');
  assert.ok(listSpacingXml.includes('w:numPr') && listSpacingXml.includes('w:line="276"') && listSpacingXml.includes('w:before="60"'));
  const cellSpacingXml = paragraphXml('بند خانه');
  assert.ok(cellSpacingXml.includes('w:line="480"') && cellSpacingXml.includes('w:before="0"') && cellSpacingXml.includes('w:after="360"'));
  assert.ok(spacingWord.warnings.some(w => w.includes('تقریبی')));
  assert.ok(spacingWord.warnings.some(w => w.includes('نامعتبر فاصله')));

  const listItem = text => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }] });
  const wordListsDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'orderedList', attrs: { start: 7, demoListStyle: 'decimal' }, content: [listItem('اول'), listItem('دوم')] },
    { type: 'orderedList', attrs: { start: 1, demoListStyle: 'lower-alpha' }, content: [listItem('سوم')] },
    { type: 'bulletList', attrs: { demoListStyle: 'circle' }, content: [listItem('چهارم')] },
    { type: 'orderedList', attrs: { start: 2, demoListStyle: 'persian' }, content: [listItem('فارسی')] },
  ] }); wordListsDoc.check();
  const wordLists = await makeDemoWordBlob(wordListsDoc);
  const listZip = unzipSync(new Uint8Array(await wordLists.blob.arrayBuffer()));
  const listXml = strFromU8(listZip['word/document.xml']);
  const numberingXml = strFromU8(listZip['word/numbering.xml']);
  const numIds = Array.from(listXml.matchAll(new RegExp('<w:numId w:val="([0-9]+)"', 'g')), match => match[1]);
  assert.equal(numIds.length, 4);
  assert.equal(numIds[0], numIds[1]); assert.notEqual(numIds[1], numIds[2]); assert.notEqual(numIds[2], numIds[3]);
  assert.ok(numberingXml.includes('w:val="decimal"'));
  assert.ok(numberingXml.includes('w:val="lowerLetter"'));
  assert.ok(numberingXml.includes('w:val="7"'));
  assert.ok(numberingXml.includes('○'));
  assert.ok(listXml.includes('۲. '));
  assert.ok(wordLists.warnings.some(w => w.includes('شماره‌گذاری فارسی')));
  assert.ok(listXml.includes('w:bCs'));
  const complexList = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'bulletList', content: [
    { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'والد' }] }, { type: 'orderedList', attrs: { start: 3 }, content: [listItem('فرزند')] }] },
  ] }] }); complexList.check();
  const complexWord = await makeDemoWordBlob(complexList);
  const complexListXml = strFromU8(unzipSync(new Uint8Array(await complexWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(complexWord.warnings.some(w => w.includes('فهرست پیچیده')));
  assert.ok(complexListXml.includes('والد') && complexListXml.includes('فرزند'));

  const wordWithoutImages = createDemoWordDocument(letterSchema.nodeFromJSON(demoLetterDocumentFromText('متن')));
  assert.equal(wordWithoutImages.warnings.some(w => w.includes('تصاویر')), false);
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const jpegBase64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCLAGVxf//Z';
  const pngUri = 'data:image/png;base64,' + pngBase64, jpegUri = 'data:image/jpeg;base64,' + jpegBase64;
  const pngInfo = demoWordRaster(pngUri), jpegInfo = demoWordRaster(jpegUri);
  assert.equal(pngInfo.type, 'png'); assert.equal(pngInfo.naturalWidth, 1); assert.equal(pngInfo.naturalHeight, 1);
  assert.equal(jpegInfo.type, 'jpg'); assert.equal(jpegInfo.naturalWidth, 2); assert.equal(jpegInfo.naturalHeight, 3);
  assert.deepEqual(demoWordImageSize(jpegInfo, 320), { width: 320, height: 480 });
  assert.deepEqual(demoWordImageSize(jpegInfo, 370), { width: 370, height: 555 });
  assert.deepEqual(demoWordImageSize(jpegInfo, 10000), { width: 480, height: 720 });
  assert.deepEqual(demoWordImageSize(jpegInfo, 320, 148), { width: 148, height: 222 });
  assert.deepEqual(demoWordImageSize(pngInfo, 160, 1), { width: 1, height: 1 });
  assert.equal(demoWordRaster('https://example.test/test.png'), null);
  assert.equal(demoWordRaster('data:image/webp;base64,' + pngBase64), null);
  assert.equal(demoWordRaster('data:image/jpeg;base64,' + pngBase64), null);
  assert.equal(demoWordRaster('data:image/png;base64,aGVsbG8='), null);
  assert.equal(demoWordRaster('data:image/png;base64,' + Buffer.from(pngInfo.data.slice(0, -12)).toString('base64')), null);
  const giantPng = pngInfo.data.slice(); giantPng[16] = 0; giantPng[17] = 0; giantPng[18] = 0xff; giantPng[19] = 0xff; giantPng[20] = 0; giantPng[21] = 0; giantPng[22] = 0xff; giantPng[23] = 0xff;
  assert.equal(demoWordRaster('data:image/png;base64,' + Buffer.from(giantPng).toString('base64')), null);
  const imageWordDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'قبل تصویر' }] },
    { type: 'image', attrs: { src: pngUri, alt: 'آزمایش & تصویر', width: 160 } },
    { type: 'image', attrs: { src: jpegUri, alt: 'تصویر دوم', width: 320 } },
    { type: 'paragraph', content: [{ type: 'text', text: 'بعد تصویر' }] },
  ] }); imageWordDoc.check();
  const imageWord = await makeDemoWordBlob(imageWordDoc);
  assert.ok(!imageWord.warnings.some(w => w.includes('وارد نمی‌شوند')));
  assert.ok(imageWord.warnings.some(w => w.includes('اندازه یا جهت تصاویر')));
  assert.ok(imageWord.warnings.some(w => w.includes('فراداده تصویر')));
  const imageZip = unzipSync(new Uint8Array(await imageWord.blob.arrayBuffer()));
  const imageXml = strFromU8(imageZip['word/document.xml']);
  const mediaFiles = Object.keys(imageZip).filter(name => name.startsWith('word/media/') && !name.endsWith('/'));
  assert.equal(mediaFiles.length, 2);
  assert.ok(mediaFiles.some(name => name.endsWith('.png') && Buffer.from(imageZip[name]).equals(Buffer.from(pngInfo.data))));
  assert.ok(mediaFiles.some(name => name.endsWith('.jpg') && Buffer.from(imageZip[name]).equals(Buffer.from(jpegInfo.data))));
  assert.ok(imageXml.includes('آزمایش &amp; تصویر')); assert.ok(imageXml.includes('تصویر دوم'));
  assert.ok(imageXml.indexOf('قبل تصویر') < imageXml.indexOf('آزمایش &amp; تصویر'));
  assert.ok(imageXml.indexOf('تصویر دوم') < imageXml.indexOf('بعد تصویر'));
  assert.ok(imageXml.includes('cx="1524000"')); assert.ok(imageXml.includes('cy="4572000"'));
  const floatingWordDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'متن نامه' }] },
    { type: 'image', attrs: { src: pngUri, alt: 'تصویر شناور', width: 160, demoFloatPosition: { x: 2500, y: 2000 } } },
  ] });
  const floatingWord = await makeDemoWordBlob(floatingWordDoc);
  const floatingXml = strFromU8(unzipSync(new Uint8Array(await floatingWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(floatingXml.includes('<wp:anchor') && floatingXml.includes('<wp:wrapNone'));
  assert.ok(floatingXml.includes('<wp:positionH relativeFrom="page"><wp:posOffset>1890000</wp:posOffset>'));
  assert.ok(floatingXml.includes('<wp:positionV relativeFrom="page"><wp:posOffset>2138400</wp:posOffset>'));
  assert.ok(floatingWord.warnings.some(w => w.includes('تصویر شناور')));
  const resizedFloatDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'image', attrs: { src: pngUri, alt: 'شناور تغییر اندازه یافته', width: 375, demoFloatPosition: { x: 2500, y: 2000 } } }] });
  const resizedFloat = await makeDemoWordBlob(resizedFloatDoc);
  const resizedFloatXml = strFromU8(unzipSync(new Uint8Array(await resizedFloat.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(resizedFloatXml.includes('<wp:anchor') && resizedFloatXml.includes('cx="3571875"') && resizedFloatXml.includes('cy="3571875"'));
  const badFloat = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'image', attrs: { src: pngUri, alt: 'نامعتبر', demoFloatPosition: { x: -1, y: 0 } } }] });
  const badFloatWord = await makeDemoWordBlob(badFloat);
  const badFloatXml = strFromU8(unzipSync(new Uint8Array(await badFloatWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!badFloatXml.includes('<wp:anchor') && badFloatWord.warnings.some(w => w.includes('موقعیت شناور نامعتبر')));
  const mixedImages = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'image', attrs: { src: pngUri, alt: 'درست', width: 160 } },
    { type: 'image', attrs: { src: 'data:image/webp;base64,' + pngBase64, alt: 'وب‌پی' } },
  ] });
  const mixedImageWord = await makeDemoWordBlob(mixedImages);
  assert.ok(mixedImageWord.warnings.some(w => w.includes('WebP')));
  assert.ok(mixedImageWord.warnings.some(w => w.includes('برخی تصاویر')));
  const mixedImageZip = unzipSync(new Uint8Array(await mixedImageWord.blob.arrayBuffer()));
  assert.equal(Object.keys(mixedImageZip).filter(name => name.startsWith('word/media/') && !name.endsWith('/')).length, 1);
  const cellImageDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'خانه با تصویر' }] }, { type: 'image', attrs: { src: pngUri, alt: 'در خانه' } }] }] }] }] });
  cellImageDoc.check();
  const cellImageWord = await makeDemoWordBlob(cellImageDoc);
  const cellImageZip = unzipSync(new Uint8Array(await cellImageWord.blob.arrayBuffer()));
  assert.ok(!cellImageWord.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(!cellImageWord.warnings.some(w => w.includes('برخی تصاویر')));
  assert.equal(Object.keys(cellImageZip).filter(name => name.startsWith('word/media/') && !name.endsWith('/')).length, 1);
  const cellImageXml = strFromU8(cellImageZip['word/document.xml']);
  const imageCellSection = cellImageXml.slice(cellImageXml.indexOf('<w:tc>'), cellImageXml.indexOf('</w:tc>'));
  assert.ok(imageCellSection.includes('خانه با تصویر') && imageCellSection.includes('در خانه') && imageCellSection.includes('w:drawing'));
  assert.ok(imageCellSection.indexOf('خانه با تصویر') < imageCellSection.indexOf('در خانه'));
  const imageCell = (alt, attrs = {}, src = pngUri) => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'متن ' + alt }] }, { type: 'image', attrs: { src, alt, width: 480 } }] });
  const multipleCellImages = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [
    imageCell('تصویر بزرگ', { colspan: 2 }), imageCell('تصویر باریک'), imageCell('تصویر وب‌پی', {}, 'data:image/webp;base64,' + pngBase64),
  ] }] }] }); multipleCellImages.check();
  const multipleImageWord = await makeDemoWordBlob(multipleCellImages, defaultDemoPageLayout());
  const multipleZip = unzipSync(new Uint8Array(await multipleImageWord.blob.arrayBuffer()));
  const multipleXml = strFromU8(multipleZip['word/document.xml']);
  assert.ok(multipleXml.includes('<w:tbl>') && multipleXml.includes('w:gridSpan w:val="2"'));
  assert.ok(!multipleImageWord.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(multipleImageWord.warnings.some(w => w.includes('WebP')) && multipleImageWord.warnings.some(w => w.includes('برخی تصاویر')));
  assert.ok(multipleXml.includes('تصویر بزرگ') && multipleXml.includes('تصویر باریک') && multipleXml.includes('متن تصویر وب‌پی'));
  assert.ok(multipleXml.includes('cx="2943225"') && multipleXml.includes('cx="1409700"'));
  assert.equal(Array.from(multipleXml.matchAll(new RegExp('<w:drawing>', 'g'))).length, 2);
  const narrowPage = normalizeDemoPageLayout({ size: 'A5', orientation: 'portrait', margins: { top: 20, right: 30, bottom: 20, left: 30 } });
  const narrowResult = await makeDemoWordBlob(multipleCellImages, narrowPage);
  const narrowXml = strFromU8(unzipSync(new Uint8Array(await narrowResult.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(narrowXml.includes('cx="1466850"') && narrowXml.includes('cx="676275"'));
  const verticalImageTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: [imageCell('تصویر ادغام عمودی', { rowspan: 2 }), { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ردیف نخست' }] }] }] },
    { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ردیف دوم' }] }] }] },
  ] }] }); verticalImageTable.check();
  const verticalImageWord = await makeDemoWordBlob(verticalImageTable);
  const verticalXml = strFromU8(unzipSync(new Uint8Array(await verticalImageWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!verticalImageWord.warnings.some(w => w.includes('جدول پیچیده') || w.includes('برخی تصاویر')));
  assert.ok(verticalXml.includes('w:vMerge w:val="restart"') && verticalXml.includes('ردیف دوم'));
  assert.equal(Array.from(verticalXml.matchAll(new RegExp('<w:drawing>', 'g'))).length, 1);

  assert.ok(multipleXml.includes('متن تصویر وب‌پی'));



  const outlineDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'عنوان اول' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'متن عادی' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'تکراری' }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'تکراری' }] }] }] }] },
    { type: 'heading', attrs: { level: 1 } },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'ن'.repeat(121) }] },
  ] }); outlineDoc.check();
  const outline = demoDocumentOutline(outlineDoc);
  assert.deepEqual(outline.entries.map(({ level, label }) => [level, label]), [[1, 'عنوان اول'], [2, 'تکراری'], [3, 'تکراری'], [1, 'عنوان بدون متن'], [2, 'ن'.repeat(120) + '…']]);
  assert.equal(outline.truncated, false); assert.ok(outline.entries[2].pos > outline.entries[1].pos);
  let outlineState = EditorState.create({ doc: outlineDoc, plugins: [history()] }); let outlineFocused = false;
  const outlineEditor = { isDestroyed: false, get state() { return outlineState; }, view: { dispatch(tr) { outlineState = outlineState.apply(tr); }, focus() { outlineFocused = true; } } };
  assert.equal(goToDemoOutlineEntry(outlineEditor, outline.entries[2]), true); assert.equal(outlineFocused, true);
  assert.equal(outlineState.selection.from, outline.entries[2].pos + 1); assert.equal(outlineState.selection.$from.parent.type.name, 'heading');
  assert.equal(undo(outlineState), false);
  const stale = { ...outline.entries[2], pos: outline.entries[1].pos };
  assert.equal(goToDemoOutlineEntry(outlineEditor, stale), false);
  outlineEditor.isDestroyed = true; assert.equal(goToDemoOutlineEntry(outlineEditor, outline.entries[0]), false);
  const manyHeadings = letterSchema.node('doc', null, Array.from({ length: DEMO_OUTLINE_LIMIT + 1 }, () => letterSchema.node('heading', { level: 1 })));
  const limitedOutline = demoDocumentOutline(manyHeadings); assert.equal(limitedOutline.entries.length, DEMO_OUTLINE_LIMIT); assert.equal(limitedOutline.truncated, true);
  const tocDoc = letterSchema.node('doc', null, [...outlineDoc.content.content, letterSchema.node('paragraph')]); tocDoc.check();
  let tocState = EditorState.create({ doc: tocDoc, selection: TextSelection.create(tocDoc, tocDoc.content.size - 1), plugins: [history()] });
  const tocPlan = planDemoTableOfContents(tocState); assert.equal(tocPlan.ok, true); assert.deepEqual(tocPlan.items.map(item => item.level), [1, 2, 3, 2]);
  assert.equal(tocPlan.items[3].text, 'ن'.repeat(121)); // no truncation from outline preview
  let tocFocused = false; const tocEditor = { isDestroyed: false, isEditable: true, get state() { return tocState; }, view: { dispatch(tr) { tocState = tocState.apply(tr); }, focus() { tocFocused = true; } } };
  assert.equal(insertDemoTableOfContents(tocEditor), true); assert.equal(tocFocused, true); tocState.doc.check();
  const tocText = tocState.doc.textBetween(0, tocState.doc.content.size, '\\n');
  assert.ok(tocText.includes('فهرست مطالب\\nسطح ۱ — عنوان اول\\nسطح ۲ — تکراری\\nسطح ۳ — تکراری'));
  assert.equal(demoDocumentOutline(tocState.doc).entries.length, outline.entries.length);
  const tocWord = await makeDemoWordBlob(tocState.doc); const tocXml = strFromU8(unzipSync(new Uint8Array(await tocWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(tocXml.includes('فهرست مطالب') && tocXml.includes('سطح ۳ — تکراری')); assert.ok(!tocXml.includes(' TOC '));
  assert.equal(undo(tocState, tr => { tocState = tocState.apply(tr); }), true); assert.deepEqual(tocState.doc.toJSON(), tocDoc.toJSON());
  assert.equal(redo(tocState, tr => { tocState = tocState.apply(tr); }), true); assert.ok(tocState.doc.textContent.includes('فهرست مطالب'));
  assert.equal(planDemoTableOfContents(EditorState.create({ doc: outlineDoc, selection: TextSelection.create(outlineDoc, 2) })).ok, false);
  const noHeadingDoc = letterSchema.node('doc', null, [letterSchema.node('paragraph')]);
  assert.equal(planDemoTableOfContents(EditorState.create({ doc: noHeadingDoc, selection: TextSelection.create(noHeadingDoc, 1) })).ok, false);
  const tooManyDoc = letterSchema.node('doc', null, [...manyHeadings.content.content, letterSchema.node('paragraph')]);
  assert.equal(planDemoTableOfContents(EditorState.create({ doc: tooManyDoc, selection: TextSelection.create(tooManyDoc, tooManyDoc.content.size - 1) })).ok, false);
  const tooLongDoc = letterSchema.node('doc', null, [letterSchema.node('heading', { level: 1 }, letterSchema.text('ن'.repeat(1001))), letterSchema.node('paragraph')]);
  assert.equal(planDemoTableOfContents(EditorState.create({ doc: tooLongDoc, selection: TextSelection.create(tooLongDoc, tooLongDoc.content.size - 1) })).ok, false);
  tocEditor.isEditable = false; assert.equal(insertDemoTableOfContents(tocEditor), false);
  const bookmarkDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'متن پیش ' }, { type: 'demoBookmark', attrs: { name: 'آغاز نامه' } }, { type: 'text', text: ' متن پس' }
  ] }] }); bookmarkDoc.check();
  assert.equal(validDemoBookmarkName('آغاز نامه'), true);
  for (const invalid of ['', ' الف ', 'a'.repeat(41), 'نام\u202e']) assert.equal(validDemoBookmarkName(invalid), false);
  assert.equal(demoBookmarks(bookmarkDoc).length, 1);
  assert.equal(demoBookmarks(bookmarkDoc)[0].name, 'آغاز نامه');
  assert.equal(canInsertDemoBookmark(EditorState.create({ doc: bookmarkDoc, selection: TextSelection.create(bookmarkDoc, 2) })), true);
  assert.equal(canInsertDemoBookmark(EditorState.create({ doc: bookmarkDoc, selection: TextSelection.create(bookmarkDoc, 2, 4) })), false);
  const bookmarkRoundtrip = letterSchema.nodeFromJSON(bookmarkDoc.toJSON()); bookmarkRoundtrip.check(); assert.deepEqual(bookmarkRoundtrip.toJSON(), bookmarkDoc.toJSON());
  const bookmarkWord = await makeDemoWordBlob(bookmarkDoc); assert.ok(bookmarkWord.warnings.some(warning => warning.includes('LetterMark_1')));
  const bookmarkXml = strFromU8(unzipSync(new Uint8Array(await bookmarkWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(bookmarkXml.includes('متن پیش') && bookmarkXml.includes('متن پس')); assert.ok(!bookmarkXml.includes('آغاز نامه'));
  assert.equal(demoWordBookmarkNames(bookmarkDoc).get(demoBookmarks(bookmarkDoc)[0].pos), 'LetterMark_1');
  const singleStart = new RegExp('<w:bookmarkStart w:name="LetterMark_1" w:id="([0-9]+)"/>').exec(bookmarkXml); assert.ok(singleStart);
  assert.ok(bookmarkXml.includes('<w:bookmarkEnd w:id="' + singleStart[1] + '"/>'));
  assert.ok(bookmarkXml.indexOf('متن پیش') < bookmarkXml.indexOf('w:name="LetterMark_1"') && bookmarkXml.indexOf('w:name="LetterMark_1"') < bookmarkXml.indexOf('متن پس'));
  const nestedBookmark = { type: 'paragraph', content: [{ type: 'text', text: 'درون' }, { type: 'demoBookmark', attrs: { name: 'داخل' } }] };
  const nestedBookmarkTable = letterSchema.nodeFromJSON({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [nestedBookmark] }] }] });
  const nestedBookmarkList = letterSchema.nodeFromJSON({ type: 'bulletList', content: [{ type: 'listItem', content: [nestedBookmark] }] });
  const markHeading = letterSchema.nodeFromJSON({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'تیتر' }, { type: 'demoBookmark', attrs: { name: 'آغاز نامه' } }] });
  const invalidBookmark = letterSchema.nodeFromJSON({ type: 'paragraph', content: [{ type: 'demoBookmark', attrs: { name: '' } }] });
  const multiBookmarkDoc = letterSchema.node('doc', null, [bookmarkDoc.firstChild, nestedBookmarkTable, bookmarkDoc.firstChild, markHeading, nestedBookmarkList, invalidBookmark]); multiBookmarkDoc.check();
  const wordNames = demoWordBookmarkNames(multiBookmarkDoc); assert.deepEqual([...wordNames.values()], ['LetterMark_1', 'LetterMark_2', 'LetterMark_3', 'LetterMark_4', 'LetterMark_5']);
  const visibleMarks = demoBookmarks(multiBookmarkDoc); assert.equal(visibleMarks.length, 5);
  assert.deepEqual(visibleMarks.map(mark => wordNames.get(mark.pos) ?? null), ['LetterMark_1', 'LetterMark_2', 'LetterMark_3', 'LetterMark_4', 'LetterMark_5']);
  const multiWord = await makeDemoWordBlob(multiBookmarkDoc); assert.ok(multiWord.warnings.some(warning => warning.includes('نشانه‌های با نام نامعتبر')));
  const multiXml = strFromU8(unzipSync(new Uint8Array(await multiWord.blob.arrayBuffer()))['word/document.xml']);
  const starts = [...multiXml.matchAll(new RegExp('<w:bookmarkStart w:name="(LetterMark_[0-9]+)" w:id="([0-9]+)"', 'g'))];
  assert.deepEqual(starts.map(match => match[1]), ['LetterMark_1', 'LetterMark_2', 'LetterMark_3', 'LetterMark_4', 'LetterMark_5']);
  assert.equal(new Set(starts.map(match => match[2])).size, 5);
  for (const match of starts) assert.equal(multiXml.split('<w:bookmarkEnd w:id="' + match[2] + '"/>').length - 1, 1);
  assert.ok(multiXml.includes('درون') && multiXml.includes('تیتر'));
  const withinTable = multiXml.slice(multiXml.indexOf('<w:tbl>'), multiXml.indexOf('</w:tbl>'));
  assert.ok(withinTable.includes('w:name="LetterMark_2"'));
  assert.ok(multiXml.indexOf('تیتر') < multiXml.indexOf('w:name="LetterMark_4"'));
  const fallbackTable = letterSchema.nodeFromJSON({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [nestedBookmark, nestedBookmarkTable.toJSON()] }] }] }); fallbackTable.check();
  const fallbackDoc = letterSchema.node('doc', null, [fallbackTable, bookmarkDoc.firstChild]); fallbackDoc.check();
  const fallbackWord = await makeDemoWordBlob(fallbackDoc); assert.ok(fallbackWord.warnings.some(warning => warning.includes('LetterMark_1') && warning.includes('ساختار تبدیل‌نشده')));
  const fallbackXml = strFromU8(unzipSync(new Uint8Array(await fallbackWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!fallbackXml.includes('w:name="LetterMark_1"') && !fallbackXml.includes('w:name="LetterMark_2"') && fallbackXml.includes('w:name="LetterMark_3"'));
  const nestedListJson = { type: 'orderedList', content: [{ type: 'listItem', content: [nestedBookmark, { type: 'bulletList', content: [{ type: 'listItem', content: [nestedBookmark] }] }, nestedBookmark] }] };
  const nestedListTable = letterSchema.nodeFromJSON({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [nestedBookmark, nestedListJson, nestedBookmark] }] }] }); nestedListTable.check();
  const nestedTopList = letterSchema.nodeFromJSON(nestedListJson); nestedTopList.check();
  const allNestedDoc = letterSchema.node('doc', null, [bookmarkDoc.firstChild, nestedListTable, nestedTopList, bookmarkDoc.firstChild]); allNestedDoc.check();
  const allNestedNames = [...demoWordBookmarkNames(allNestedDoc).values()]; assert.equal(allNestedNames.length, 10);
  const allNestedWord = await makeDemoWordBlob(allNestedDoc);
  assert.equal(allNestedWord.warnings.some(warning => warning.includes('ساختار تبدیل‌نشده') || warning.includes('نام نامعتبر')), false);
  const allNestedXml = strFromU8(unzipSync(new Uint8Array(await allNestedWord.blob.arrayBuffer()))['word/document.xml']);
  const allNestedStarts = [...allNestedXml.matchAll(new RegExp('<w:bookmarkStart w:name="(LetterMark_[0-9]+)" w:id="([0-9]+)"', 'g'))];
  assert.deepEqual(allNestedStarts.map(match => match[1]), allNestedNames);
  assert.equal(new Set(allNestedStarts.map(match => match[2])).size, allNestedNames.length);
  for (const match of allNestedStarts) assert.equal(allNestedXml.split('<w:bookmarkEnd w:id="' + match[2] + '"/>').length - 1, 1);



  const dynamicTocDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' },
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'عنوان بخش یک' }, { type: 'demoBookmark', attrs: { name: 'مرجع' } }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'عنوان بخش دو' }] }
  ] }); dynamicTocDoc.check();
  let dynamicState = EditorState.create({ doc: dynamicTocDoc, selection: TextSelection.create(dynamicTocDoc, 1), plugins: [history()] });
  let dynamicFocused = false; const dynamicEditor = { isDestroyed: false, isEditable: true, get state() { return dynamicState; }, view: { dispatch(tr) { dynamicState = dynamicState.apply(tr); }, focus() { dynamicFocused = true; } } };
  assert.equal(canInsertDemoWordToc(dynamicState), true); assert.equal(insertDemoWordToc(dynamicEditor), true); assert.equal(dynamicFocused, true); dynamicState.doc.check();
  assert.equal(dynamicState.doc.firstChild.type.name, 'demoWordTableOfContents'); assert.equal(dynamicState.doc.child(1).type.name, 'paragraph');
  assert.equal(dynamicState.selection.$from.parent.type.name, 'paragraph');
  const dynamicRoundtrip = letterSchema.nodeFromJSON(dynamicState.doc.toJSON()); dynamicRoundtrip.check(); assert.deepEqual(dynamicRoundtrip.toJSON(), dynamicState.doc.toJSON());
  assert.equal(demoDocumentOutline(dynamicState.doc).entries.length, 2);
  const dynamicWord = await makeDemoWordBlob(dynamicState.doc); assert.ok(dynamicWord.warnings.some(warning => warning.includes('فهرست پویا به‌صورت میدان Word')));
  const dynamicZip = unzipSync(new Uint8Array(await dynamicWord.blob.arrayBuffer()));
  const dynamicXml = strFromU8(dynamicZip['word/document.xml']), dynamicSettings = strFromU8(dynamicZip['word/settings.xml']);
  const slash = String.fromCharCode(92);
  assert.ok(dynamicXml.includes('TOC ' + slash + 'h ' + slash + 'o &quot;1-3&quot;'));
  assert.ok(dynamicXml.includes('<w:fldChar w:fldCharType="begin" w:dirty="true"/>'));
  assert.ok(dynamicXml.includes('<w:fldChar w:fldCharType="separate"/>') && dynamicXml.includes('<w:fldChar w:fldCharType="end"/>'));
  assert.ok(dynamicXml.includes('<w:sdt>') && dynamicSettings.includes('<w:updateFields/>'));
  const originalWord = await makeDemoWordBlob(dynamicTocDoc); const originalZip = unzipSync(new Uint8Array(await originalWord.blob.arrayBuffer()));
  assert.ok(!strFromU8(originalZip['word/settings.xml']).includes('<w:updateFields/>'));

  assert.ok(dynamicXml.indexOf('فهرست مطالب') < dynamicXml.indexOf('عنوان بخش یک'));
  assert.ok(dynamicXml.includes('برای نمایش فهرست') && dynamicXml.includes('w:name="LetterMark_1"'));
  assert.equal(undo(dynamicState, tr => { dynamicState = dynamicState.apply(tr); }), true); assert.deepEqual(dynamicState.doc.toJSON(), dynamicTocDoc.toJSON());
  assert.equal(redo(dynamicState, tr => { dynamicState = dynamicState.apply(tr); }), true); assert.equal(dynamicState.doc.firstChild.type.name, 'demoWordTableOfContents');
  assert.equal(canInsertDemoWordToc(EditorState.create({ doc: dynamicTocDoc, selection: TextSelection.create(dynamicTocDoc, 3) })), false);
  assert.equal(canInsertDemoWordToc(EditorState.create({ doc: dynamicTocDoc, selection: TextSelection.create(dynamicTocDoc, 3, 5) })), false);
  dynamicEditor.isEditable = false; assert.equal(insertDemoWordToc(dynamicEditor), false);
  const nestedWordToc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph' }, { type: 'demoWordTableOfContents' }] }] }] }] }); nestedWordToc.check();
  let nestedWordTocPos = 0; nestedWordToc.descendants((node, pos) => { if (node.type.name === 'paragraph') nestedWordTocPos = pos + 1; });
  assert.equal(canInsertDemoWordToc(EditorState.create({ doc: nestedWordToc, selection: TextSelection.create(nestedWordToc, nestedWordTocPos) })), false);
  const nestedWordTocWord = await makeDemoWordBlob(nestedWordToc); assert.ok(nestedWordTocWord.warnings.some(warning => warning.includes('خارج از بدنهٔ اصلی منتقل نمی‌شود')));
  const nestedWordTocXml = strFromU8(unzipSync(new Uint8Array(await nestedWordTocWord.blob.arrayBuffer()))['word/document.xml']); assert.ok(!nestedWordTocXml.includes('فهرست مطالب'));
  assert.ok(!strFromU8(unzipSync(new Uint8Array(await nestedWordTocWord.blob.arrayBuffer()))['word/settings.xml']).includes('<w:updateFields/>'));
  const bookmarkLinkDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'متن پیوند' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'مقصد ' }, { type: 'demoBookmark', attrs: { name: 'نقطه هدف' } }, { type: 'text', text: ' پایان' }] }
  ] }); bookmarkLinkDoc.check();
  let bookmarkLinkPos = 0; bookmarkLinkDoc.descendants((node, pos) => { if (node.type.name === 'demoBookmark') bookmarkLinkPos = pos; });
  let bookmarkLinkState = EditorState.create({ doc: bookmarkLinkDoc, selection: TextSelection.create(bookmarkLinkDoc, 1, 5), plugins: [history()] });
  let bookmarkLinkFocused = false; const bookmarkLinkView = { editable: true, get state() { return bookmarkLinkState; }, dispatch(tr) { bookmarkLinkState = bookmarkLinkState.apply(tr); }, focus() { bookmarkLinkFocused = true; } };
  assert.equal(canLinkDemoBookmarkSelection(bookmarkLinkState), true);
  assert.equal(linkDemoBookmarkSelection(bookmarkLinkView, bookmarkLinkDoc, bookmarkLinkPos, bookmarkLinkDoc.nodeAt(bookmarkLinkPos)), true);
  const bookmarkLinkId = selectedDemoBookmarkLink(bookmarkLinkState); assert.ok(/^bm_[a-f0-9]{32}$/.test(bookmarkLinkId));
  assert.equal(bookmarkLinkState.doc.nodeAt(bookmarkLinkPos).attrs.bookmarkId, bookmarkLinkId);
  assert.equal(findDemoBookmarkById(bookmarkLinkState.doc, bookmarkLinkId).pos, bookmarkLinkPos);
  assert.equal(brokenDemoBookmarkLinkCount(bookmarkLinkState.doc), 0);
  assert.equal(canLinkDemoBookmarkSelection(bookmarkLinkState), false);
  assert.equal(linkDemoBookmarkSelection(bookmarkLinkView, bookmarkLinkDoc, bookmarkLinkPos, bookmarkLinkDoc.nodeAt(bookmarkLinkPos)), false);
  const linkedDoc = bookmarkLinkState.doc;
  assert.equal(undo(bookmarkLinkState, tr => { bookmarkLinkState = bookmarkLinkState.apply(tr); }), true); assert.deepEqual(bookmarkLinkState.doc.toJSON(), bookmarkLinkDoc.toJSON());
  assert.equal(redo(bookmarkLinkState, tr => { bookmarkLinkState = bookmarkLinkState.apply(tr); }), true); assert.deepEqual(bookmarkLinkState.doc.toJSON(), linkedDoc.toJSON());
  const linkCursor = EditorState.create({ doc: linkedDoc, selection: TextSelection.create(linkedDoc, 2) });
  assert.equal(canInsertDemoBookmark(linkCursor), false); assert.equal(canInsertDemoPageBreak(linkCursor), false); assert.equal(canInsertDemoHorizontalRule(linkCursor), false);
  const linkNumberRef = { occurrenceId: 'ref-test', targetId: 'target-test', number: 'متن' };
  assert.throws(() => insertDemoInlineReference(linkCursor.tr, 1, 4, 'متن', linkNumberRef));
  assert.throws(() => reattachDemoInlineReference(linkCursor.tr.setSelection(TextSelection.create(linkedDoc, 1, 4)), linkNumberRef));
  const linkedWord = await makeDemoWordBlob(linkedDoc);
  assert.ok(!linkedWord.warnings.some(warning => warning.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')));
  const linkedXml = strFromU8(unzipSync(new Uint8Array(await linkedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(linkedXml.includes('w:name="LetterMark_1"') && linkedXml.includes('w:anchor="LetterMark_1"') && linkedXml.includes('متن'));
  const hiddenLinkTableJson = fallbackDoc.toJSON(); hiddenLinkTableJson.content[0].content[0].content[0].content[0].content[0].marks = [{ type: 'demoBookmarkLink', attrs: { targetId: bookmarkLinkId } }];
  const hiddenLinkWord = await makeDemoWordBlob(letterSchema.nodeFromJSON(hiddenLinkTableJson));
  assert.ok(hiddenLinkWord.warnings.some(warning => warning.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')));
  const missingWord = await makeDemoWordBlob(letterSchema.node('doc', null, [linkedDoc.child(0)]));
  const missingXml = strFromU8(unzipSync(new Uint8Array(await missingWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(missingWord.warnings.some(w => w.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')) && !missingXml.includes('w:hyperlink') && missingXml.includes('متن'));
  const duplicatedWord = await makeDemoWordBlob(letterSchema.node('doc', null, [linkedDoc.child(0), linkedDoc.child(1), linkedDoc.child(1)]));
  const duplicatedXml = strFromU8(unzipSync(new Uint8Array(await duplicatedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(duplicatedWord.warnings.some(w => w.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')) && !duplicatedXml.includes('w:hyperlink'));
  // A valid target inside a flattened table is not an exported Word bookmark.
  const targetInFallback = fallbackDoc.toJSON();
  targetInFallback.content[0].content[0].content[0].content[0].content.push({ type: 'demoBookmark', attrs: { name: 'هدف', bookmarkId: bookmarkLinkId } });
  const fallbackTargetDoc = letterSchema.node('doc', null, [linkedDoc.child(0), letterSchema.nodeFromJSON(targetInFallback).child(0)]);
  const fallbackTargetWord = await makeDemoWordBlob(fallbackTargetDoc);
  const fallbackTargetXml = strFromU8(unzipSync(new Uint8Array(await fallbackTargetWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(fallbackTargetWord.warnings.some(w => w.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')) && !fallbackTargetXml.includes('w:hyperlink'));
  const nestedLinksDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'جدول', marks: [{ type: 'bold' }, { type: 'demoBookmarkLink', attrs: { targetId: bookmarkLinkId } }] }] }] }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'فهرست', marks: [{ type: 'demoBookmarkLink', attrs: { targetId: bookmarkLinkId } }] }] }] }] },
    linkedDoc.toJSON().content[1]
  ] });
  const nestedLinksWord = await makeDemoWordBlob(nestedLinksDoc);
  const nestedLinksXml = strFromU8(unzipSync(new Uint8Array(await nestedLinksWord.blob.arrayBuffer()))['word/document.xml']);
  assert.equal((nestedLinksXml.match(/w:anchor="LetterMark_1"/g) || []).length, 2);
  assert.ok(nestedLinksXml.includes('<w:b/>') && !nestedLinksWord.warnings.some(w => w.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')));
  for (const targetContainer of [
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [linkedDoc.toJSON().content[1]] }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [linkedDoc.toJSON().content[1]] }] }
  ]) {
    const destinationDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [linkedDoc.toJSON().content[0], targetContainer] });
    const destinationWord = await makeDemoWordBlob(destinationDoc);
    const destinationXml = strFromU8(unzipSync(new Uint8Array(await destinationWord.blob.arrayBuffer()))['word/document.xml']);
    assert.ok(destinationXml.includes('w:anchor="LetterMark_1"') && destinationXml.includes('w:name="LetterMark_1"'));
    assert.ok(!destinationWord.warnings.some(w => w.includes('پیوندهای متن به نشانه در Word منتقل نمی‌شوند')));
  }



  assert.deepEqual(letterSchema.nodeFromJSON(linkedDoc.toJSON()).toJSON(), linkedDoc.toJSON());
  assert.equal(removeDemoBookmarkLink(bookmarkLinkView), true); assert.equal(selectedDemoBookmarkLink(bookmarkLinkState), null);
  assert.equal(undo(bookmarkLinkState, tr => { bookmarkLinkState = bookmarkLinkState.apply(tr); }), true); assert.equal(selectedDemoBookmarkLink(bookmarkLinkState), bookmarkLinkId);
  assert.equal(goToDemoBookmarkLink(bookmarkLinkView, bookmarkLinkId), true); assert.equal(bookmarkLinkFocused, true); assert.equal(bookmarkLinkState.selection.from, bookmarkLinkPos);
  const targetNode = bookmarkLinkState.doc.nodeAt(bookmarkLinkPos); bookmarkLinkState = bookmarkLinkState.apply(bookmarkLinkState.tr.delete(bookmarkLinkPos, bookmarkLinkPos + targetNode.nodeSize));
  assert.equal(brokenDemoBookmarkLinkCount(bookmarkLinkState.doc), 1); assert.equal(goToDemoBookmarkLink(bookmarkLinkView, bookmarkLinkId), false);
  const replacement = letterSchema.nodes.demoBookmark.create({ name: 'نقطه هدف', bookmarkId: 'bm_22222222222222222222222222222222' });
  bookmarkLinkState = bookmarkLinkState.apply(bookmarkLinkState.tr.insert(bookmarkLinkPos, replacement));
  assert.equal(goToDemoBookmarkLink(bookmarkLinkView, bookmarkLinkId), false); assert.equal(brokenDemoBookmarkLinkCount(bookmarkLinkState.doc), 1);
  const duplicateLinkDoc = letterSchema.node('doc', null, [linkedDoc.child(0), linkedDoc.child(1), linkedDoc.child(1)]);
  assert.equal(findDemoBookmarkById(duplicateLinkDoc, bookmarkLinkId), null); assert.equal(brokenDemoBookmarkLinkCount(duplicateLinkDoc), 1);
  const invalidDuplicate = linkedDoc.toJSON().content[1]; invalidDuplicate.content[1].attrs.name = '';
  const mixedDuplicate = letterSchema.node('doc', null, [linkedDoc.child(0), linkedDoc.child(1), letterSchema.nodeFromJSON(invalidDuplicate)]);
  assert.equal(findDemoBookmarkById(mixedDuplicate, bookmarkLinkId), null); assert.equal(brokenDemoBookmarkLinkCount(mixedDuplicate), 1);

  const changedNameDoc = linkedDoc.toJSON(); changedNameDoc.content[1].content[1].attrs.name = '';
  assert.equal(findDemoBookmarkById(letterSchema.nodeFromJSON(changedNameDoc), bookmarkLinkId), null);
  const beforeDoc = letterSchema.node('doc', null, [bookmarkLinkDoc.child(1), bookmarkLinkDoc.child(0)]); let beforeTarget = -1, beforeText = -1;
  beforeDoc.descendants((node, pos) => { if (node.type.name === 'demoBookmark') beforeTarget = pos; if (node.isText && node.text === 'متن پیوند') beforeText = pos; });
  let beforeState = EditorState.create({ doc: beforeDoc, selection: TextSelection.create(beforeDoc, beforeText, beforeText + 3), plugins: [history()] });
  const beforeView = { editable: true, get state() { return beforeState; }, dispatch(tr) { beforeState = beforeState.apply(tr); } };
  assert.equal(linkDemoBookmarkSelection(beforeView, beforeDoc, beforeTarget, beforeDoc.nodeAt(beforeTarget)), true);
  assert.equal(findDemoBookmarkById(beforeState.doc, selectedDemoBookmarkLink(beforeState)).pos, beforeTarget);
  const crossParagraphSelection = EditorState.create({ doc: bookmarkLinkDoc, selection: TextSelection.create(bookmarkLinkDoc, 1, bookmarkLinkPos) });
  assert.equal(canLinkDemoBookmarkSelection(crossParagraphSelection), false);
  const refSelectionDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '123', marks: [{ type: 'demoInlineReference', attrs: { occurrenceId: 'x', targetId: 'y' } }] }] }] });
  assert.equal(canLinkDemoBookmarkSelection(EditorState.create({ doc: refSelectionDoc, selection: TextSelection.create(refSelectionDoc, 1, 4) })), false);
  const pageBreakDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'بند قبل شکست' }] }, { type: 'demoPageBreak' },
    { type: 'paragraph', content: [{ type: 'text', text: 'بند بعد شکست' }] },
  ] }); pageBreakDoc.check();
  const pageBreakWord = await makeDemoWordBlob(pageBreakDoc);
  const pageBreakXml = strFromU8(unzipSync(new Uint8Array(await pageBreakWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(pageBreakXml.includes('<w:br w:type="page"/>'));
  assert.ok(pageBreakXml.indexOf('بند قبل شکست') < pageBreakXml.indexOf('<w:br w:type="page"') && pageBreakXml.indexOf('<w:br w:type="page"') < pageBreakXml.indexOf('بند بعد شکست'));
  assert.ok(pageBreakWord.warnings.some(w => w.includes('شکست صفحه دستی')));
  const pageBreakRoundtrip = letterSchema.nodeFromJSON(pageBreakDoc.toJSON()); pageBreakRoundtrip.check();
  assert.equal(pageBreakRoundtrip.child(1).type.name, 'demoPageBreak');
  const pageBreakDOM = letterSchema.nodes.demoPageBreak.spec.toDOM(pageBreakRoundtrip.child(1));
  assert.equal(pageBreakDOM[1]['data-demo-page-break'], 'true');
  assert.equal(canInsertDemoPageBreak(EditorState.create({ doc: pageBreakDoc, selection: TextSelection.create(pageBreakDoc, 2) })), true);
  assert.equal(canInsertDemoPageBreak(EditorState.create({ doc: pageBreakDoc, selection: TextSelection.create(pageBreakDoc, 2, 4) })), false);
  const nestedBreakDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'قبل' }] }, { type: 'demoPageBreak' }, { type: 'paragraph', content: [{ type: 'text', text: 'بعد' }] }] }] }] }] });
  nestedBreakDoc.check();
  let nestedCursor = 0; nestedBreakDoc.descendants((node, pos) => { if (node.isText && node.text === 'قبل') nestedCursor = pos + 1; });
  assert.equal(canInsertDemoPageBreak(EditorState.create({ doc: nestedBreakDoc, selection: TextSelection.create(nestedBreakDoc, nestedCursor) })), false);
  const nestedBreakWord = await makeDemoWordBlob(nestedBreakDoc);
  const nestedBreakXml = strFromU8(unzipSync(new Uint8Array(await nestedBreakWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(nestedBreakWord.warnings.some(w => w.includes('خارج از بدنه اصلی')));
  assert.ok(!nestedBreakXml.includes('<w:br w:type="page"'));
  const hrCell = { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'قبل خانه' }] }, { type: 'horizontalRule' }, { type: 'paragraph', content: [{ type: 'text', text: 'بعد خانه' }] }] };
  const hrDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'قبل خط' }] }, { type: 'horizontalRule' },
    { type: 'paragraph', content: [{ type: 'text', text: 'بعد خط' }] }, { type: 'table', content: [{ type: 'tableRow', content: [hrCell] }] },
  ] }); hrDoc.check();
  const hrWord = await makeDemoWordBlob(hrDoc);
  const hrXml = strFromU8(unzipSync(new Uint8Array(await hrWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(hrXml.indexOf('قبل خط') < hrXml.indexOf('<w:pBdr>') && hrXml.indexOf('<w:pBdr>') < hrXml.indexOf('بعد خط'));
  assert.equal((hrXml.match(/<w:pBdr>/g) || []).length, 2);
  assert.ok(hrXml.includes('<w:tc>') && hrXml.includes('قبل خانه') && hrXml.includes('بعد خانه'));
  assert.equal(hrWord.warnings.some(w => w.includes('جدول پیچیده')), false);
  assert.ok(hrWord.warnings.some(w => w.includes('خط افقی')));
  let hrTextPos = 0, hrCellPos = 0; hrDoc.descendants((node, pos) => { if (node.isText && node.text === 'قبل خط') hrTextPos = pos + 1; if (node.isText && node.text === 'قبل خانه') hrCellPos = pos + 1; });
  assert.equal(canInsertDemoHorizontalRule(EditorState.create({ doc: hrDoc, selection: TextSelection.create(hrDoc, hrTextPos) })), true);
  assert.equal(canInsertDemoHorizontalRule(EditorState.create({ doc: hrDoc, selection: TextSelection.create(hrDoc, hrCellPos) })), true);
  assert.equal(canInsertDemoHorizontalRule(EditorState.create({ doc: hrDoc, selection: TextSelection.create(hrDoc, hrTextPos, hrTextPos + 2) })), false);
  const hrRef = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '۱۲۳', marks: [{ type: 'demoInlineReference', attrs: { occurrenceId: 'r', targetId: 'a' } }] }] }] });
  assert.equal(canInsertDemoHorizontalRule(EditorState.create({ doc: hrRef, selection: TextSelection.create(hrRef, 2) })), false);
  assert.equal(canInsertDemoPageBreak(EditorState.create({ doc: hrRef, selection: TextSelection.create(hrRef, 2) })), false);
  const hrList = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'فهرست' }] }] }] }] });
  let hrListPos = 0; hrList.descendants((node, pos) => { if (node.isText) hrListPos = pos + 1; });
  assert.equal(canInsertDemoHorizontalRule(EditorState.create({ doc: hrList, selection: TextSelection.create(hrList, hrListPos) })), false);
  assert.equal(canInsertDemoPageBreak(EditorState.create({ doc: hrList, selection: TextSelection.create(hrList, hrListPos) })), false);
  const styledWordTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: [
      { type: 'tableHeader', attrs: { demoCellBackground: 'teal', demoCellBorder: 'thick', demoCellBorderColor: 'blue', demoCellBorderStyle: 'dashed', demoCellVerticalAlign: 'middle' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'سرستون' }] }] },
      { type: 'tableHeader', attrs: { demoCellBorderColor: 'red', demoCellBorderStyle: 'dotted' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'عنوان دوم' }] }] },
    ] },
    { type: 'tableRow', content: [tableCell('tableCell', 'الف'), tableCell('tableCell', 'ب')] },
  ] }] }); styledWordTable.check();
  const styledWordBlob = await makeDemoWordBlob(styledWordTable);
  const styledWordZip = unzipSync(new Uint8Array(await styledWordBlob.blob.arrayBuffer()));
  const styledWordXml = strFromU8(styledWordZip['word/document.xml']);
  assert.ok(styledWordXml.includes('<w:tbl>'));
  assert.ok(styledWordXml.includes('ccfbf1'));
  assert.ok(styledWordXml.includes('w:vAlign') && styledWordXml.includes('center'));
  assert.ok(styledWordXml.includes('w:sz="18"'));
  assert.ok(styledWordXml.includes('w:val="dashed"') && styledWordXml.includes('w:color="0369a1"'));
  assert.match(styledWordXml, /w:val="dotted"[^>]*w:color="b91c1c"[^>]*w:sz="6"/);
  assert.ok(styledWordBlob.warnings.some(w => w.includes('مرز مشترک')));
  assert.ok(styledWordXml.includes('w:bCs'));
  assert.equal(styledWordBlob.warnings.some(w => w.includes('جدول پیچیده')), false);
  const mergedWordTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 2, rowspan: 1 }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'خانه ادغام' }] }] }] },
    { type: 'tableRow', content: [tableCell('tableCell', 'اول'), tableCell('tableCell', 'دوم')] },
  ] }] }); mergedWordTable.check();
  const mergedWord = await makeDemoWordBlob(mergedWordTable);
  const mergedXml = strFromU8(unzipSync(new Uint8Array(await mergedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!mergedWord.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(mergedXml.includes('<w:tbl>') && mergedXml.includes('w:gridSpan w:val="2"'));
  assert.ok(mergedXml.includes('خانه ادغام') && mergedXml.includes('اول') && mergedXml.includes('دوم'));
  const resizedWordTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', attrs: { demoRowHeight: 90 }, content: [{ type: 'tableCell', attrs: { colspan: 2, colwidth: [120, 180] }, content: [{ type: 'paragraph' }] }] },
    { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colwidth: [120] }, content: [{ type: 'paragraph' }] }, { type: 'tableCell', attrs: { colwidth: [180] }, content: [{ type: 'paragraph' }] }] },
  ] }] });
  resizedWordTable.check();
  const resizedWord = await makeDemoWordBlob(resizedWordTable);
  const resizedXml = strFromU8(unzipSync(new Uint8Array(await resizedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(resizedXml.includes('w:tblLayout w:type="fixed"'));
  assert.ok(resizedXml.includes('w:trHeight w:val="1350" w:hRule="atLeast"'));
  assert.ok(resizedXml.includes('w:gridCol w:w="1800"') && resizedXml.includes('w:gridCol w:w="2700"'));
  assert.ok(resizedXml.includes('w:tcW w:type="dxa" w:w="4500"'));
  const mergedCell = (text, attrs = {}) => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const multiMergeDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: [mergedCell('الف', { colspan: 2, rowspan: 2, demoCellBackground: 'teal' }), mergedCell('ب', { rowspan: 3 }), mergedCell('پ')] },
    { type: 'tableRow', content: [mergedCell('ت')] },
    { type: 'tableRow', content: [mergedCell('ث', { colspan: 2 }), mergedCell('ج')] },
  ] }] }); multiMergeDoc.check();
  const multiMergeResult = await makeDemoWordBlob(multiMergeDoc);
  assert.ok(!multiMergeResult.warnings.some(w => w.includes('جدول پیچیده')));
  const multiMergeXml = strFromU8(unzipSync(new Uint8Array(await multiMergeResult.blob.arrayBuffer()))['word/document.xml']);
  const wordRows = Array.from(multiMergeXml.matchAll(new RegExp('<w:tr>([^]*?)</w:tr>', 'g')), match => match[1]);
  assert.equal(wordRows.length, 3);
  const cellsOf = row => Array.from(row.matchAll(new RegExp('<w:tc>([^]*?)</w:tc>', 'g')), match => match[1]);
  const wordRow0 = cellsOf(wordRows[0]), wordRow1 = cellsOf(wordRows[1]), wordRow2 = cellsOf(wordRows[2]);
  assert.equal(wordRow0.length, 3); assert.equal(wordRow1.length, 3); assert.equal(wordRow2.length, 3);
  assert.ok(wordRow0[0].includes('الف') && wordRow0[0].includes('w:gridSpan w:val="2"') && wordRow0[0].includes('w:vMerge w:val="restart"') && wordRow0[0].includes('ccfbf1'));
  assert.ok(wordRow0[1].includes('ب') && wordRow0[1].includes('w:vMerge w:val="restart"'));
  assert.ok(wordRow0[2].includes('پ'));
  assert.ok(wordRow1[0].includes('w:gridSpan w:val="2"') && wordRow1[0].includes('w:vMerge') && !wordRow1[0].includes('الف'));
  assert.ok(wordRow1[1].includes('w:vMerge') && wordRow1[2].includes('ت'));
  assert.ok(wordRow2[0].includes('ث') && wordRow2[0].includes('w:gridSpan w:val="2"'));
  assert.ok(wordRow2[1].includes('w:vMerge') && wordRow2[2].includes('ج'));
  const brokenMerge = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [mergedCell('خانه ناسازگار', { rowspan: 5 })] }] }] }); brokenMerge.check();
  const brokenMergeWord = await makeDemoWordBlob(brokenMerge);
  const brokenMergeXml = strFromU8(unzipSync(new Uint8Array(await brokenMergeWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(brokenMergeWord.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(!brokenMergeXml.includes('<w:tbl>') && brokenMergeXml.includes('خانه ناسازگار'));
  const tooWideTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: Array.from({ length: 101 }, (_, i) => mergedCell('ستون' + i)) }] }] });
  tooWideTable.check();
  const tooWideWord = await makeDemoWordBlob(tooWideTable);
  const tooWideXml = strFromU8(unzipSync(new Uint8Array(await tooWideWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(tooWideWord.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(!tooWideXml.includes('<w:tbl>') && tooWideXml.includes('ستون100'));


  const nestedWordTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'فهرست داخل خانه' }] }] }] }] }] }] }] });
  nestedWordTable.check();
  const nestedWord = await makeDemoWordBlob(nestedWordTable);
  const nestedXml = strFromU8(unzipSync(new Uint8Array(await nestedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!nestedWord.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(nestedXml.includes('فهرست داخل خانه'));
  assert.ok(nestedXml.includes('<w:tbl>') && nestedXml.includes('w:numPr'));
  const inCellListDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'bulletList', content: [listItem('پیش از جدول')] },
    { type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableHeader', attrs: { colspan: 2, demoCellBackground: 'sky' }, content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'عنوان خانه' }] },
        { type: 'bulletList', attrs: { demoListStyle: 'circle' }, content: [listItem('خانه یک'), listItem('خانه دو')] },
        { type: 'orderedList', attrs: { start: 4, demoListStyle: 'decimal' }, content: [listItem('عدد چهار')] },
        { type: 'image', attrs: { src: pngUri, alt: 'تصویر همراه فهرست', width: 160 } },
      ] },
      { type: 'tableCell', content: [{ type: 'bulletList', content: [listItem('فهرست دوم')] }] },
    ] }] },
    { type: 'bulletList', content: [listItem('پس از جدول')] },
  ] }); inCellListDoc.check();
  const inCellResult = await makeDemoWordBlob(inCellListDoc);
  const inCellZip = unzipSync(new Uint8Array(await inCellResult.blob.arrayBuffer()));
  const inCellXml = strFromU8(inCellZip['word/document.xml']);
  const inCellNumberingXml = strFromU8(inCellZip['word/numbering.xml']);
  assert.ok(!inCellResult.warnings.some(w => w.includes('جدول پیچیده') || w.includes('برخی تصاویر')));
  assert.ok(inCellXml.includes('w:gridSpan w:val="2"') && inCellXml.includes('e0f2fe'));
  const cellIds = Array.from(inCellXml.matchAll(new RegExp('<w:numId w:val="([0-9]+)"', 'g')), match => match[1]);
  assert.equal(cellIds.length, 6);
  assert.equal(cellIds[1], cellIds[2]);
  assert.equal(new Set([cellIds[0], cellIds[1], cellIds[3], cellIds[4], cellIds[5]]).size, 5);
  assert.ok(inCellNumberingXml.includes('○') && inCellNumberingXml.includes('w:val="4"'));
  const firstCellXml = inCellXml.slice(inCellXml.indexOf('<w:tc>'), inCellXml.indexOf('</w:tc>'));
  assert.ok(firstCellXml.includes('خانه یک') && firstCellXml.includes('عدد چهار') && firstCellXml.includes('تصویر همراه فهرست'));
  assert.ok(firstCellXml.includes('w:bCs') && firstCellXml.includes('w:numPr'));
  assert.ok(firstCellXml.indexOf('خانه دو') < firstCellXml.indexOf('عدد چهار') && firstCellXml.indexOf('عدد چهار') < firstCellXml.indexOf('تصویر همراه فهرست'));
  assert.equal(Object.keys(inCellZip).filter(name => name.startsWith('word/media/') && !name.endsWith('/')).length, 1);
  const complexCellList = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'متن خانه پیچیده' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'والد خانه' }] }, { type: 'orderedList', attrs: { start: 12, demoListStyle: 'persian' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'فرزند خانه' }] }, { type: 'image', attrs: { src: pngUri, alt: 'تصویر فرزند خانه' } }] }] }] }] },
    { type: 'image', attrs: { src: pngUri, alt: 'تصویر خانه پیچیده' } },
  ] }] }] }] }); complexCellList.check();
  const complexCellWord = await makeDemoWordBlob(complexCellList);
  const complexCellZip = unzipSync(new Uint8Array(await complexCellWord.blob.arrayBuffer()));
  const complexCellXml = strFromU8(complexCellZip['word/document.xml']);
  assert.ok(complexCellWord.warnings.some(w => w.includes('فهرست پیچیده') && w.includes('بندهای متنی')));
  assert.ok(!complexCellWord.warnings.some(w => w.includes('جدول پیچیده') || w.includes('برخی تصاویر')));
  assert.ok(complexCellXml.includes('<w:tbl>') && complexCellXml.includes('والد خانه') && complexCellXml.includes('فرزند خانه'));
  assert.ok(complexCellXml.includes('۱۲. ') && complexCellXml.includes(String.fromCodePoint(0x2003)));
  assert.ok(complexCellXml.includes('تصویر فرزند خانه') && complexCellXml.includes('تصویر خانه پیچیده'));
  assert.ok(complexCellXml.indexOf('والد خانه') < complexCellXml.indexOf('فرزند خانه') && complexCellXml.indexOf('فرزند خانه') < complexCellXml.indexOf('تصویر فرزند خانه') && complexCellXml.indexOf('تصویر فرزند خانه') < complexCellXml.indexOf('تصویر خانه پیچیده'));
  assert.ok(!complexCellXml.includes('w:numPr'));
  assert.equal(Array.from(complexCellXml.matchAll(new RegExp('<w:drawing>', 'g'))).length, 2);
  assert.equal(Object.keys(complexCellZip).filter(name => name.startsWith('word/media/') && !name.endsWith('/')).length, 1);
  const persianCellList = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'orderedList', attrs: { start: 10, demoListStyle: 'persian' }, content: [listItem('ده'), listItem('یازده')] }] }] }] }] });
  persianCellList.check();
  const persianCellWord = await makeDemoWordBlob(persianCellList);
  const persianCellXml = strFromU8(unzipSync(new Uint8Array(await persianCellWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(persianCellXml.includes('<w:tbl>') && persianCellXml.includes('۱۰. ') && persianCellXml.includes('۱۱. '));
  assert.ok(persianCellWord.warnings.some(w => w.includes('شماره‌گذاری فارسی')) && !persianCellXml.includes('w:numPr'));
  let deepList = { type: 'bulletList', content: [listItem('ژرف‌ترین')] };
  for (let depth = 0; depth < 9; depth++) deepList = { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'سطح' + depth }] }, deepList] }] };
  const deepTable = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [deepList, { type: 'image', attrs: { src: pngUri, alt: 'تصویر جدول بیش‌ازحد عمیق' } }] }] }] }] });
  deepTable.check();
  const deepWord = await makeDemoWordBlob(deepTable);
  const deepZip = unzipSync(new Uint8Array(await deepWord.blob.arrayBuffer()));
  const deepXml = strFromU8(deepZip['word/document.xml']);
  assert.ok(deepWord.warnings.some(w => w.includes('جدول پیچیده')) && deepWord.warnings.some(w => w.includes('برخی تصاویر')));
  assert.ok(!deepXml.includes('<w:tbl>') && deepXml.includes('ژرف‌ترین'));
  assert.equal(Object.keys(deepZip).filter(name => name.startsWith('word/media/') && !name.endsWith('/')).length, 0);



  const invalidXmlDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('الف' + String.fromCodePoint(1) + 'ب'));
  const invalidXmlWord = await makeDemoWordBlob(invalidXmlDoc);
  assert.ok(invalidXmlWord.warnings.some(w => w.includes('XML')));
  const invalidXmlZip = unzipSync(new Uint8Array(await invalidXmlWord.blob.arrayBuffer()));
  const cleanedWordXml = strFromU8(invalidXmlZip['word/document.xml']);
  assert.ok(cleanedWordXml.includes('الفب'));
  assert.ok(!cleanedWordXml.includes(String.fromCodePoint(1)));


  const tablePlainText = exportDemoPlainText(checkedDoc);
  assert.ok(tablePlainText.includes('عنوان')); assert.ok(tablePlainText.includes('کالا'));
  assert.ok(!tablePlainText.includes('<table'));

  assert.equal(findDemoLetterMatches(checkedDoc, 'عنوانمقدار').matches.length, 0);
  assert.equal(findDemoLetterMatches(checkedDoc, 'کالا').matches.length, 1);
  assert.equal(findDemoLetterMatches(imgDoc, 'تصویر نمونه').matches.length, 0);
  const literalDoc = letterSchema.nodeFromJSON(demoLetterDocumentFromText('😀 .* 😀'));
  assert.equal(findDemoLetterMatches(literalDoc, '.*').matches.length, 1);
  assert.equal(findDemoLetterMatches(literalDoc, '😀').matches.length, 2);

  const tableCells = [];
  checkedDoc.descendants((node, pos) => { if (node.type.name === 'tableHeader' || node.type.name === 'tableCell') tableCells.push(pos); });
  assert.equal(tableCells.length, 4);
  for (const [kind, expected] of [['row', [tableCells[2], tableCells[3]]], ['column', [tableCells[1], tableCells[3]]], ['table', tableCells]]) {
    const state = EditorState.create({ doc: checkedDoc, selection: TextSelection.create(checkedDoc, tableCells[3] + 2) });
    const tr = state.tr; assert.equal(selectDemoTableRange(state, tr, kind), true);
    const selected = []; tr.selection.forEachCell((_node, pos) => selected.push(pos));
    assert.deepEqual(selected.sort((a, b) => a - b), [...expected].sort((a, b) => a - b));
    assert.deepEqual(tr.doc.toJSON(), checkedDoc.toJSON());
  }
  const outsideTable = EditorState.create({ doc: checkedDoc, selection: TextSelection.create(checkedDoc, 1) });
  assert.equal(selectDemoTableRange(outsideTable, outsideTable.tr, 'table'), false);

  const moveDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'پیش از جدول' }] }, tableDocument.content[1],
    { type: 'paragraph', content: [{ type: 'text', text: 'پس از جدول' }] },
  ] });
  const moveCells = []; moveDoc.descendants((node, pos) => { if (['tableCell', 'tableHeader'].includes(node.type.name)) moveCells.push(pos); });
  for (const selection of [TextSelection.create(moveDoc, moveCells[3] + 2), CellSelection.create(moveDoc, moveCells[0], moveCells[3])]) {
    let state = EditorState.create({ doc: moveDoc, selection, plugins: [history()] });
    const view = { editable: true, get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
    assert.equal(canMoveDemoTable(state, -1), true);
    assert.equal(moveDemoTable(view, -1), true);
    assert.equal(state.doc.firstChild.type.name, 'table');
    assert.equal(state.doc.child(1).textContent, 'پیش از جدول');
    assert.equal(state.selection.constructor, selection.constructor);
    assert.equal(state.selection.anchor, selection.anchor - moveDoc.firstChild.nodeSize);
    assert.equal(state.selection.head, selection.head - moveDoc.firstChild.nodeSize);
    if (state.selection instanceof CellSelection) assert.equal(state.doc.nodeAt(state.selection.$anchorCell.pos)?.type.spec.tableRole, 'header_cell');
    state.doc.check();
    assert.equal(canMoveDemoTable(state, -1), false);
    const moved = state.doc.toJSON();
    assert.equal(undo(state, tr => { state = state.apply(tr); }), true); assert.deepEqual(state.doc.toJSON(), moveDoc.toJSON());
    assert.equal(redo(state, tr => { state = state.apply(tr); }), true); assert.deepEqual(state.doc.toJSON(), moved);
    assert.equal(moveDemoTable(view, 1), true); assert.deepEqual(state.doc.toJSON(), moveDoc.toJSON());
    view.editable = false; assert.equal(moveDemoTable(view, 1), false);
  }
  for (const target of [0, 3]) {
    let state = EditorState.create({ doc: moveDoc, selection: CellSelection.create(moveDoc, moveCells[0], moveCells[3]), plugins: [history()] });
    const view = { editable: true, get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
    assert.equal(moveDemoTableToBoundary(view, 1), false);
    assert.equal(moveDemoTableToBoundary(view, 2), false);
    assert.equal(moveDemoTableToBoundary(view, 9), false);
    assert.equal(moveDemoTableToBoundary(view, target, checkedDoc), false);
    assert.equal(moveDemoTableToBoundary(view, target, moveDoc), true);
    assert.equal(state.doc.child(target === 0 ? 0 : 2).type.name, 'table');
    assert.equal(state.selection instanceof CellSelection, true);
    const selected = []; state.selection.forEachCell((node) => selected.push(node.textContent));
    assert.deepEqual(selected, ['عنوان', 'مقدار', 'کالا', '۲']);
    const result = state.doc.toJSON();
    assert.equal(undo(state, tr => { state = state.apply(tr); }), true); assert.deepEqual(state.doc.toJSON(), moveDoc.toJSON());
    assert.equal(redo(state, tr => { state = state.apply(tr); }), true); assert.deepEqual(state.doc.toJSON(), result);
  }
  const sortCell = (text, attrs = {}, kind = 'tableCell') => ({ type: kind, attrs, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
  const sortRow = (value, label, kind = 'tableCell') => ({ type: 'tableRow', content: [sortCell(value, {}, kind), sortCell(label, {}, kind)] });
  const sortDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    sortRow('عدد', 'عنوان', 'tableHeader'), sortRow('۱۰', 'ده'), sortRow('۲', 'دو-الف'), sortRow('', 'خالی'), sortRow('2', 'دو-ب'),
  ] }, { type: 'paragraph' }] }); sortDoc.check();
  let cursor = 0; sortDoc.descendants((node, pos) => { if (node.isText && node.text === '۱۰') cursor = pos + 1; });
  let sortState = EditorState.create({ doc: sortDoc, selection: TextSelection.create(sortDoc, cursor), plugins: [history()] });
  const sortView = { editable: true, get state() { return sortState; }, dispatch(tr) { sortState = sortState.apply(tr); } };
  assert.deepEqual(demoTableSortInfo(sortState), { ok: true, column: 1, header: true });
  const rowLabels = () => Array.from({ length: sortState.doc.child(0).childCount }, (_, i) => sortState.doc.child(0).child(i).child(1).textContent);
  assert.equal(sortDemoTable(sortView, 'ascending'), true);
  assert.deepEqual(rowLabels(), ['عنوان', 'دو-الف', 'دو-ب', 'ده', 'خالی']);
  assert.equal(sortState.selection.$from.parent.textContent, '۱۰');
  assert.equal(undo(sortState, tr => { sortState = sortState.apply(tr); }), true); assert.deepEqual(sortState.doc.toJSON(), sortDoc.toJSON());
  assert.equal(redo(sortState, tr => { sortState = sortState.apply(tr); }), true); assert.deepEqual(rowLabels(), ['عنوان', 'دو-الف', 'دو-ب', 'ده', 'خالی']);
  assert.equal(sortDemoTable(sortView, 'descending'), true); assert.deepEqual(rowLabels(), ['عنوان', 'ده', 'دو-الف', 'دو-ب', 'خالی']);
  assert.equal(sortDemoTable(sortView, 'descending'), false);
  sortView.editable = false; assert.equal(sortDemoTable(sortView, 'ascending'), false); sortView.editable = true;
  const sortedWord = await makeDemoWordBlob(sortState.doc);
  const sortedXml = strFromU8(unzipSync(new Uint8Array(await sortedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(sortedXml.indexOf('ده') < sortedXml.indexOf('دو-الف') && sortedXml.indexOf('دو-ب') < sortedXml.indexOf('خالی'));
  const parseNum = text => { const value = parseDemoTableDecimal(text); assert.ok(value, text); return value; };
  for (const text of ['عدد', '۱۲٪', '۱۲ ریال', '1,23', '1٬23', '1,234٬567', '1.2.3', '--1', '1e3', '1.', '1/2', '۱'.repeat(129)]) assert.equal(parseDemoTableDecimal(text), null);
  assert.equal(compareDemoTableDecimals(parseNum('-۰'), parseNum('0.000')), 0);
  assert.equal(compareDemoTableDecimals(parseNum('−٫۵'), parseNum('0')), -1);
  assert.equal(compareDemoTableDecimals(parseNum('۱٬۲۳۴٫۵۰'), parseNum('1,234.5')), 0);
  assert.equal(compareDemoTableDecimals(parseNum('9007199254740993'), parseNum('9007199254740992')), 1);
  assert.equal(compareDemoTableDecimals(parseNum('-100000000000000000000.0001'), parseNum('-100000000000000000000')), -1);
  const numericDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    sortRow('عدد', 'عنوان', 'tableHeader'), sortRow('۱۰', 'ده'), sortRow('−۱۰٫۵', 'منفی'), sortRow('۱٫۵', 'یک و نیم اول'), sortRow('', 'خالی'), sortRow('+1.500', 'یک و نیم دوم'), sortRow('9007199254740993', 'بزرگتر'), sortRow('9007199254740992', 'بزرگ'), sortRow('۱٬۲۳۴٫۲۵', 'هزار'), sortRow('-۰', 'صفر')
  ] }, { type: 'paragraph' }] }); numericDoc.check();
  let numericCursor = 0; numericDoc.descendants((node, pos) => { if (node.isText && node.text === '۱۰') numericCursor = pos + 1; });
  let numericState = EditorState.create({ doc: numericDoc, selection: TextSelection.create(numericDoc, numericCursor), plugins: [history()] });
  const numericView = { editable: true, get state() { return numericState; }, dispatch(tr) { numericState = numericState.apply(tr); } };
  const numericLabels = () => Array.from({ length: numericState.doc.firstChild.childCount }, (_, index) => numericState.doc.firstChild.child(index).child(1).textContent);
  assert.equal(demoTableSortInfo(numericState, 'numeric').ok, true);
  assert.equal(sortDemoTable(numericView, 'ascending', 'numeric'), true);
  assert.deepEqual(numericLabels(), ['عنوان', 'منفی', 'صفر', 'یک و نیم اول', 'یک و نیم دوم', 'ده', 'هزار', 'بزرگ', 'بزرگتر', 'خالی']);
  assert.equal(numericState.selection.$from.parent.textContent, '۱۰');
  assert.equal(undo(numericState, tr => { numericState = numericState.apply(tr); }), true); assert.deepEqual(numericState.doc.toJSON(), numericDoc.toJSON());
  assert.equal(redo(numericState, tr => { numericState = numericState.apply(tr); }), true);
  assert.equal(sortDemoTable(numericView, 'descending', 'numeric'), true);
  assert.deepEqual(numericLabels(), ['عنوان', 'بزرگتر', 'بزرگ', 'هزار', 'ده', 'یک و نیم اول', 'یک و نیم دوم', 'صفر', 'منفی', 'خالی']);
  const invalidNumericJson = numericDoc.toJSON();
  invalidNumericJson.content[0].content[1].content[0].content[0].content[0].text = '۱۰ ریال';
  const invalidNumericDoc = letterSchema.nodeFromJSON(invalidNumericJson); invalidNumericDoc.check();
  const invalidNumericState = EditorState.create({ doc: invalidNumericDoc, selection: TextSelection.create(invalidNumericDoc, numericCursor) });
  const invalidInfo = demoTableSortInfo(invalidNumericState, 'numeric'); assert.equal(invalidInfo.ok, false); assert.ok(invalidInfo.reason.includes('ردیف ۲'));
  assert.equal(demoTableSortInfo(invalidNumericState, 'text').ok, true);
  assert.equal(sortDemoTable({ editable: true, state: invalidNumericState, dispatch() { throw new Error('unexpected dispatch'); } }, 'ascending', 'numeric'), false);
  const numericWord = await makeDemoWordBlob(numericState.doc);
  const numericXml = strFromU8(unzipSync(new Uint8Array(await numericWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(numericXml.indexOf('بزرگتر') < numericXml.indexOf('هزار') && numericXml.indexOf('منفی') < numericXml.indexOf('خالی'));
  assert.equal(parseDemoJalaliSortDate('۱۴۰۳/۱۲/۳۰'), '1403/12/30');
  assert.equal(parseDemoJalaliSortDate(' ١٤٠٤/٣/٢ '), '1404/03/02');
  assert.equal(parseDemoJalaliSortDate('۱۲۰۰/۱/۱'), '1200/01/01');
  assert.equal(parseDemoJalaliSortDate('۱۶۰۰/۱۲/۲۹'), '1600/12/29');
  for (const date of ['۱۴۰۴/۱۲/۳۰', '۱۴۰۳/۰۷/۳۱', '۱۴۰۳/۱۳/۱', '۱۴۰۳/۰/۱', '۱۴۰۳/۱/۰', '۱۱۹۹/۱۲/۲۹', '۱۶۰۱/۱/۱', '2026/12/15', '۱۴۰۳-۱۲-۳۰', '۱۴۰۳/۱۲/۳۰ ۱۰:۰۰', '۱۴۰۳/۱۲/۳۰ مورخ', '۱۴۰۳/۱۲/۳۰'.repeat(4)]) assert.equal(parseDemoJalaliSortDate(date), null, date);
  const jalaliDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    sortRow('تاریخ', 'عنوان', 'tableHeader'), sortRow('۱۴۰۴/۰۱/۰۱', 'جدید اول'), sortRow('۱۴۰۳/۱۲/۳۰', 'کبیسه'), sortRow('1404/1/1', 'جدید دوم'), sortRow('', 'بدون تاریخ'), sortRow('۱۴۰۲/۶/۳۱', 'قدیمی'), sortRow('۱۴۰۳/۱۲/۲۹', 'پیش از کبیسه')
  ] }, { type: 'paragraph' }] }); jalaliDoc.check();
  let jalaliCursor = 0; jalaliDoc.descendants((node, pos) => { if (node.isText && node.text === '۱۴۰۴/۰۱/۰۱') jalaliCursor = pos + 1; });
  let jalaliState = EditorState.create({ doc: jalaliDoc, selection: TextSelection.create(jalaliDoc, jalaliCursor), plugins: [history()] });
  const jalaliView = { editable: true, get state() { return jalaliState; }, dispatch(tr) { jalaliState = jalaliState.apply(tr); } };
  const jalaliLabels = () => Array.from({ length: jalaliState.doc.firstChild.childCount }, (_, index) => jalaliState.doc.firstChild.child(index).child(1).textContent);
  assert.equal(demoTableSortInfo(jalaliState, 'jalali').ok, true);
  assert.equal(sortDemoTable(jalaliView, 'ascending', 'jalali'), true);
  assert.deepEqual(jalaliLabels(), ['عنوان', 'قدیمی', 'پیش از کبیسه', 'کبیسه', 'جدید اول', 'جدید دوم', 'بدون تاریخ']);
  assert.equal(jalaliState.selection.$from.parent.textContent, '۱۴۰۴/۰۱/۰۱');
  assert.equal(undo(jalaliState, tr => { jalaliState = jalaliState.apply(tr); }), true); assert.deepEqual(jalaliState.doc.toJSON(), jalaliDoc.toJSON());
  assert.equal(redo(jalaliState, tr => { jalaliState = jalaliState.apply(tr); }), true);
  assert.equal(sortDemoTable(jalaliView, 'descending', 'jalali'), true);
  assert.deepEqual(jalaliLabels(), ['عنوان', 'جدید اول', 'جدید دوم', 'کبیسه', 'پیش از کبیسه', 'قدیمی', 'بدون تاریخ']);
  const invalidDateJson = jalaliDoc.toJSON(); invalidDateJson.content[0].content[1].content[0].content[0].content[0].text = '۱۴۰۴/۱۲/۳۰';
  const invalidDateDoc = letterSchema.nodeFromJSON(invalidDateJson); invalidDateDoc.check();
  const invalidDateState = EditorState.create({ doc: invalidDateDoc, selection: TextSelection.create(invalidDateDoc, jalaliCursor) });
  const invalidDateInfo = demoTableSortInfo(invalidDateState, 'jalali'); assert.equal(invalidDateInfo.ok, false); assert.ok(invalidDateInfo.reason.includes('ردیف ۲'));
  assert.equal(demoTableSortInfo(invalidDateState, 'text').ok, true);
  assert.equal(sortDemoTable({ editable: true, state: invalidDateState, dispatch() { throw new Error('unexpected dispatch'); } }, 'ascending', 'jalali'), false);
  const jalaliWord = await makeDemoWordBlob(jalaliState.doc);
  const jalaliXml = strFromU8(unzipSync(new Uint8Array(await jalaliWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(jalaliXml.indexOf('جدید اول') < jalaliXml.indexOf('کبیسه') && jalaliXml.indexOf('قدیمی') < jalaliXml.indexOf('بدون تاریخ'));
  assert.equal(parseDemoGregorianSortDate(' ۲۰۲۴/۲/۲۹ '), '2024-02-29');
  assert.equal(parseDemoGregorianSortDate('٢٠٠٠-٢-٢٩'), '2000-02-29');
  assert.equal(parseDemoGregorianSortDate('2400-2-29'), '2400-02-29');
  assert.equal(parseDemoGregorianSortDate('1000/1/1'), '1000-01-01');
  assert.equal(parseDemoGregorianSortDate('9999/12/31'), '9999-12-31');
  for (const date of ['1900-02-29', '2100-02-29', '2023-02-29', '2024-04-31', '2024-13-1', '2024/0/1', '2024/1/0', '0999-12-31', '2024/2-29', '2024-02-29T10:00', '2024.02.29', '2024-02-29'.repeat(4)]) assert.equal(parseDemoGregorianSortDate(date), null, date);
  const gregorianDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    sortRow('تاریخ', 'عنوان', 'tableHeader'), sortRow('۲۰۲۵/۱/۱', 'جدید اول'), sortRow('2024-02-29', 'کبیسه میلادی'), sortRow('2025-01-01', 'جدید دوم'), sortRow('', 'بدون تاریخ'), sortRow('1999/12/31', 'قدیمی میلادی'), sortRow('2024/2/28', 'پیش از کبیسه')
  ] }, { type: 'paragraph' }] }); gregorianDoc.check();
  let gregorianCursor = 0; gregorianDoc.descendants((node, pos) => { if (node.isText && node.text === '۲۰۲۵/۱/۱') gregorianCursor = pos + 1; });
  let gregorianState = EditorState.create({ doc: gregorianDoc, selection: TextSelection.create(gregorianDoc, gregorianCursor), plugins: [history()] });
  const gregorianView = { editable: true, get state() { return gregorianState; }, dispatch(tr) { gregorianState = gregorianState.apply(tr); } };
  const gregorianLabels = () => Array.from({ length: gregorianState.doc.firstChild.childCount }, (_, index) => gregorianState.doc.firstChild.child(index).child(1).textContent);
  assert.equal(demoTableSortInfo(gregorianState, 'gregorian').ok, true);
  assert.equal(sortDemoTable(gregorianView, 'ascending', 'gregorian'), true);
  assert.deepEqual(gregorianLabels(), ['عنوان', 'قدیمی میلادی', 'پیش از کبیسه', 'کبیسه میلادی', 'جدید اول', 'جدید دوم', 'بدون تاریخ']);
  assert.equal(gregorianState.selection.$from.parent.textContent, '۲۰۲۵/۱/۱');
  assert.equal(undo(gregorianState, tr => { gregorianState = gregorianState.apply(tr); }), true); assert.deepEqual(gregorianState.doc.toJSON(), gregorianDoc.toJSON());
  assert.equal(redo(gregorianState, tr => { gregorianState = gregorianState.apply(tr); }), true);
  assert.equal(sortDemoTable(gregorianView, 'descending', 'gregorian'), true);
  assert.deepEqual(gregorianLabels(), ['عنوان', 'جدید اول', 'جدید دوم', 'کبیسه میلادی', 'پیش از کبیسه', 'قدیمی میلادی', 'بدون تاریخ']);
  const invalidGregorianJson = gregorianDoc.toJSON(); invalidGregorianJson.content[0].content[1].content[0].content[0].content[0].text = '1900-02-29';
  const invalidGregorianDoc = letterSchema.nodeFromJSON(invalidGregorianJson); invalidGregorianDoc.check();
  const invalidGregorianState = EditorState.create({ doc: invalidGregorianDoc, selection: TextSelection.create(invalidGregorianDoc, gregorianCursor) });
  const invalidGregorianInfo = demoTableSortInfo(invalidGregorianState, 'gregorian'); assert.equal(invalidGregorianInfo.ok, false); assert.ok(invalidGregorianInfo.reason.includes('ردیف ۲'));
  assert.equal(demoTableSortInfo(invalidGregorianState, 'text').ok, true);
  assert.equal(sortDemoTable({ editable: true, state: invalidGregorianState, dispatch() { throw new Error('unexpected dispatch'); } }, 'ascending', 'gregorian'), false);
  const gregorianWord = await makeDemoWordBlob(gregorianState.doc);
  const gregorianXml = strFromU8(unzipSync(new Uint8Array(await gregorianWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(gregorianXml.indexOf('جدید اول') < gregorianXml.indexOf('کبیسه میلادی') && gregorianXml.indexOf('قدیمی میلادی') < gregorianXml.indexOf('بدون تاریخ'));
  const mergedSortDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: [sortCell('ادغام', { colspan: 2 })] }, sortRow('۱', 'ب')
  ] }] }); mergedSortDoc.check();
  let mergedSortCursor = 0; mergedSortDoc.descendants((node, pos) => { if (node.isText && node.text === 'ادغام') mergedSortCursor = pos; });
  const mergedSortState = EditorState.create({ doc: mergedSortDoc, selection: TextSelection.create(mergedSortDoc, mergedSortCursor) });
  assert.equal(demoTableSortInfo(mergedSortState).ok, false);
  assert.equal(sortDemoTable({ editable: true, state: mergedSortState, dispatch() { throw new Error('unexpected dispatch'); } }, 'ascending'), false);
  const refSortJSON = sortDoc.toJSON();
  refSortJSON.content[0].content[1].content[0].content[0].content[0].marks = [{ type: 'demoInlineReference', attrs: { occurrenceId: 'ref', targetId: 'letter' } }];
  const refSortDoc = letterSchema.nodeFromJSON(refSortJSON); refSortDoc.check();
  const refSortState = EditorState.create({ doc: refSortDoc, selection: TextSelection.create(refSortDoc, cursor) });
  assert.equal(demoTableSortInfo(refSortState).ok, false);
  const bookmarkSortJSON = sortDoc.toJSON();
  bookmarkSortJSON.content[0].content[1].content[0].content[0].content[0].marks = [{ type: 'demoBookmarkLink', attrs: { targetId: bookmarkLinkId } }];
  const bookmarkSortDoc = letterSchema.nodeFromJSON(bookmarkSortJSON); bookmarkSortDoc.check();
  assert.equal(demoTableSortInfo(EditorState.create({ doc: bookmarkSortDoc, selection: TextSelection.create(bookmarkSortDoc, cursor) })).ok, false);

  const imageSortJSON = sortDoc.toJSON();
  imageSortJSON.content[0].content[1].content[1].content.push({ type: 'image', attrs: { src: 'data:image/png;base64,' + pngBase64, alt: 'نمونه' } });
  const imageSortDoc = letterSchema.nodeFromJSON(imageSortJSON); imageSortDoc.check();
  const imageSortState = EditorState.create({ doc: imageSortDoc, selection: TextSelection.create(imageSortDoc, cursor) });
  assert.equal(demoTableSortInfo(imageSortState).ok, false);
  const selectedSortState = EditorState.create({ doc: sortDoc, selection: TextSelection.create(sortDoc, cursor - 1, cursor + 1) });
  assert.equal(demoTableSortInfo(selectedSortState).ok, false);
  assert.deepEqual(cropPixelRect({ left: 25, right: 25, top: 10, bottom: 10 }, 400, 200), { x: 100, y: 20, width: 200, height: 160 });
  assert.deepEqual(cropPixelRect({ left: 1, right: 1, top: 1, bottom: 1 }, 1, 1), { x: 0, y: 0, width: 1, height: 1 });
  assert.equal(cropPixelRect({ left: 50, right: 46, top: 0, bottom: 0 }, 400, 200), null);
  assert.equal(cropPixelRect({ left: -1, right: 0, top: 0, bottom: 0 }, 400, 200), null);
  assert.equal(cropPixelRect({ left: 0, right: 0, top: 0, bottom: 0 }, 5000, 5000), null);
  const cropDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'image', attrs: { src: pngUri, alt: 'توضیح', width: 200 } }, { type: 'paragraph' }] });
  let cropState = EditorState.create({ doc: cropDoc, selection: NodeSelection.create(cropDoc, 0), plugins: [history()] });
  const cropView = { editable: true, get state() { return cropState; }, dispatch(tr) { cropState = cropState.apply(tr); } };
  const cropTarget = selectedDemoImage(cropView);
  assert.equal(applyDemoImagePixelEdit(cropView, cropTarget, 'https://example.test/image'), false);
  assert.equal(applyDemoImagePixelEdit(cropView, cropTarget, jpegUri), true);
  assert.equal(cropState.doc.firstChild.attrs.demoCropOriginalSrc, pngUri); assert.equal(cropState.doc.firstChild.attrs.src, jpegUri);
  assert.equal(cropState.doc.firstChild.attrs.alt, 'توضیح'); assert.equal(cropState.doc.firstChild.attrs.width, 200);
  assert.equal(applyDemoImagePixelEdit(cropView, cropTarget, pngUri), false);
  const cropDOM = JSON.stringify(letterSchema.nodes.image.spec.toDOM(cropState.doc.firstChild));
  assert.ok(cropDOM.includes(jpegUri) && !cropDOM.includes(pngUri));
  let repeatedState = EditorState.create({ doc: cropState.doc, selection: NodeSelection.create(cropState.doc, 0), plugins: [history()] });
  const repeatedView = { editable: true, get state() { return repeatedState; }, dispatch(tr) { repeatedState = repeatedState.apply(tr); } };
  assert.equal(applyDemoImagePixelEdit(repeatedView, selectedDemoImage(repeatedView), pngUri), true);
  assert.equal(repeatedState.doc.firstChild.attrs.demoCropOriginalSrc, pngUri);
  assert.equal(restoreDemoImagePixelEdit(repeatedView, selectedDemoImage(repeatedView)), true);
  assert.equal(repeatedState.doc.firstChild.attrs.src, pngUri);
  const cropSaved = letterSchema.nodeFromJSON(cropState.doc.toJSON()); assert.equal(cropSaved.firstChild.attrs.demoCropOriginalSrc, pngUri);
  const cropWord = await makeDemoWordBlob(cropState.doc), cropZip = unzipSync(new Uint8Array(await cropWord.blob.arrayBuffer()));
  const cropMedia = Object.keys(cropZip).filter(key => key.startsWith('word/media/') && !key.endsWith('/'));
  assert.equal(cropMedia.length, 1); assert.ok(Buffer.from(cropZip[cropMedia[0]]).equals(Buffer.from(jpegInfo.data)));
  assert.equal(undo(cropState, tr => { cropState = cropState.apply(tr); }), true); assert.deepEqual(cropState.doc.toJSON(), cropDoc.toJSON());
  assert.equal(redo(cropState, tr => { cropState = cropState.apply(tr); }), true);
  assert.equal(restoreDemoImagePixelEdit(cropView, selectedDemoImage(cropView)), true); assert.equal(cropState.doc.firstChild.attrs.src, pngUri);
  assert.equal(cropState.doc.firstChild.attrs.demoCropOriginalSrc, null);
  assert.equal(undo(cropState, tr => { cropState = cropState.apply(tr); }), true); assert.equal(cropState.doc.firstChild.attrs.src, jpegUri);
  assert.equal(replaceDemoSelectedImage(cropView, selectedDemoImage(cropView), pngUri, 'تازه'), true); assert.equal(cropState.doc.firstChild.attrs.demoCropOriginalSrc, null);
  assert.equal(demoImageOriginalFlowWidth(400), 400); assert.equal(demoImageOriginalFlowWidth(1), 40); assert.equal(demoImageOriginalFlowWidth(481), 480);
  for (const width of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(demoImageOriginalFlowWidth(width), null);
  assert.equal(demoImageWidthForHeight(' ۲۰۰ ', 400, 200), 400);
  assert.equal(demoImageWidthForHeight('٢٠١', 400, 200), 402);
  assert.equal(demoImageWidthForHeight('۱', 400, 200), null);
  assert.equal(demoImageWidthForHeight('۲۴۱', 400, 200), null);
  for (const bad of ['', '0', '-1', '2.5', '1e2', '۲۰ px', '۱۲۳۴۵۶۷۸۹۰۱۲']) assert.equal(demoImageWidthForHeight(bad, 400, 200), null);
  assert.equal(demoImageWidthForHeight('200', 0, 200), null);
  assert.equal(demoImageWidthForHeight('100', 100, 300), null);
  assert.equal(demoImageWidthForHeight('120', 100, 300), 40);
  assert.equal(parseDemoImageWidth(' ۳۷۵ '), 375); assert.equal(parseDemoImageWidth('٤٠'), 40); assert.equal(parseDemoImageWidth('480'), 480);
  for (const value of ['', '۳۹', '۴۸۱', '-40', '40.5', '۴۰ پیکسل', '1e2', '4 0', '00040']) assert.equal(parseDemoImageWidth(value), null);
  const widthDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'image', attrs: { src: pngUri, alt: 'تصویر اندازه', width: 220, height: 100 } }, { type: 'paragraph' }] }); widthDoc.check();
  let widthState = EditorState.create({ doc: widthDoc, selection: NodeSelection.create(widthDoc, 0), plugins: [history()] });
  const widthView = { editable: true, get state() { return widthState; }, dispatch(tr) { widthState = widthState.apply(tr); } };
  const widthTarget = selectedDemoImage(widthView); assert.equal(setDemoImageWidth(widthView, widthTarget, '۴۸۱'), false);
  assert.equal(setDemoImageWidth(widthView, widthTarget, '۳۷۵'), true);
  assert.equal(widthState.doc.firstChild.attrs.width, 375); assert.equal(widthState.doc.firstChild.attrs.height, null);
  assert.equal(widthState.doc.firstChild.attrs.src, pngUri); assert.equal(widthState.doc.firstChild.attrs.alt, 'تصویر اندازه');
  assert.equal(widthState.selection instanceof NodeSelection, true); assert.equal(setDemoImageWidth(widthView, widthTarget, '۲۸۰'), false);
  const widthWord = await makeDemoWordBlob(widthState.doc); const widthXml = strFromU8(unzipSync(new Uint8Array(await widthWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(widthXml.includes('cx="3571875"') && widthXml.includes('cy="3571875"'));
  assert.equal(undo(widthState, tr => { widthState = widthState.apply(tr); }), true); assert.deepEqual(widthState.doc.toJSON(), widthDoc.toJSON());
  assert.equal(redo(widthState, tr => { widthState = widthState.apply(tr); }), true); assert.equal(widthState.doc.firstChild.attrs.width, 375);
  widthView.editable = false; assert.equal(setDemoImageWidth(widthView, selectedDemoImage(widthView), '۲۸۰'), false);
  assert.equal(demoImageAlignment(null), 'right'); assert.equal(demoImageAlignment('bad'), 'right');
  let alignmentState = EditorState.create({ doc: widthDoc, selection: NodeSelection.create(widthDoc, 0), plugins: [history()] });
  const alignmentView = { editable: true, get state() { return alignmentState; }, dispatch(tr) { alignmentState = alignmentState.apply(tr); } };
  const alignmentTarget = selectedDemoImage(alignmentView);
  assert.equal(setDemoImageAlignment(alignmentView, alignmentTarget, 'invalid'), false);
  assert.equal(setDemoImageAlignment(alignmentView, alignmentTarget, 'right'), false);
  assert.equal(setDemoImageAlignment(alignmentView, alignmentTarget, 'center'), true);
  assert.equal(alignmentState.doc.firstChild.attrs.demoImageAlign, 'center'); assert.equal(alignmentState.doc.firstChild.attrs.width, 220); assert.equal(alignmentState.doc.firstChild.attrs.src, pngUri);
  assert.equal(alignmentState.selection instanceof NodeSelection, true); assert.equal(setDemoImageAlignment(alignmentView, alignmentTarget, 'left'), false);
  const centerWord = await makeDemoWordBlob(alignmentState.doc); const centerXml = strFromU8(unzipSync(new Uint8Array(await centerWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(centerXml.includes('<w:jc w:val="center"'));
  assert.equal(undo(alignmentState, tr => { alignmentState = alignmentState.apply(tr); }), true); assert.deepEqual(alignmentState.doc.toJSON(), widthDoc.toJSON());
  assert.equal(redo(alignmentState, tr => { alignmentState = alignmentState.apply(tr); }), true);
  assert.equal(setDemoImageAlignment(alignmentView, selectedDemoImage(alignmentView), 'left'), true);
  const leftWord = await makeDemoWordBlob(alignmentState.doc); const leftXml = strFromU8(unzipSync(new Uint8Array(await leftWord.blob.arrayBuffer()))['word/document.xml']);
  // docx swaps the XML value for bidi paragraphs to represent physical left.
  assert.ok(leftXml.includes('<w:jc w:val="right"'));
  assert.equal(letterSchema.nodeFromJSON(alignmentState.doc.toJSON()).firstChild.attrs.demoImageAlign, 'left');
  const alignedCellJson = cellImageDoc.toJSON(); alignedCellJson.content[0].content[0].content[0].content[1].attrs.demoImageAlign = 'center';
  const alignedCellDoc = letterSchema.nodeFromJSON(alignedCellJson); alignedCellDoc.check();
  const alignedCellWord = await makeDemoWordBlob(alignedCellDoc); const alignedCellXml = strFromU8(unzipSync(new Uint8Array(await alignedCellWord.blob.arrayBuffer()))['word/document.xml']);
  const alignedCellParagraph = alignedCellXml.split('</w:p>').find(part => part.includes('در خانه'));
  assert.ok(alignedCellParagraph && alignedCellParagraph.includes('<w:jc w:val="center"'));

  alignmentView.editable = false; assert.equal(setDemoImageAlignment(alignmentView, selectedDemoImage(alignmentView), 'right'), false);
  const replaceDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'image', attrs: { src: pngUri, alt: 'قدیم', title: 'عنوان قدیم', width: 220, height: null, demoFloatPosition: { x: 4200, y: 3000 } } }, { type: 'paragraph', content: [{ type: 'text', text: 'متن' }] }
  ] }); replaceDoc.check();
  let imageState = EditorState.create({ doc: replaceDoc, selection: NodeSelection.create(replaceDoc, 0), plugins: [history()] });
  const imageView = { editable: true, get state() { return imageState; }, dispatch(tr) { imageState = imageState.apply(tr); } };
  const target = selectedDemoImage(imageView); assert.ok(target); assert.equal(setDemoImageWidth(imageView, target, '۳۷۵'), false); assert.equal(setDemoImageAlignment(imageView, target, 'left'), false); assert.equal(sameDemoImageTarget(imageView, target), true);
  assert.equal(replaceDemoSelectedImage(imageView, target, 'https://example.test/x.png', 'توضیح'), false);
  assert.equal(replaceDemoSelectedImage(imageView, target, jpegUri, '  '), false);
  assert.equal(replaceDemoSelectedImage(imageView, target, jpegUri, 'الف'.repeat(121)), false);
  imageView.editable = false; assert.equal(replaceDemoSelectedImage(imageView, target, jpegUri, 'جدید'), false); imageView.editable = true;
  assert.equal(replaceDemoSelectedImage(imageView, target, jpegUri, '  جدید  '), true);
  assert.equal(imageState.doc.child(0).attrs.src, jpegUri); assert.equal(imageState.doc.child(0).attrs.alt, 'جدید');
  assert.equal(imageState.doc.child(0).attrs.title, null); assert.equal(imageState.doc.child(0).attrs.width, 220);
  assert.deepEqual(imageState.doc.child(0).attrs.demoFloatPosition, { x: 4200, y: 3000 });
  assert.equal(imageState.selection instanceof NodeSelection, true);
  assert.equal(sameDemoImageTarget(imageView, target), false); assert.equal(replaceDemoSelectedImage(imageView, target, pngUri, 'اشتباه'), false);
  const freshTarget = selectedDemoImage(imageView);
  assert.equal(setDemoImageDescription(imageView, freshTarget, ''), false);
  assert.equal(setDemoImageDescription(imageView, freshTarget, 'الف'.repeat(121)), false);
  assert.equal(setDemoImageDescription(imageView, target, 'نادرست'), false);
  assert.equal(setDemoImageDescription(imageView, freshTarget, ' جدید '), false);
  assert.equal(setDemoImageDescription(imageView, freshTarget, ' توضیح ویرایش‌شده '), true);
  assert.equal(imageState.doc.child(0).attrs.src, jpegUri);
  assert.equal(imageState.doc.child(0).attrs.alt, 'توضیح ویرایش‌شده');
  assert.equal(imageState.doc.child(0).attrs.width, 220);
  assert.deepEqual(imageState.doc.child(0).attrs.demoFloatPosition, { x: 4200, y: 3000 });
  assert.equal(imageState.selection instanceof NodeSelection, true);
  const altWord = await makeDemoWordBlob(imageState.doc);
  const altXml = strFromU8(unzipSync(new Uint8Array(await altWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(altXml.includes('descr="توضیح ویرایش‌شده"') && altXml.includes('wp:anchor'));
  assert.equal(undo(imageState, tr => { imageState = imageState.apply(tr); }), true);
  assert.equal(imageState.doc.child(0).attrs.alt, 'جدید');
  assert.equal(redo(imageState, tr => { imageState = imageState.apply(tr); }), true);
  assert.equal(imageState.doc.child(0).attrs.alt, 'توضیح ویرایش‌شده');
  assert.equal(undo(imageState, tr => { imageState = imageState.apply(tr); }), true);
  const otherImageDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'image', attrs: { src: pngUri, alt: 'اول' } }, { type: 'image', attrs: { src: pngUri, alt: 'دوم' } }, { type: 'paragraph' }
  ] });
  let otherState = EditorState.create({ doc: otherImageDoc, selection: NodeSelection.create(otherImageDoc, 0) });
  const otherView = { editable: true, get state() { return otherState; }, dispatch(tr) { otherState = otherState.apply(tr); } };
  const originalTarget = selectedDemoImage(otherView);
  otherState = otherState.apply(otherState.tr.setSelection(NodeSelection.create(otherState.doc, otherState.doc.child(0).nodeSize)));
  assert.equal(sameDemoImageTarget(otherView, originalTarget), false);
  assert.equal(replaceDemoSelectedImage(otherView, originalTarget, jpegUri, 'نامناسب'), false);
  assert.equal(setDemoImageDescription(otherView, originalTarget, 'نامناسب'), false);
  assert.equal(setDemoImageWidth(otherView, originalTarget, '۳۷۵'), false); assert.equal(setDemoImageAlignment(otherView, originalTarget, 'left'), false);
  otherView.editable = false; assert.equal(setDemoImageDescription(otherView, selectedDemoImage(otherView), 'متن'), false); otherView.editable = true;
  assert.deepEqual(otherState.doc.toJSON(), otherImageDoc.toJSON());
  const replacedWord = await makeDemoWordBlob(imageState.doc);
  const replacedZip = unzipSync(new Uint8Array(await replacedWord.blob.arrayBuffer()));
  const replacedXml = strFromU8(replacedZip['word/document.xml']);
  assert.ok(replacedXml.includes('wp:anchor') && replacedXml.includes('جدید'));
  assert.ok(Object.keys(replacedZip).some(name => name.startsWith('word/media/') && name.endsWith('.jpg')));
  assert.equal(undo(imageState, tr => { imageState = imageState.apply(tr); }), true); assert.deepEqual(imageState.doc.toJSON(), replaceDoc.toJSON());
  assert.equal(redo(imageState, tr => { imageState = imageState.apply(tr); }), true); assert.equal(imageState.doc.child(0).attrs.src, jpegUri);
  const styledMoveTable = JSON.parse(JSON.stringify(tableDocument.content[1]));
  styledMoveTable.content[0].attrs = { demoRowHeight: 90 };
  styledMoveTable.content[0].content[0].attrs = { colwidth: [180], demoCellBackground: 'teal' };
  styledMoveTable.content[0].content[0].content.push({ type: 'image', attrs: { src: pngUri, alt: 'تصویر در جدول', width: 160 } });
  const styledMoveDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }, styledMoveTable, { type: 'paragraph', content: [{ type: 'text', text: 'پس' }] }] });
  let imagePosition = -1; styledMoveDoc.descendants((node, pos) => { if (node.type.name === 'image') imagePosition = pos; });
  let nodeMoveState = EditorState.create({ doc: styledMoveDoc, selection: NodeSelection.create(styledMoveDoc, imagePosition), plugins: [history()] });
  const nodeMoveView = { editable: true, get state() { return nodeMoveState; }, dispatch(tr) { nodeMoveState = nodeMoveState.apply(tr); } };
  assert.equal(moveDemoTableToBoundary(nodeMoveView, 0), true);
  assert.ok(nodeMoveState.doc.firstChild.eq(styledMoveDoc.child(1)));
  assert.equal(nodeMoveState.selection.node.attrs.alt, 'تصویر در جدول');
  assert.equal(undo(nodeMoveState, tr => { nodeMoveState = nodeMoveState.apply(tr); }), true);
  assert.deepEqual(nodeMoveState.doc.toJSON(), styledMoveDoc.toJSON());
  assert.equal(moveDemoTable(nodeMoveView, -1), true);
  assert.equal(nodeMoveState.selection.node.attrs.alt, 'تصویر در جدول');
  assert.equal(undo(nodeMoveState, tr => { nodeMoveState = nodeMoveState.apply(tr); }), true);
  assert.deepEqual(nodeMoveState.doc.toJSON(), styledMoveDoc.toJSON());
  const nestedMoveDoc = letterSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'بند فهرست' }] }, tableDocument.content[1],
      { type: 'paragraph', content: [{ type: 'text', text: 'بعد در فهرست' }] },
    ] }] }, { type: 'paragraph' },
  ] });
  let nestedCellPos = -1; nestedMoveDoc.descendants((node, pos) => { if (nestedCellPos < 0 && node.type.name === 'tableCell') nestedCellPos = pos; });
  let nestedMoveState = EditorState.create({ doc: nestedMoveDoc, selection: TextSelection.create(nestedMoveDoc, nestedCellPos + 2), plugins: [history()] });
  const nestedMoveView = { editable: true, get state() { return nestedMoveState; }, dispatch(tr) { nestedMoveState = nestedMoveState.apply(tr); } };
  assert.equal(canMoveDemoTable(nestedMoveState, -1), false);
  assert.equal(moveDemoTableToBoundary(nestedMoveView, 0), false);
  assert.equal(moveDemoTable(nestedMoveView, 1), true);
  assert.equal(nestedMoveState.doc.firstChild.firstChild.lastChild.type.name, 'table');
  assert.equal(nestedMoveState.doc.lastChild.type.name, 'paragraph');
  assert.equal(undo(nestedMoveState, tr => { nestedMoveState = nestedMoveState.apply(tr); }), true);
  assert.deepEqual(nestedMoveState.doc.toJSON(), nestedMoveDoc.toJSON());
  const trailingState = EditorState.create({ doc: checkedDoc, selection: TextSelection.create(checkedDoc, tableCells[3] + 2) });
  assert.equal(canMoveDemoTable(trailingState, 1), false);
  assert.equal(moveDemoTableToBoundary({ editable: true, state: trailingState, dispatch() { throw new Error('unexpected dispatch'); } }, trailingState.doc.childCount), false);
  let tableReordered = EditorState.create({ doc: moveDoc, selection: TextSelection.create(moveDoc, moveCells[3] + 2), plugins: [history()] });
  const reorderView = { editable: true, get state() { return tableReordered; }, dispatch(tr) { tableReordered = tableReordered.apply(tr); } };
  assert.equal(moveDemoTable(reorderView, -1), true);
  const tableReorderedWord = await makeDemoWordBlob(tableReordered.doc);
  const tableReorderedXml = strFromU8(unzipSync(new Uint8Array(await tableReorderedWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(tableReorderedXml.indexOf('<w:tbl>') < tableReorderedXml.indexOf('پیش از جدول'));
  let mergedEditorState = EditorState.create({ doc: checkedDoc, selection: CellSelection.create(checkedDoc, tableCells[0], tableCells[3]), plugins: [history()] });
  assert.equal(mergeCells(mergedEditorState, transaction => { mergedEditorState = mergedEditorState.apply(transaction); }), true);
  mergedEditorState.doc.check();
  const editorMergeResult = await makeDemoWordBlob(mergedEditorState.doc);
  const editorMergeXml = strFromU8(unzipSync(new Uint8Array(await editorMergeResult.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(!editorMergeResult.warnings.some(w => w.includes('جدول پیچیده')));
  assert.ok(editorMergeXml.includes('w:gridSpan w:val="2"') && editorMergeXml.includes('w:vMerge w:val="restart"'));
  assert.ok(editorMergeXml.includes('عنوان') && editorMergeXml.includes('مقدار') && editorMergeXml.includes('کالا'));
  assert.equal(undo(mergedEditorState, transaction => { mergedEditorState = mergedEditorState.apply(transaction); }), true);
  assert.deepEqual(mergedEditorState.doc.toJSON(), checkedDoc.toJSON());

  assert.equal(validDemoCellEdges('1010'), true); assert.equal(validDemoCellEdges('10x0'), false); assert.equal(validDemoCellEdges(null), false);
  let edgeState = EditorState.create({ doc: checkedDoc, selection: CellSelection.create(checkedDoc, tableCells[0], tableCells[3]), plugins: [history()] });
  const edgeView = { editable: true, get state() { return edgeState; }, dispatch(tr) { edgeState = edgeState.apply(tr); } };
  const edgeValues = () => tableCells.map(pos => edgeState.doc.nodeAt(pos).attrs.demoCellEdges);
  assert.equal(canApplyDemoEdgePreset(edgeState), true);
  assert.equal(applyDemoEdgePreset(edgeView, 'outer'), true);
  assert.deepEqual(edgeValues(), ['1100', '1001', '0110', '0011']);
  assert.equal(edgeState.selection instanceof CellSelection, true);
  const edgeHTML = letterSchema.nodes.tableHeader.spec.toDOM(edgeState.doc.nodeAt(tableCells[0]));
  assert.ok(edgeHTML[1].style.includes('border-left-style: none') && edgeHTML[1].style.includes('border-bottom-style: none'));
  assert.equal(edgeHTML[1]['data-demo-cell-edges'], '1100');
  const edgeWord = await makeDemoWordBlob(edgeState.doc);
  const edgeXml = strFromU8(unzipSync(new Uint8Array(await edgeWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(edgeXml.includes('w:val="nil"') && edgeXml.includes('w:val="single"'));
  const firstBorders = edgeXml.slice(edgeXml.indexOf('<w:tcBorders>'), edgeXml.indexOf('</w:tcBorders>'));
  assert.ok(firstBorders.includes('<w:top w:val="single"') && firstBorders.includes('<w:right w:val="single"') && firstBorders.includes('<w:bottom w:val="nil"') && firstBorders.includes('<w:left w:val="nil"'));
  assert.ok(edgeWord.warnings.some(w => w.includes('مرز مشترک')));
  assert.equal(undo(edgeState, tr => { edgeState = edgeState.apply(tr); }), true); assert.deepEqual(edgeState.doc.toJSON(), checkedDoc.toJSON());
  assert.equal(redo(edgeState, tr => { edgeState = edgeState.apply(tr); }), true); assert.deepEqual(edgeValues(), ['1100', '1001', '0110', '0011']);
  assert.equal(applyDemoEdgePreset(edgeView, 'inner'), true); assert.deepEqual(edgeValues(), ['0011', '0110', '1001', '1100']);
  for (const [side, expected] of [
    ['top', ['1000', '1000', '0000', '0000']],
    ['right', ['0100', '0000', '0100', '0000']],
    ['bottom', ['0000', '0000', '0010', '0010']],
    ['left', ['0000', '0001', '0000', '0001']],
  ]) {
    assert.equal(applyDemoEdgePreset(edgeView, side), true);
    assert.deepEqual(edgeValues(), expected);
    assert.equal(edgeState.selection instanceof CellSelection, true);
  }
  assert.equal(applyDemoEdgePreset(edgeView, 'none'), true); assert.deepEqual(edgeValues(), ['0000', '0000', '0000', '0000']);
  assert.equal(applyDemoEdgePreset(edgeView, 'all'), true); assert.deepEqual(edgeValues(), ['1111', '1111', '1111', '1111']);
  assert.equal(applyDemoEdgePreset(edgeView, 'all'), false);
  assert.equal(applyDemoEdgePreset(edgeView, 'default'), true); assert.deepEqual(edgeValues(), [null, null, null, null]);
  edgeView.editable = false; assert.equal(applyDemoEdgePreset(edgeView, 'none'), false); edgeView.editable = true;
  assert.equal(canApplyDemoEdgePreset(mergedSortState), false);
  assert.equal(applyDemoEdgePreset({ editable: true, state: mergedSortState, dispatch() { throw new Error('unexpected dispatch'); } }, 'none'), false);
  let subsetState = EditorState.create({ doc: checkedDoc, selection: CellSelection.create(checkedDoc, tableCells[1], tableCells[3]), plugins: [history()] });
  const subsetView = { editable: true, get state() { return subsetState; }, dispatch(tr) { subsetState = subsetState.apply(tr); } };
  assert.equal(applyDemoEdgePreset(subsetView, 'outer'), true);
  assert.deepEqual(tableCells.map(pos => subsetState.doc.nodeAt(pos).attrs.demoCellEdges), [null, '1101', null, '0111']);
  let subsetTr = subsetState.tr;
  assert.equal(setDemoCellAttribute(subsetState, subsetTr, 'demoCellBorderColor', 'red'), true); subsetState = subsetState.apply(subsetTr);
  subsetTr = subsetState.tr;
  assert.equal(setDemoCellAttribute(subsetState, subsetTr, 'demoCellBorderStyle', 'dashed'), true); subsetState = subsetState.apply(subsetTr);
  const subsetDOM = letterSchema.nodes.tableHeader.spec.toDOM(subsetState.doc.nodeAt(tableCells[1]));
  assert.ok(subsetDOM[1].style.includes('border-color: #b91c1c') && subsetDOM[1].style.includes('border-style: dashed') && subsetDOM[1].style.includes('border-bottom-style: none'));
  const subsetWord = await makeDemoWordBlob(subsetState.doc);
  const subsetXml = strFromU8(unzipSync(new Uint8Array(await subsetWord.blob.arrayBuffer()))['word/document.xml']);
  assert.ok(subsetXml.includes('w:color="b91c1c"') && subsetXml.includes('w:val="dashed"') && subsetXml.includes('w:val="nil"'));
  assert.equal(undo(subsetState, tr => { subsetState = subsetState.apply(tr); }), true);
  assert.equal(undo(subsetState, tr => { subsetState = subsetState.apply(tr); }), true);
  assert.equal(undo(subsetState, tr => { subsetState = subsetState.apply(tr); }), true);
  assert.deepEqual(subsetState.doc.toJSON(), checkedDoc.toJSON());
  let reversedState = EditorState.create({ doc: checkedDoc, selection: CellSelection.create(checkedDoc, tableCells[3], tableCells[0]), plugins: [history()] });
  const reversedView = { editable: true, get state() { return reversedState; }, dispatch(tr) { reversedState = reversedState.apply(tr); } };
  assert.equal(applyDemoEdgePreset(reversedView, 'right'), true);
  assert.deepEqual(tableCells.map(pos => reversedState.doc.nodeAt(pos).attrs.demoCellEdges), ['0100', '0000', '0100', '0000']);
  const rightWord = await makeDemoWordBlob(reversedState.doc);
  const rightXml = strFromU8(unzipSync(new Uint8Array(await rightWord.blob.arrayBuffer()))['word/document.xml']);
  const rightFirst = rightXml.slice(rightXml.indexOf('<w:tcBorders>'), rightXml.indexOf('</w:tcBorders>'));
  assert.ok(rightFirst.includes('<w:right w:val="single"') && rightFirst.includes('<w:left w:val="nil"'));
  assert.equal(undo(reversedState, tr => { reversedState = reversedState.apply(tr); }), true);
  assert.deepEqual(reversedState.doc.toJSON(), checkedDoc.toJSON());
  const oneEdgeState = EditorState.create({ doc: checkedDoc, selection: TextSelection.create(checkedDoc, tableCells[0] + 2) });
  assert.equal(canApplyDemoEdgePreset(oneEdgeState), true);
  let formatState = EditorState.create({ doc: checkedDoc, selection: CellSelection.create(checkedDoc, tableCells[1], tableCells[3]), plugins: [history()] });
  const selectedCellStats = demoTextStats(demoSelectedText(checkedDoc, formatState.selection));
  assert.equal(selectedCellStats.words, 2);
  assert.equal(demoTextStats(demoDocumentText(checkedDoc)).words, 4);

  let cellStyleState = EditorState.create({ doc: checkedDoc, selection: CellSelection.create(checkedDoc, tableCells[1], tableCells[3]), plugins: [history()] });
  let cellStyleTr = cellStyleState.tr;
  assert.equal(setDemoCellAttribute(cellStyleState, cellStyleTr, 'demoCellVerticalAlign', 'middle'), true);
  cellStyleState = cellStyleState.apply(cellStyleTr);
  assert.equal(cellStyleState.doc.nodeAt(tableCells[1]).attrs.demoCellVerticalAlign, 'middle');
  assert.equal(cellStyleState.doc.nodeAt(tableCells[3]).attrs.demoCellVerticalAlign, 'middle');
  assert.equal(cellStyleState.doc.nodeAt(tableCells[0]).attrs.demoCellVerticalAlign, null);
  assert.equal(getDemoCellAttribute(cellStyleState, 'demoCellVerticalAlign'), 'middle');
  cellStyleState = cellStyleState.apply(closeHistory(cellStyleState.tr));
  cellStyleTr = cellStyleState.tr;
  assert.equal(setDemoCellAttribute(cellStyleState, cellStyleTr, 'demoCellVerticalAlign', 'bottom'), true);
  cellStyleState = cellStyleState.apply(cellStyleTr);
  assert.equal(undo(cellStyleState, transaction => { cellStyleState = cellStyleState.apply(transaction); }), true);
  assert.equal(cellStyleState.doc.nodeAt(tableCells[3]).attrs.demoCellVerticalAlign, 'middle');
  for (const [key, value] of [['demoCellBorderColor', 'blue'], ['demoCellBorderStyle', 'dotted']]) {
    cellStyleState = cellStyleState.apply(closeHistory(cellStyleState.tr));
    let tr = cellStyleState.tr;
    assert.equal(setDemoCellAttribute(cellStyleState, tr, key, value), true);
    cellStyleState = cellStyleState.apply(tr);
    assert.equal(getDemoCellAttribute(cellStyleState, key), value);
    assert.equal(cellStyleState.doc.nodeAt(tableCells[1]).attrs[key], value);
    assert.equal(cellStyleState.doc.nodeAt(tableCells[3]).attrs[key], value);
    assert.equal(cellStyleState.doc.nodeAt(tableCells[0]).attrs[key], null);
    assert.equal(setDemoCellAttribute(cellStyleState, cellStyleState.tr, key, 'invalid'), false);
    assert.equal(undo(cellStyleState, transaction => { cellStyleState = cellStyleState.apply(transaction); }), true);
    assert.equal(getDemoCellAttribute(cellStyleState, key), '');
    assert.equal(redo(cellStyleState, transaction => { cellStyleState = cellStyleState.apply(transaction); }), true);
    assert.equal(getDemoCellAttribute(cellStyleState, key), value);
  }
  const serializedCells = letterSchema.nodeFromJSON(cellStyleState.doc.toJSON()); serializedCells.check();
  const cellDOM = letterSchema.nodes.tableCell.spec.toDOM(serializedCells.nodeAt(tableCells[3]));
  assert.ok(cellDOM[1].style.includes('vertical-align: middle'));
  assert.ok(cellDOM[1].style.includes('border-color: #0369a1') && cellDOM[1].style.includes('border-style: dotted'));
  assert.equal(cellDOM[1]['data-demo-cell-border-color'], 'blue');
  assert.equal(cellDOM[1]['data-demo-cell-border-style'], 'dotted');
  assert.equal(setDemoCellAttribute(cellStyleState, cellStyleState.tr, 'demoCellVerticalAlign', 'invalid'), false);
  // An already-matching anchor must not prevent updating other selected cells.
  cellStyleState = cellStyleState.apply(cellStyleState.tr.setNodeMarkup(tableCells[1], undefined, { ...cellStyleState.doc.nodeAt(tableCells[1]).attrs, demoCellVerticalAlign: 'top' }));
  assert.equal(getDemoCellAttribute(cellStyleState, 'demoCellVerticalAlign'), 'mixed');
  cellStyleTr = cellStyleState.tr;
  assert.equal(setDemoCellAttribute(cellStyleState, cellStyleTr, 'demoCellVerticalAlign', 'middle'), true);
  cellStyleState = cellStyleState.apply(cellStyleTr);
  assert.equal(getDemoCellAttribute(cellStyleState, 'demoCellVerticalAlign'), 'middle');
  cellStyleTr = cellStyleState.tr;
  assert.equal(setDemoCellAttribute(cellStyleState, cellStyleTr, 'demoCellVerticalAlign', null), true);
  cellStyleState = cellStyleState.apply(cellStyleTr);
  assert.equal(getDemoCellAttribute(cellStyleState, 'demoCellVerticalAlign'), '');
  let headerState = EditorState.create({ doc: checkedDoc, selection: TextSelection.create(checkedDoc, tableCells[3] + 2), plugins: [history()] });
  assert.equal(toggleHeader('column')(headerState, transaction => { headerState = headerState.apply(transaction); }), true);
  assert.equal(headerState.doc.nodeAt(tableCells[2]).type.name, 'tableHeader');
  assert.equal(headerState.doc.nodeAt(tableCells[3]).type.name, 'tableCell');
  assert.equal(undo(headerState, transaction => { headerState = headerState.apply(transaction); }), true);
  assert.equal(headerState.doc.nodeAt(tableCells[2]).type.name, 'tableCell');
  const cellHeadings = formatState.tr;
  assert.equal(setDemoBlockStyle(cellHeadings, 3), true);
  assert.equal(cellHeadings.doc.nodeAt(tableCells[1]).child(0).type.name, 'heading');
  assert.equal(cellHeadings.doc.nodeAt(tableCells[3]).child(0).attrs.level, 3);
  assert.equal(cellHeadings.doc.nodeAt(tableCells[0]).child(0).type.name, 'paragraph');
  cellHeadings.doc.check();

  assert.equal(setCellAttr('demoCellBackground', 'teal')(formatState, transaction => { formatState = formatState.apply(transaction); }), true);
  assert.equal(formatState.doc.nodeAt(tableCells[0]).attrs.demoCellBackground, null);
  assert.equal(formatState.doc.nodeAt(tableCells[1]).attrs.demoCellBackground, 'teal');
  assert.equal(formatState.doc.nodeAt(tableCells[2]).attrs.demoCellBackground, null);
  assert.equal(formatState.doc.nodeAt(tableCells[3]).attrs.demoCellBackground, 'teal');
  assert.equal(setCellAttr('demoCellBorder', 'thick')(formatState, transaction => { formatState = formatState.apply(transaction); }), true);
  assert.equal(formatState.doc.nodeAt(tableCells[1]).attrs.demoCellBorder, 'thick');
  const blockCellFormat = formatState.tr;
  assert.equal(setDemoBlockAttribute(blockCellFormat, 'demoLineHeight', '1.5'), true);
  formatState = formatState.apply(blockCellFormat);
  assert.equal(formatState.doc.nodeAt(tableCells[0]).child(0).attrs.demoLineHeight, null);
  assert.equal(formatState.doc.nodeAt(tableCells[1]).child(0).attrs.demoLineHeight, '1.5');
  assert.equal(formatState.doc.nodeAt(tableCells[2]).child(0).attrs.demoLineHeight, null);
  assert.equal(formatState.doc.nodeAt(tableCells[3]).child(0).attrs.demoLineHeight, '1.5');
  const formatRoundtrip = letterSchema.nodeFromJSON(formatState.doc.toJSON()); formatRoundtrip.check();
  assert.equal(formatRoundtrip.nodeAt(tableCells[3]).attrs.demoCellBackground, 'teal');
  assert.equal(undo(formatState, transaction => { formatState = formatState.apply(transaction); }), true);
  formatState.doc.check();

  assert.equal(checkedDoc.child(1).childCount, 2);
  let cellPosition = -1;
  checkedDoc.descendants((node, pos) => { if (cellPosition < 0 && node.type.name === 'tableCell') cellPosition = pos; });
  assert.ok(cellPosition >= 0);
  let tableState = EditorState.create({ doc: checkedDoc, selection: TextSelection.create(checkedDoc, cellPosition + 2), plugins: [history()] });
  assert.equal(addRowAfter(tableState, transaction => { tableState = tableState.apply(transaction); }), true);
  assert.equal(tableState.doc.child(1).childCount, 3);
  assert.equal(addColumnAfter(tableState, transaction => { tableState = tableState.apply(transaction); }), true);
  assert.equal(tableState.doc.child(1).child(0).childCount, 3);
  assert.equal(deleteRow(tableState, transaction => { tableState = tableState.apply(transaction); }), true);
  assert.equal(tableState.doc.child(1).childCount, 2);
  tableState.doc.check();
  assert.equal(letterSchema.nodeFromJSON(tableState.doc.toJSON()).child(1).child(0).childCount, 3);
  const tableAfterEdit = tableState.doc.toJSON();
  assert.equal(undo(tableState, transaction => { tableState = tableState.apply(transaction); }), true);
  tableState.doc.check();
  assert.equal(redo(tableState, transaction => { tableState = tableState.apply(transaction); }), true);
  assert.deepEqual(tableState.doc.toJSON(), tableAfterEdit);
  assert.equal(letterSchema.nodeFromJSON(demoLetterDocumentFromText('خط اول\\nخط دوم')).childCount, 2);
  const tableEdited = editInboxDemoDraft(draftLetter, { ...fakeEdit, richBody: tableState.doc.toJSON() });
  assert.equal(letterSchema.nodeFromJSON(tableEdited.resource.richBody).child(1).child(0).childCount, 3);
  const richSample = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'نمونه', marks: [{ type: 'bold' }] }] }] };
  const richEdited = editInboxDemoDraft(draftLetter, { ...fakeEdit, richBody: richSample });
  assert.deepEqual(richEdited.resource.richBody, richSample);
  assert.equal(richEdited.resource.body, fakeEdit.body);
  assert.equal(editInboxDemoDraft(signedLetter, { ...fakeEdit, richBody: richSample }), signedLetter);
  assert.equal(editInboxDemoDraft(imageLetter, { ...fakeEdit, richBody: richSample }).resource.richBody, undefined);
  const draftWithImage = editInboxDemoDraft(draftLetter, { ...fakeEdit, richBody: imageDocument });
  assert.equal(inboxDemoIndicators(draftWithImage).hasImage, true);
  assert.equal(inboxDemoIndicators(draftWithImage).hasAttachments, false);
  assert.equal(editInboxDemoDraft(signedLetter, { ...fakeEdit, richBody: imageDocument }), signedLetter);


  const sampleRows = { items: [{ id: 1, name: 'قلم', quantity: '۲', unit: 'عدد', note: '' }], past: [], nextId: 2 };
  const newRows = reduceSampleItems(sampleRows, { type: 'add', value: { name: 'قلم دوم', quantity: '۳', unit: 'عدد', note: '' } });
  assert.equal(newRows.items.length, 2);
  const deletedRows = reduceSampleItems(newRows, { type: 'delete', id: 1 });
  assert.deepEqual(reduceSampleItems(deletedRows, { type: 'undo' }).items, newRows.items);
  const updatedRows = reduceSampleItems(newRows, { type: 'edit', item: { ...newRows.items[0], quantity: '۴' } });
  assert.equal(updatedRows.items[0].quantity, '۴');
  assert.deepEqual(reduceSampleItems(updatedRows, { type: 'undo' }).items, newRows.items);
  assert.equal(reduceSampleItems(newRows, { type: 'add', value: { name: '', quantity: '۲', unit: 'عدد', note: '' } }), newRows);
  assert.equal(reduceSampleItems(newRows, { type: 'delete', id: 999 }), newRows);
  assert.equal(sampleQuantity('۱۲۳'), 123);
  assert.equal(sampleQuantity('١٢'), 12);
  assert.equal(sampleQuantity('۰'), null);
  assert.equal(sampleQuantity('۱٫۵'), null);
  assert.equal(samplePurchaseItemError({ id: 1, name: 'قلم فرضی', quantity: '۲', unit: 'عدد', note: '' }), null);
  assert.ok(samplePurchaseItemError({ id: 1, name: '', quantity: '۲', unit: 'عدد', note: '' }));
  let inline = createInlineItems();
  assert.equal(inline.items.length, 10);
  assert.equal(validateInlineItems(inline.items).empty, true);
  assert.equal(reduceInlineItems(inline, { type: 'submit' }), inline);
  inline = reduceInlineItems(inline, { type: 'edit', id: 1, field: 'name', value: ' کاغذ ' });
  assert.ok(validateInlineItems(inline.items).errors[1]);
  assert.equal(reduceInlineItems(inline, { type: 'submit' }), inline);
  inline = reduceInlineItems(inline, { type: 'edit', id: 1, field: 'quantity', value: '۲' });
  inline = reduceInlineItems(inline, { type: 'edit', id: 1, field: 'unit', value: ' بسته ' });
  inline = reduceInlineItems(inline, { type: 'edit', id: 2, field: 'note', value: 'فقط توضیح' });
  assert.ok(validateInlineItems(inline.items).errors[2]);
  inline = reduceInlineItems(inline, { type: 'delete', id: 2 });
  assert.equal(inline.items[1].id, 3);
  inline = reduceInlineItems(inline, { type: 'edit', id: 3, field: 'name', value: 'ویرایش بعد از حذف' });
  inline = reduceInlineItems(inline, { type: 'undoDelete' });
  assert.equal(inline.items[1].id, 2);
  assert.equal(inline.items[2].name, 'ویرایش بعد از حذف');
  inline = reduceInlineItems(inline, { type: 'delete', id: 2 });
  inline = reduceInlineItems(inline, { type: 'edit', id: 3, field: 'name', value: '' });
  inline = reduceInlineItems(inline, { type: 'add' });
  assert.equal(inline.items[inline.items.length - 1].id, 11);
  inline = reduceInlineItems(inline, { type: 'submit' });
  assert.equal(inline.items.length, 1);
  assert.equal(inline.items[0].name, 'کاغذ');
  assert.equal(inline.items[0].unit, 'بسته');
  assert.equal(inline.deleted.length, 0);
  inline = reduceInlineItems(inline, { type: 'add' });
  assert.equal(inline.items[1].id, 12);

  assert.equal(samplePurchaseSteps('consumable').some(s => s.id === 'property'), false);
  assert.equal(samplePurchaseSteps('asset').at(-2).id, 'property');
  assert.equal(samplePurchaseSteps('asset').at(-1).id, 'handover');
  assert.equal(moveSamplePurchase(0, -1, 'consumable'), 0);
  assert.equal(moveSamplePurchase(100, 1, 'asset'), samplePurchaseSteps('asset').length - 1);
  const collaboration = newCollaborationDemo();
  assert.equal(addCollaborationStage(collaboration, 'region', 'planning', 'نباید اعمال شود'), collaboration);
  let collaborativeDraft = markCollaborationReady(collaboration, 'planning');
  collaborativeDraft = addCollaborationStage(collaborativeDraft, 'planning', 'planning', 'بررسی بودجه');
  assert.equal(collaborativeDraft.sections.planning.ready, false);
  const addedStageId = collaborativeDraft.sections.planning.stages.at(-1).id;
  assert.equal(renameCollaborationStage(collaborativeDraft, 'region', 'planning', addedStageId, 'ویرایش غیرمجاز'), collaborativeDraft);
  collaborativeDraft = renameCollaborationStage(collaborativeDraft, 'planning', 'planning', addedStageId, 'بررسی جدید');
  assert.equal(collaborativeDraft.sections.planning.stages.at(-1).name, 'بررسی جدید');
  assert.equal(removeCollaborationStage(collaborativeDraft, 'region', 'planning', addedStageId), collaborativeDraft);
  collaborativeDraft = markCollaborationReady(markCollaborationReady(collaborativeDraft, 'region'), 'planning');
  const suggestedBoundary = proposeDemoBoundary(collaborativeDraft, 'region', 'ارسال پرونده');
  assert.equal(approveDemoBoundary(suggestedBoundary, 'region'), suggestedBoundary);
  assert.equal(markCollaborationReady(suggestedBoundary, 'region'), suggestedBoundary);
  const acceptedBoundary = approveDemoBoundary(suggestedBoundary, 'planning');
  assert.equal(acceptedBoundary.boundary, 'ارسال پرونده');
  assert.equal(acceptedBoundary.sections.region.ready, false);
  assert.equal(acceptedBoundary.sections.planning.ready, false);
  assert.equal(rejectDemoBoundary(suggestedBoundary, 'planning').boundary, collaboration.boundary);
  const groupedBase = { ...wf, groups: [{ id: 'g', name: 'منطقه نمونه', color: '#6366f1', x: 30, y: 20 }] };
  const groupedWorkflow = assignDemoGroup(assignDemoGroup(groupedBase, 'a', 'g'), 'b', 'g');
  assert.equal(assignDemoGroup(groupedWorkflow, 'a', 'missing'), groupedWorkflow);
  assert.equal(assignDemoGroup(groupedWorkflow, 'a', 'g'), groupedWorkflow);
  assert.equal(renameDraftNode(groupedWorkflow, 'a', 'درخواست جدید', 'کارشناس').nodes[0].groupId, 'g');
  const shiftedGroup = moveDemoGroup(groupedWorkflow, 'g', 30, 40);
  assert.deepEqual(shiftedGroup.positions.a, { x: 80, y: 140 });
  assert.deepEqual(shiftedGroup.positions.b, { x: 340, y: 140 });
  assert.deepEqual(shiftedGroup.edges, wf.edges);
  const shiftHistory = reduceDraftHistory({ past: [], present: groupedWorkflow, future: [] }, { type: 'change', update: d => moveDemoGroup(d, 'g', 30, 40) });
  assert.deepEqual(reduceDraftHistory(shiftHistory, { type: 'undo' }).present, groupedWorkflow);
  assert.deepEqual(reduceDraftHistory(reduceDraftHistory(shiftHistory, { type: 'undo' }), { type: 'redo' }).present, shiftedGroup);
  assert.deepEqual(moveDemoGroup(groupedWorkflow, 'g', -9999, 0).positions.a, { x: 0, y: 100 });
  const noGroup = removeDemoGroup(groupedWorkflow, 'g');
  assert.equal(noGroup.nodes[0].groupId, undefined);
  assert.deepEqual(noGroup.edges, groupedWorkflow.edges);
  const traceStart = beginDemoTrace(wf);
  assert.deepEqual(traceStart, { nodes: ['a'], edges: [] });
  const traceNext = advanceDemoTrace(wf, traceStart, 0);
  assert.deepEqual(traceNext, { nodes: ['a', 'b'], edges: [0] });
  assert.equal(advanceDemoTrace(wf, traceNext, 0), traceNext);
  assert.deepEqual(backDemoTrace(traceNext), traceStart);
  assert.equal(beginDemoTrace({ nodes: [], edges: [] }), null);
  const hist0 = { past: [], present: wf, future: [] };
  const hist1 = reduceDraftHistory(hist0, { type: 'change', update: d => ({ ...d, edges: [] }) });
  assert.deepEqual(hist1.present.edges, []);
  const hist2 = reduceDraftHistory(hist1, { type: 'undo' });
  assert.deepEqual(hist2.present, wf);
  assert.deepEqual(reduceDraftHistory(hist2, { type: 'redo' }).present, hist1.present);
  const branched = reduceDraftHistory(hist2, { type: 'change', update: d => renameDraftNode(d, 'a', 'نام جدید', 'کارشناس') });
  assert.equal(branched.future.length, 0);
  assert.equal(reduceDraftHistory(hist0, { type: 'undo' }), hist0);
  const movedHistory = reduceDraftHistory(hist0, { type: 'change', update: d => ({ ...d, positions: { a: { x: 120, y: 80 } } }) });
  assert.deepEqual(movedHistory.present.positions.a, { x: 120, y: 80 });
  assert.deepEqual(reduceDraftHistory(movedHistory, { type: 'undo' }).present, wf);
  assert.deepEqual(reduceDraftHistory(reduceDraftHistory(movedHistory, { type: 'undo' }), { type: 'redo' }).present.positions.a, { x: 120, y: 80 });
  const configuredStage = configureDraftNode(groupedWorkflow, 'a', 'ثبت خرید', 'کارشناس', 'items', 'required');
  assert.equal(configuredStage.nodes[0].form, 'items');
  assert.equal(configuredStage.nodes[0].attachment, 'required');
  assert.equal(configuredStage.nodes[0].groupId, 'g');
  assert.deepEqual(configuredStage.edges, groupedWorkflow.edges);
  assert.equal(configureDraftNode(groupedWorkflow, 'a', ' ', 'کارشناس', 'items', 'required'), groupedWorkflow);
  assert.equal(configureDraftNode(groupedWorkflow, 'missing', 'عنوان', 'کارشناس', 'items', 'required'), groupedWorkflow);
  const configHistory = reduceDraftHistory({ past: [], present: groupedWorkflow, future: [] }, { type: 'change', update: d => configureDraftNode(d, 'a', 'ثبت خرید', 'کارشناس', 'items', 'required') });
  assert.deepEqual(reduceDraftHistory(configHistory, { type: 'undo' }).present, groupedWorkflow);
  assert.deepEqual(reduceDraftHistory(reduceDraftHistory(configHistory, { type: 'undo' }), { type: 'redo' }).present, configuredStage);
  const renamedWf = renameDraftNode(wf, 'a', ' مرحله تازه ', ' مسئول تازه ');
  assert.equal(renamedWf.nodes[0].name, 'مرحله تازه');
  assert.equal(renamedWf.nodes[0].id, 'a');
  assert.deepEqual(renamedWf.edges, wf.edges);
  assert.equal(renameDraftNode(wf, 'a', ' ', 'مسئول'), wf);
  assert.equal(renameDraftNode(wf, 'x', 'نام', 'مسئول'), wf);
  const changedEdge = editDraftEdge(wf, 0, { from: 'b', to: 'a', condition: ' بازگشت ' });
  assert.deepEqual(changedEdge.edges[0], { from: 'b', to: 'a', condition: 'بازگشت' });
  assert.equal(editDraftEdge(wf, 0, { from: 'a', to: 'a', condition: 'تأیید' }), wf);
  assert.equal(editDraftEdge(wf, 0, { from: 'a', to: 'x', condition: 'تأیید' }), wf);
  assert.equal(editDraftEdge(wf, 3, wf.edges[0]), wf);
  const duplicated = { ...wf, edges: [...wf.edges, { from: 'b', to: 'a', condition: 'بازگشت' }] };
  assert.equal(editDraftEdge(duplicated, 0, { from: 'b', to: 'a', condition: 'بازگشت' }), duplicated);
  assert.ok(validateWorkflowDraft({ ...wf, edges: [] }).some(e => e.includes('مسیری وجود ندارد')));
  assert.ok(validateWorkflowDraft({ ...wf, edges: [{ from: 'a', to: 'x', condition: '' }] }).length >= 2);
  assert.ok(validateWorkflowDraft({ ...wf, edges: [...wf.edges, ...wf.edges] }).some(e => e.includes('تکراری')));
  assert.ok(validateWorkflowDraft({ ...wf, nodes: [...wf.nodes, { id: 'c', name: 'بدون مسئول', role: '' }] }).length > 0);
  assert.deepEqual(procurementCounts(PROCUREMENT_STAGES), { done: 2, active: 1, future: 5 });
  assert.equal(new Set(PROCUREMENT_STAGES.map(s => s.id)).size, PROCUREMENT_STAGES.length);
  assert.equal(PROCUREMENT_BRANCHES.length, 2);
  assert.ok(PROCUREMENT_BRANCHES.every(b => PROCUREMENT_STAGES.some(s => s.id === b.from) && b.stage.status === 'future'));
  assert.ok(PROCUREMENT_STAGES.filter(s => s.status === 'future').every(s => s.elapsedHours === null));
  for (const e of CONTRACT_OVERSIGHT_EVENTS) {
    assert.ok(CONTRACT_OVERSIGHT_DETAILS[e.id]);
    for (const id of CONTRACT_OVERSIGHT_DETAILS[e.id].related) assert.ok(CONTRACT_OVERSIGHT_EVENTS.some(r => r.id === id && r.contractId === e.contractId));
    assert.ok(CONTRACT_OVERSIGHT_SUMMARIES[e.contractId]);
  }
  assert.equal(filterDemoOversightEvents(CONTRACT_OVERSIGHT_EVENTS, ['c1'], '').length, 3);
  assert.equal(filterDemoOversightEvents(CONTRACT_OVERSIGHT_EVENTS, ['c1'], 'c3').length, 0);
  assert.equal(filterDemoOversightEvents(CONTRACT_OVERSIGHT_EVENTS, [], '').length, 0);
  const allUnits = ['منطقه ۸ فرضی', 'معاونت حمل‌ونقل فرضی', 'معاونت خدمات شهری فرضی'];
  const mgmt = buildDemoManagementReport(DEMO_CONTRACTS, allUnits);
  assert.equal(mgmt.rows.length, 5);
  assert.equal(mgmt.totals.netCents, 12500);
  assert.equal(mgmt.totals.paidCents, 3500);
  assert.equal(mgmt.totals.balanceCents, 9000);
  assert.equal(mgmt.totals.unreviewed, 3);
  const singleUnit = buildDemoManagementReport(DEMO_CONTRACTS, [allUnits[1]]);
  assert.deepEqual(singleUnit.rows.map(c => c.id), ['c3']);
  assert.equal(singleUnit.totals.balanceCents, 6000);
  assert.equal(buildDemoManagementReport(DEMO_CONTRACTS, []).rows.length, 0);
  const duplicates = buildDemoManagementReport([...DEMO_CONTRACTS, { ...DEMO_CONTRACTS[2] }], allUnits);
  assert.equal(duplicates.withheld, 1);
  assert.equal(duplicates.rows.some(c => c.id === 'c3'), false);
  assert.equal(duplicates.totals.netCents, 4500);
  assert.equal(transitionDemoInvoice(reviewed, 'management', 'finance'), reviewed);

  assert.deepEqual(filterDemoReport([partial, DEMO_CONTRACTS[1]], 'unreviewed').map(c => c.id), ['c2']);
  assert.deepEqual(filterDemoReport([partial, DEMO_CONTRACTS[1]], 'balance').map(c => c.id), ['c1']);
  const settled = recordDemoPayment(partial, 'finance8', 90);
  assert.deepEqual(filterDemoReport([partial, settled], 'settled'), [settled]);
  const csv = exportDemoReportCsv([partial, DEMO_CONTRACTS[1], { ...partial, title: '=1+1' }]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes('بررسی‌نشده'));
  assert.ok(csv.includes('\"70\",\"\",\"\",\"\"'));


  assert.equal(transitionDemoInvoice(reviewed, 'contractor', 'finance'), reviewed);
  assert.deepEqual(DEMO_PROCESSES.map(p => p.id), ['article', 'underpass', 'health']);
  for (const process of DEMO_PROCESSES) {
    const initial = newDemoCase();
    assert.equal(returnDemoCase(initial, process), initial);
    const assigned = handoverDemoCase(initial);
    assert.equal(handoverDemoCase(assigned), assigned);
    const advanced = advanceDemoCase(assigned, process);
    assert.equal(advanced.stage, 1);
    assert.equal(advanced.ownerOverride, null);
    assert.equal(advanced.version, 1);
    assert.equal(returnDemoCase(advanced, process).stage, 0);
    let end = initial;
    for (let i = 0; i < process.stages.length + 1; i++) end = advanceDemoCase(end, process);
    assert.equal(end.stage, process.stages.length - 1);
    assert.equal(advanceDemoCase(end, process), end);
  }
  assert.equal(DEMO_XRAY_FLOORS.find(f => f.id === 'F2').information, 'missing');
  assert.deepEqual(visibleDemoXrayMarks('F2', ['water', 'gas', 'egress']), []);
  assert.deepEqual(visibleDemoXrayMarks(null, ['gas']), []);
  assert.deepEqual(visibleDemoXrayMarks('G', []).map(m => m.id), []);
  assert.deepEqual(visibleDemoXrayMarks('G', ['gas']).map(m => m.id), ['gas']);
  assert.deepEqual(visibleDemoXrayMarks('F1', ['gas']), []);
  const areaBuildings = [{ id: 'a', label: 'الف', x: 0, y: 0 }, { id: 'b', label: 'ب', x: 3, y: 4 }, { id: 'c', label: 'ج', x: 30, y: 0 }];
  const area = selectDemoAreaBuildings(areaBuildings, { x: 0, y: 0 }, 10, 5, null);
  assert.deepEqual(area.map(b => b.id), ['a', 'b']);
  assert.deepEqual(area.map(b => b.locationStatus), ['candidate', 'candidate']);
  const confirmedArea = selectDemoAreaBuildings(areaBuildings, { x: 0, y: 0 }, 10, 5, 'b');
  assert.equal(confirmedArea[1].locationStatus, 'confirmed');
  assert.equal(confirmedArea[0].locationStatus, 'adjacent');
  assert.equal(selectDemoAreaBuildings(areaBuildings, { x: NaN, y: 0 }, 10, 5, null).length, 0);
  assert.equal(selectDemoAreaBuildings(areaBuildings, { x: 0, y: 0 }, 4, 5, null).length, 0);
  const stair = makeXrayItem('stairs', 1.12, 2.14, 's1');
  assert.equal(stair.x, 1); assert.equal(stair.y, 2.25);
  assert.equal(stair.width, 2); assert.equal(validXrayItem(stair), true);
  assert.equal(validXrayItem({ ...stair, width: -1 }), false);
  assert.equal(validXrayItem({ ...stair, height: Infinity }), false);
  assert.ok(XRAY_SYMBOLS.hydrant && XRAY_SYMBOLS.gasMeter && XRAY_SYMBOLS.powerMeter && XRAY_SYMBOLS.window);
  assert.equal(xrayWarnings([stair]).length, 1);
  assert.equal(xrayWarnings([stair, makeXrayItem('exit', 1, 1, 'e')]).length, 0);
  const wall = { ...makeXrayItem('wall', 2, 3, 'w'), rotation: 90 };
  const door = makeXrayItem('door', 2.25, 4, 'd');
  const snapped = snapOpeningToWall(door, [wall]);
  assert.ok(snapped); assert.ok(Math.abs(snapped.x - 2) < 1e-9); assert.equal(snapped.y, 4); assert.equal(snapped.rotation, 90);
  assert.equal(snapOpeningToWall(door, [{ ...wall, width: 0.5 }]), null);
  assert.equal(snapOpeningToWall(door, [{ ...wall, x: 10 }]), null);
  assert.equal(snapOpeningToWall(stair, [wall]), null);
  const bg = { x: 0, y: 0, width: 20, height: 10 };
  assert.deepEqual(calibrateXrayImage(bg, { x: 2, y: 2 }, { x: 4, y: 2 }, 4), { x: -2, y: -2, width: 40, height: 20 });
  assert.equal(calibrateXrayImage(bg, { x: 2, y: 2 }, { x: 2, y: 2 }, 4), null);
  assert.equal(calibrateXrayImage(bg, { x: 2, y: 2 }, { x: 4, y: 2 }, -1), null);
  const oldDraft = { version: 1, renovationCode: '123', plate: '42', floors: [{ id: 'ground', name: 'همکف', items: [stair] }] };
  assert.equal(Object.keys(parseXrayDraft(oldDraft).backgrounds).length, 0);
  const draftV2 = { ...oldDraft, version: 2, backgrounds: [{ floorId: 'ground', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', bounds: { x: -2, y: 3, width: 10, height: 8 }, calibrated: true }] };
  const restored = parseXrayDraft(JSON.parse(serializeXrayDraft(parseXrayDraft(draftV2))));
  assert.equal(restored.backgrounds.ground.calibrated, true);
  assert.deepEqual(restored.backgrounds.ground.bounds, draftV2.backgrounds[0].bounds);
  assert.equal(restored.backgrounds.ground.dataUrl, draftV2.backgrounds[0].dataUrl);
  assert.throws(() => parseXrayDraft({ ...draftV2, backgrounds: [{ ...draftV2.backgrounds[0], dataUrl: 'https://example.com/a.png' }] }));
  assert.throws(() => parseXrayDraft({ ...draftV2, backgrounds: [{ ...draftV2.backgrounds[0], dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] }));
  assert.throws(() => parseXrayDraft({ ...draftV2, backgrounds: [{ ...draftV2.backgrounds[0], floorId: 'other' }] }));
  assert.throws(() => parseXrayDraft({ ...draftV2, backgrounds: [{ ...draftV2.backgrounds[0], bounds: { ...bg, width: -1 } }] }));
  assert.throws(() => serializeXrayDraft({ ...restored, renovationCode: 'a'.repeat(XRAY_DRAFT_MAX_BYTES) }));
  const draftText = serializeXrayDraft(restored), passphrase = 'sample passphrase 123';
  const encryptedDraft = await encryptXrayDraft(draftText, passphrase);
  assert.equal(isEncryptedXrayDraft(encryptedDraft), true);
  assert.equal(await decryptXrayDraft(encryptedDraft, passphrase), draftText);
  const anotherEncryption = await encryptXrayDraft(draftText, passphrase);
  assert.notDeepEqual(encryptedDraft, anotherEncryption);
  assert.equal(new TextDecoder().decode(encryptedDraft).includes('ground'), false);
  await assert.rejects(() => decryptXrayDraft(encryptedDraft, 'wrong passphrase 456'));
  await assert.rejects(() => encryptXrayDraft(draftText, 'short'));
  const tampered = encryptedDraft.slice(); tampered[tampered.length - 1] ^= 1;
  await assert.rejects(() => decryptXrayDraft(tampered, passphrase));
  const badHeader = encryptedDraft.slice(); badHeader[8] ^= 1;
  await assert.rejects(() => decryptXrayDraft(badHeader, passphrase));
  await assert.rejects(() => decryptXrayDraft(encryptedDraft.slice(0, 10), passphrase));
  console.log('✓ frontend simulations including Phase CK and schematic editor OK');
})();
`,
    );
    execFileSync(path.join(ROOT, 'node_modules/.bin/esbuild'), [tsFile, '--bundle', '--platform=node', '--format=esm', `--outfile=${mjsFile}`], {
      cwd: ROOT,
      stdio: 'pipe',
    });
    execFileSync(process.execPath, [mjsFile], { cwd: ROOT, stdio: 'inherit' });

    // Phase BX: Audio pack parity (all 19 cues present in both /nav and /nav_warm)
    const navFiles = fs.readdirSync(path.join(ROOT, 'public/audio/nav')).filter((f) => f.endsWith('.mp3')).sort();
    const warmFiles = fs.readdirSync(path.join(ROOT, 'public/audio/nav_warm')).filter((f) => f.endsWith('.mp3')).sort();
    assert.deepEqual(warmFiles, navFiles, 'nav_warm/ must match nav/ 19/19');
    console.log(`✓ audio pack parity OK (${navFiles.length}/${warmFiles.length} mp3 cues)`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

execFileSync(process.execPath, ['scripts/test-letter-font-template-service.mjs'], { cwd: ROOT, stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/test-xray-policy.mjs'], { cwd: ROOT, stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/test-xray-coverage-service.mjs'], { cwd: ROOT, stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/test-xray-coverage-pg-store.mjs'], { cwd: ROOT, stdio: 'inherit' });
execFileSync('npm', ['--prefix', 'backend', 'run', 'check'], { cwd: ROOT, stdio: 'inherit' });
execFileSync('npm', ['--prefix', 'backend', 'run', 'migrate:dry'], { cwd: ROOT, stdio: 'inherit' });
await runBackendChecks();
runFrontendSimChecks();
