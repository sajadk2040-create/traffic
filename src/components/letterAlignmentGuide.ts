/** Visual-only alignment; coordinates are CSS viewport pixels. */
export function nearestDemoAlignment(edge: number, targets: number[], tolerance = 4): number | null {
  if (!Number.isFinite(edge) || !Number.isFinite(tolerance) || tolerance < 0) return null;
  let best: number | null = null, distance = Infinity;
  for (const target of targets) {
    const delta = Math.abs(target - edge);
    if (Number.isFinite(target) && delta <= tolerance && delta < distance) { best = target; distance = delta; }
  }
  return best;
}

/** Targets are scoped to the same nominal sheet, not to overflowing pages. */
export function demoImageAlignmentTargets(image: HTMLImageElement): { targets: number[]; sheet: DOMRect } | null {
  const page = image.closest('.letter-ruler-page');
  const overlay = page?.querySelector<HTMLElement>('.letter-ruler-overlay');
  if (!page || !overlay || !image.isConnected) return null;
  const sheet = overlay.getBoundingClientRect(), rect = image.getBoundingClientRect();
  const leftFraction = Number(overlay.dataset.leftMargin), rightFraction = Number(overlay.dataset.rightMargin);
  if (!sheet.width || !sheet.height || !Number.isFinite(leftFraction) || !Number.isFinite(rightFraction) || leftFraction < 0 || rightFraction < 0 || leftFraction + rightFraction >= 1 || rect.bottom < sheet.top || rect.top > sheet.bottom) return null;
  const left = sheet.left + sheet.width * leftFraction, right = sheet.right - sheet.width * rightFraction;
  const targets = [left, (left + right) / 2, right];
  page.querySelectorAll<HTMLImageElement>('.letter-rich-content .demo-image-frame img').forEach(other => {
    if (other === image) return;
    const peer = other.getBoundingClientRect();
    if (peer.bottom >= sheet.top && peer.top <= sheet.bottom && peer.width) targets.push(peer.left, (peer.left + peer.right) / 2, peer.right);
  });
  return { sheet, targets: targets.filter(target => target >= sheet.left && target <= sheet.right) };
}

/** Keep the proposed width unchanged if a target is out of range or too far away. */
export function snapDemoImageWidth(width: number, fixedRight: number, targets: number[], min: number, max: number, tolerance = 6): number {
  if (![width, fixedRight, min, max].every(Number.isFinite) || min > max) return width;
  const eligible = targets.filter(target => fixedRight - target >= min && fixedRight - target <= max);
  const target = nearestDemoAlignment(fixedRight - width, eligible, tolerance);
  return target === null ? width : Math.round(fixedRight - target);
}

/** Snap a flow image's moving edge for a fixed left, centre or right anchor. */
export function snapDemoAlignedImageWidth(width: number, anchor: number, align: 'left' | 'center' | 'right', targets: number[], min: number, max: number, tolerance = 6): number {
  if (![width, anchor, min, max, tolerance].every(Number.isFinite) || min > max || tolerance < 0) return width;
  const factor = align === 'left' ? 1 : align === 'center' ? -0.5 : -1;
  let result = width, best = Infinity;
  for (const target of targets) {
    const candidate = (target - anchor) / factor, distance = Math.abs(target - (anchor + factor * width));
    if (Number.isFinite(target) && candidate >= min && candidate <= max && distance <= tolerance && distance < best) { result = Math.round(candidate); best = distance; }
  }
  return result;
}

export type DemoAlignmentMatch = { target: number; delta: number };
/** Find the smallest correction, ignoring alignments that would leave the permitted bounds. */
export function nearestDemoAlignmentDelta(edges: number[], targets: number[], tolerance = 4, minDelta = -Infinity, maxDelta = Infinity): DemoAlignmentMatch | null {
  if (!Number.isFinite(tolerance) || tolerance < 0 || Number.isNaN(minDelta) || Number.isNaN(maxDelta) || minDelta > maxDelta) return null;
  let best: DemoAlignmentMatch | null = null;
  for (const edge of edges) for (const target of targets) {
    if (!Number.isFinite(edge) || !Number.isFinite(target)) continue;
    const delta = target - edge;
    if (Math.abs(delta) <= tolerance && delta >= minDelta && delta <= maxDelta && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { target, delta };
  }
  return best;
}

/** Page margins, content-area centre, and visible image/table edges and centres. */
export function demoFloatingAlignmentTargets(image: HTMLImageElement): { sheet: DOMRect; x: number[]; y: number[] } | null {
  const page = image.closest('.letter-ruler-page'), overlay = page?.querySelector<HTMLElement>('.letter-ruler-overlay');
  if (!page || !overlay || !image.isConnected) return null;
  const sheet = overlay.getBoundingClientRect();
  const margins = [overlay.dataset.leftMargin, overlay.dataset.rightMargin, overlay.dataset.topMargin, overlay.dataset.bottomMargin].map(value => value === undefined ? NaN : Number(value));
  const [left, right, top, bottom] = margins;
  if (!sheet.width || !sheet.height || margins.some(n => !Number.isFinite(n) || n < 0) || left + right >= 1 || top + bottom >= 1) return null;
  const x1 = sheet.left + left * sheet.width, x2 = sheet.right - right * sheet.width;
  const y1 = sheet.top + top * sheet.height, y2 = sheet.bottom - bottom * sheet.height;
  const x = [x1, (x1 + x2) / 2, x2], y = [y1, (y1 + y2) / 2, y2];
  const peers = Array.from(page.querySelectorAll<HTMLElement>('.letter-rich-content .demo-image-frame img, .letter-rich-content table')).slice(0, 100);
  for (const peer of peers) {
    if (peer === image || peer.contains(image)) continue;
    const rect = peer.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.right < sheet.left || rect.left > sheet.right || rect.bottom < sheet.top || rect.top > sheet.bottom) continue;
    x.push(rect.left, (rect.left + rect.right) / 2, rect.right);
    y.push(rect.top, (rect.top + rect.bottom) / 2, rect.bottom);
  }
  return { sheet, x: x.filter(n => n >= sheet.left && n <= sheet.right), y: y.filter(n => n >= sheet.top && n <= sheet.bottom) };
}

/** Snap the moving right or bottom edge while preserving image aspect ratio. */
export function snapDemoFloatingImageWidth(width: number, left: number, top: number, scale: number, ratio: number, targetsX: number[], targetsY: number[], min: number, max: number, tolerance = 6): number {
  if (![width, left, top, scale, ratio, min, max, tolerance].every(Number.isFinite) || scale <= 0 || ratio <= 0 || min > max || tolerance < 0) return width;
  let result = width, best = Infinity;
  const consider = (target: number, origin: number, factor: number) => {
    const desired = (target - origin) / factor;
    const error = Math.abs(desired - width) * factor;
    if (Number.isFinite(target) && desired >= min && desired <= max && error <= tolerance && error < best) { result = Math.min(max, Math.max(min, Math.round(desired))); best = error; }
  };
  targetsX.forEach(target => consider(target, left, scale));
  targetsY.forEach(target => consider(target, top, scale * ratio));
  return result;
}
