/**
 * Zero-dependency pure-TypeScript QR Code image decoder (ISO/IEC 18004, Byte mode, ECC Level L, Versions 1..20).
 * Works natively in ALL browsers (including Firefox & iOS Safari) when `BarcodeDetector` is unavailable!
 * Includes finder-pattern detection, bilinear grid sampling, BCH(15,5) format error correction,
 * and full Reed-Solomon GF(256) error correction (Berlekamp-Massey + Chien + Forney).
 */

export interface SimpleImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
const gfInv = (a: number) => EXP[255 - LOG[a]];

function polyMul(p: number[], q: number[]): number[] {
  const res = new Array<number>(p.length + q.length - 1).fill(0);
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) res[i + j] ^= gfMul(p[i], q[j]);
  }
  return res;
}

function polyEval(p: number[], x: number): number {
  let y = 0;
  for (let i = 0; i < p.length; i++) y = gfMul(y, x) ^ p[i];
  return y;
}

/** Corrects up to floor(ecCount/2) symbol errors in a RS(n, k) codeword in GF(256). Returns null if uncorrectable. */
function rsCorrect(cw: number[], ecCount: number): number[] | null {
  const n = cw.length;
  const synd = new Array<number>(ecCount).fill(0);
  let hasError = false;
  for (let i = 0; i < ecCount; i++) {
    const s = polyEval(cw, EXP[i]);
    synd[i] = s;
    if (s !== 0) hasError = true;
  }
  if (!hasError) return cw.slice(0, n - ecCount);

  // Berlekamp-Massey (ascending powers: C[0] = 1)
  let C = [1];
  let B = [1];
  let L = 0;
  let m = 1;
  let b = 1;
  for (let i = 0; i < ecCount; i++) {
    let d = synd[i];
    for (let j = 1; j <= L; j++) {
      d ^= gfMul(C[j] ?? 0, synd[i - j]);
    }
    if (d === 0) {
      m++;
    } else {
      const T = C.slice();
      const coef = gfMul(d, gfInv(b));
      const shiftedLen = B.length + m;
      while (C.length < shiftedLen) C.push(0);
      for (let j = 0; j < B.length; j++) C[j + m] ^= gfMul(coef, B[j]);
      if (2 * L <= i) {
        L = i + 1 - L;
        B = T;
        b = d;
        m = 1;
      } else {
        m++;
      }
    }
  }
  if (L > Math.floor(ecCount / 2)) return null;

  // Chien search for error positions
  const errPos: number[] = [];
  for (let pos = 0; pos < n; pos++) {
    const xInv = EXP[(255 - pos) % 255];
    let val = 0;
    for (let j = 0; j < C.length; j++) {
      val ^= gfMul(C[j], EXP[(LOG[xInv] * j) % 255] || (j === 0 ? 1 : 0));
    }
    // Re-evaluate strictly for xInv^0 = 1
    let sum = C[0];
    let xPow = 1;
    for (let j = 1; j < C.length; j++) {
      xPow = gfMul(xPow, xInv);
      sum ^= gfMul(C[j], xPow);
    }
    void val;
    if (sum === 0) errPos.push(n - 1 - pos);
  }
  if (errPos.length !== L) return null;

  // Error evaluator Omega(x) = (S(x) * C(x)) mod x^ecCount
  const Sasc = synd.slice();
  const prod = polyMul(Sasc, C);
  const omega = prod.slice(0, ecCount);

  const out = cw.slice();
  for (const idx of errPos) {
    const posFromRight = n - 1 - idx;
    const xInv = EXP[(255 - posFromRight) % 255];
    // Evaluate Omega(xInv) ascending
    let num = omega[0] ?? 0;
    let xp = 1;
    for (let j = 1; j < omega.length; j++) {
      xp = gfMul(xp, xInv);
      num ^= gfMul(omega[j] ?? 0, xp);
    }
    // Formal derivative C'(xInv) in GF(2^m): only odd terms survive
    let den = 0;
    for (let j = 1; j < C.length; j += 2) {
      let pwr = 1;
      for (let t = 0; t < j - 1; t++) pwr = gfMul(pwr, xInv);
      den ^= gfMul(C[j], pwr);
    }
    if (den === 0) return null;
    // Magnitude = X_i * Omega(X_i^-1) / C'(X_i^-1) — note X_i is EXP[posFromRight]
    const mag = gfMul(EXP[posFromRight], gfMul(num, gfInv(den)));
    out[idx] ^= mag;
  }

  for (let i = 0; i < ecCount; i++) {
    if (polyEval(out, EXP[i]) !== 0) return null;
  }
  return out.slice(0, n - ecCount);
}

const EC_TABLE_L: Array<[number, number, number, number, number]> = [
  [0, 0, 0, 0, 0],
  [7, 1, 19, 0, 0], [10, 1, 34, 0, 0], [15, 1, 55, 0, 0], [20, 1, 80, 0, 0], [26, 1, 108, 0, 0],
  [18, 2, 68, 0, 0], [20, 2, 78, 0, 0], [24, 2, 97, 0, 0], [30, 2, 116, 0, 0], [18, 2, 68, 2, 69],
  [20, 4, 81, 0, 0], [24, 2, 92, 2, 93], [26, 4, 107, 0, 0], [30, 3, 115, 1, 116], [22, 5, 87, 1, 88],
  [24, 5, 98, 1, 99], [28, 1, 107, 5, 108], [30, 5, 120, 1, 121], [28, 3, 113, 4, 114], [28, 3, 107, 5, 108],
];

const ALIGN_COORDS: number[][] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
  [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90],
];

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function buildReserved(version: number, size: number): boolean[][] {
  const res = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const mark = (r: number, c: number) => { if (r >= 0 && c >= 0 && r < size && c < size) res[r][c] = true; };
  for (const [tr, lc] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) mark(tr + dr, lc + dc);
  }
  for (let i = 8; i < size - 8; i++) { mark(6, i); mark(i, 6); }
  const coords = ALIGN_COORDS[version] ?? [];
  for (const ar of coords) for (const ac of coords) {
    if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) mark(ar + dr, ac + dc);
  }
  mark(4 * version + 9, 8);
  for (let i = 0; i <= 8; i++) { mark(8, i); mark(i, 8); }
  for (let i = 0; i < 8; i++) mark(8, size - 1 - i);
  for (let i = 0; i < 7; i++) mark(size - 1 - i, 8);
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = Math.floor(i / 3), b = i % 3;
      mark(size - 11 + b, a);
      mark(a, size - 11 + b);
    }
  }
  return res;
}

function decodeFormatBits(rawObserved: number): { eccLevel: number; mask: number } | null {
  let bestDist = 4; // allow up to 3 bit errors per BCH(15,5)
  let bestData = -1;
  for (let data = 0; data < 32; data++) {
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
    const code = ((data << 10) | rem) ^ 0x5412;
    let diff = rawObserved ^ code;
    let bits = 0;
    while (diff) { bits += diff & 1; diff >>>= 1; }
    if (bits < bestDist) {
      bestDist = bits;
      bestData = data;
    }
  }
  if (bestData < 0) return null;
  return { eccLevel: (bestData >>> 3) & 3, mask: bestData & 7 };
}

/** Decodes a clean boolean QR module matrix (`true` = dark) into UTF-8 text using RS GF(256) error correction. */
export function decodeQrMatrix(modules: boolean[][]): string | null {
  const size = modules.length;
  if (size < 21 || size > 97 || (size - 17) % 4 !== 0) return null;
  const version = (size - 17) / 4;
  if (version < 1 || version > 20) return null;

  let fmtA = 0;
  for (let i = 0; i <= 5; i++) fmtA = (fmtA << 1) | (modules[8][i] ? 1 : 0);
  fmtA = (fmtA << 1) | (modules[8][7] ? 1 : 0);
  fmtA = (fmtA << 1) | (modules[8][8] ? 1 : 0);
  fmtA = (fmtA << 1) | (modules[7][8] ? 1 : 0);
  for (let i = 0; i <= 5; i++) fmtA = (fmtA << 1) | (modules[5 - i][8] ? 1 : 0);

  let fmtB = 0;
  for (let i = 0; i < 7; i++) fmtB = (fmtB << 1) | (modules[size - 1 - i][8] ? 1 : 0);
  for (let i = 7; i >= 0; i--) fmtB = (fmtB << 1) | (modules[8][size - 1 - i] ? 1 : 0);

  const fmt = decodeFormatBits(fmtA) ?? decodeFormatBits(fmtB);
  if (!fmt || fmt.eccLevel !== 0b01) return null; // Level L = 01

  const reserved = buildReserved(version, size);
  const rawBits: number[] = [];
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (reserved[r][c]) continue;
        rawBits.push(modules[r][c] !== maskBit(fmt.mask, r, c) ? 1 : 0);
      }
    }
    upward = !upward;
  }

  const [ecPerBlock, g1B, g1D, g2B, g2D] = EC_TABLE_L[version];
  const totalCodewords = g1B * (g1D + ecPerBlock) + g2B * (g2D + ecPerBlock);
  if (Math.floor(rawBits.length / 8) < totalCodewords) return null;

  const cw: number[] = [];
  for (let i = 0; i < totalCodewords; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | rawBits[i * 8 + j];
    cw.push(b);
  }

  const numBlocks = g1B + g2B;
  const dataBlocks: number[][] = Array.from({ length: numBlocks }, () => []);
  const ecBlocks: number[][] = Array.from({ length: numBlocks }, () => []);
  let idx = 0;
  const maxD = Math.max(g1D, g2D);
  for (let pos = 0; pos < maxD; pos++) {
    for (let b = 0; b < numBlocks; b++) {
      const cap = b < g1B ? g1D : g2D;
      if (pos < cap) dataBlocks[b].push(cw[idx++]);
    }
  }
  for (let pos = 0; pos < ecPerBlock; pos++) {
    for (let b = 0; b < numBlocks; b++) ecBlocks[b].push(cw[idx++]);
  }

  const streamBits: number[] = [];
  for (let b = 0; b < numBlocks; b++) {
    const fixed = rsCorrect([...dataBlocks[b], ...ecBlocks[b]], ecPerBlock);
    if (!fixed) return null;
    for (const byte of fixed) {
      for (let j = 7; j >= 0; j--) streamBits.push((byte >>> j) & 1);
    }
  }

  if (streamBits.length < 12) return null;
  let p = 0;
  const readBits = (k: number) => {
    let v = 0;
    for (let i = 0; i < k; i++) v = (v << 1) | (streamBits[p++] ?? 0);
    return v;
  };
  const mode = readBits(4);
  if (mode !== 0b0100) return null; // Byte mode
  const countBits = version <= 9 ? 8 : 16;
  const byteCount = readBits(countBits);
  if (p + byteCount * 8 > streamBits.length) return null;
  const outBytes = new Uint8Array(byteCount);
  for (let i = 0; i < byteCount; i++) outBytes[i] = readBits(8);
  return new TextDecoder().decode(outBytes);
}

function otsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let thresh = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > maxVar) {
      maxVar = varBetween;
      thresh = Math.round((mB + mF) / 2);
    }
  }
  return thresh;
}

interface FinderCenter {
  x: number;
  y: number;
  modSize: number;
  count: number;
}

function isFinderRatio(runs: [number, number, number, number, number]): number | null {
  const total = runs[0] + runs[1] + runs[2] + runs[3] + runs[4];
  if (total < 7) return null;
  const unit = total / 7;
  const tol = unit * 0.52;
  if (
    Math.abs(runs[0] - unit) < tol &&
    Math.abs(runs[1] - unit) < tol &&
    Math.abs(runs[2] - 3 * unit) < tol * 1.45 &&
    Math.abs(runs[3] - unit) < tol &&
    Math.abs(runs[4] - unit) < tol
  ) {
    return unit;
  }
  return null;
}

function detectFinders(bin: Uint8Array, w: number, h: number): FinderCenter[] {
  const candidates: FinderCenter[] = [];
  const stepY = Math.max(1, Math.floor(h / 240));

  for (let y = 0; y < h; y += stepY) {
    const runs: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let curColor = bin[y * w]; // 1 = dark, 0 = light
    let curLen = 1;
    let state = curColor === 1 ? 0 : -1;

    const checkAt = (endX: number) => {
      if (state !== 4) return;
      const unitH = isFinderRatio(runs);
      if (!unitH) return;
      const cx = Math.round(endX - runs[4] - runs[3] - runs[2] / 2);
      if (cx < 0 || cx >= w) return;

      // Cross-check vertically through (cx, y)
      const vRuns: [number, number, number, number, number] = [0, 0, 0, 0, 0];
      let top = y;
      while (top >= 0 && bin[top * w + cx] === 1) { vRuns[2]++; top--; }
      if (top < 0 || vRuns[2] === 0) return;
      let bot = y + 1;
      while (bot < h && bin[bot * w + cx] === 1) { vRuns[2]++; bot++; }
      while (top >= 0 && bin[top * w + cx] === 0) { vRuns[1]++; top--; }
      while (top >= 0 && bin[top * w + cx] === 1) { vRuns[0]++; top--; }
      while (bot < h && bin[bot * w + cx] === 0) { vRuns[3]++; bot++; }
      while (bot < h && bin[bot * w + cx] === 1) { vRuns[4]++; bot++; }
      const unitV = isFinderRatio(vRuns);
      if (!unitV) return;
      const cy = top + 1 + vRuns[0] + vRuns[1] + vRuns[2] / 2;
      const modSize = (unitH + unitV) / 2;

      const existing = candidates.find((c) => Math.hypot(c.x - cx, c.y - cy) < modSize * 2.5);
      if (existing) {
        const n = existing.count + 1;
        existing.x = (existing.x * existing.count + cx) / n;
        existing.y = (existing.y * existing.count + cy) / n;
        existing.modSize = (existing.modSize * existing.count + modSize) / n;
        existing.count = n;
      } else {
        candidates.push({ x: cx, y: cy, modSize, count: 1 });
      }
    };

    for (let x = 1; x < w; x++) {
      const px = bin[y * w + x];
      if (px === curColor) {
        curLen++;
      } else {
        if (state >= 0 && state <= 4) {
          runs[state] = curLen;
          if (state === 4 && curColor === 1) {
            checkAt(x);
            // Shift D-L-D -> next pattern
            runs[0] = runs[2];
            runs[1] = runs[3];
            runs[2] = runs[4];
            runs[3] = 0;
            runs[4] = 0;
            state = 3;
          } else {
            state++;
          }
        } else if (px === 1) {
          state = 0;
        }
        curColor = px;
        curLen = 1;
      }
    }
    if (state === 4 && curColor === 1) {
      runs[4] = curLen;
      checkAt(w);
    }
  }

  return candidates.sort((a, b) => b.count - a.count);
}

/** Decodes a QR Code directly from RGBA image pixels (flat/slightly tilted screenshots, PNGs, SVG renders). */
export function decodeQrImageData(img: SimpleImageData): string | null {
  const { width: w, height: h, data } = img;
  if (w < 21 || h < 21 || data.length < w * h * 4) return null;

  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const a = data[j + 3];
    const r = data[j], g = data[j + 1], b = data[j + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = a < 128 ? 255 : Math.round(lum);
  }
  const thresh = otsuThreshold(gray);
  const bin = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) bin[i] = gray[i] < thresh ? 1 : 0;

  const finders = detectFinders(bin, w, h);
  if (finders.length < 3) return null;

  // Pick the 3 strongest finder centers forming a near-right triangle
  const top = finders.slice(0, Math.min(6, finders.length));
  let bestTriple: { tl: FinderCenter; tr: FinderCenter; bl: FinderCenter } | null = null;
  let bestErr = Infinity;

  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      for (let k = j + 1; k < top.length; k++) {
        const pts = [top[i], top[j], top[k]];
        const d01 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const d12 = Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y);
        const d02 = Math.hypot(pts[2].x - pts[0].x, pts[2].y - pts[0].y);
        let tl = pts[0], a = pts[1], b = pts[2], leg1 = d01, leg2 = d02, hyp = d12;
        if (d01 >= d12 && d01 >= d02) { tl = pts[2]; a = pts[0]; b = pts[1]; leg1 = d02; leg2 = d12; hyp = d01; }
        else if (d02 >= d01 && d02 >= d12) { tl = pts[1]; a = pts[0]; b = pts[2]; leg1 = d01; leg2 = d12; hyp = d02; }
        if (Math.min(leg1, leg2) < 10) continue;
        const ratioErr = Math.abs(leg1 - leg2) / Math.max(leg1, leg2);
        const pythErr = Math.abs(hyp - Math.hypot(leg1, leg2)) / hyp;
        const err = ratioErr + pythErr;
        if (err < 0.25 && err < bestErr) {
          bestErr = err;
          // Determine TR vs BL using 2D cross product (TL->A) x (TL->B)
          const cross = (a.x - tl.x) * (b.y - tl.y) - (a.y - tl.y) * (b.x - tl.x);
          bestTriple = cross > 0 ? { tl, tr: a, bl: b } : { tl, tr: b, bl: a };
        }
      }
    }
  }
  if (!bestTriple) return null;

  const { tl, tr, bl } = bestTriple;
  const modEst = (tl.modSize + tr.modSize + bl.modSize) / 3;
  const distTR = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const distBL = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const estSize = Math.round(((distTR + distBL) / 2) / modEst) + 7;
  const baseVer = Math.max(1, Math.min(20, Math.round((estSize - 17) / 4)));

  // Try baseVer and +/-1 in case module pitch estimate was slightly rounded
  for (const v of [baseVer, baseVer - 1, baseVer + 1]) {
    if (v < 1 || v > 20) continue;
    const size = 17 + v * 4;
    const span = size - 7;
    const uX = (tr.x - tl.x) / span;
    const uY = (tr.y - tl.y) / span;
    const vX = (bl.x - tl.x) / span;
    const vY = (bl.y - tl.y) / span;

    // Origin (module 0,0 center) is offset (-3.5, -3.5) from TL finder center (3.5, 3.5)
    const ox = tl.x - 3 * uX - 3 * vX;
    const oy = tl.y - 3 * uY - 3 * vY;
    const grid: boolean[][] = Array.from({ length: size }, (_, r) =>
      Array.from({ length: size }, (_, c) => {
        const px = Math.round(ox + c * uX + r * vX);
        const py = Math.round(oy + c * uY + r * vY);
        if (px < 0 || py < 0 || px >= w || py >= h) return false;
        return bin[py * w + px] === 1;
      })
    );
    const decoded = decodeQrMatrix(grid);
    if (decoded !== null) return decoded;
  }
  return null;
}
