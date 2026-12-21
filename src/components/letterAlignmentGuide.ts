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
