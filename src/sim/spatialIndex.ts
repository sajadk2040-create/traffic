import { getEdgeCurve } from './geometry';
import type { ShirazNetwork } from './types';

export interface SpatialBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Lightweight Uniform-Grid Spatial Hash for fast viewport culling & nearest-edge queries
 * when scaling to full city networks (thousands of streets, alleys, and buildings).
 */
export class SpatialEdgeIndex {
  private readonly cellSize: number;
  private readonly cells = new Map<string, string[]>();
  private readonly boundsByEdge = new Map<string, SpatialBounds>();

  constructor(cellSize = 250) {
    this.cellSize = Math.max(50, cellSize);
  }

  private key(cx: number, cy: number): string {
    return `${cx},${cy}`;
  }

  rebuild(net: ShirazNetwork): number {
    this.cells.clear();
    this.boundsByEdge.clear();
    let count = 0;
    for (const edge of Object.values(net.edges)) {
      const curve = getEdgeCurve(edge, net.nodes);
      if (!curve) continue;
      const minX = Math.min(curve.p0.x, curve.p1.x, curve.p2.x) - 20;
      const maxX = Math.max(curve.p0.x, curve.p1.x, curve.p2.x) + 20;
      const minY = Math.min(curve.p0.y, curve.p1.y, curve.p2.y) - 20;
      const maxY = Math.max(curve.p0.y, curve.p1.y, curve.p2.y) + 20;
      this.boundsByEdge.set(edge.id, { minX, minY, maxX, maxY });
      const x0 = Math.floor(minX / this.cellSize);
      const x1 = Math.floor(maxX / this.cellSize);
      const y0 = Math.floor(minY / this.cellSize);
      const y1 = Math.floor(maxY / this.cellSize);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const k = this.key(cx, cy);
          const list = this.cells.get(k);
          if (list) list.push(edge.id);
          else this.cells.set(k, [edge.id]);
        }
      }
      count++;
    }
    return count;
  }

  queryViewport(b: SpatialBounds): string[] {
    const x0 = Math.floor(b.minX / this.cellSize);
    const x1 = Math.floor(b.maxX / this.cellSize);
    const y0 = Math.floor(b.minY / this.cellSize);
    const y1 = Math.floor(b.maxY / this.cellSize);
    const seen = new Set<string>();
    const out: string[] = [];
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(this.key(cx, cy));
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const eb = this.boundsByEdge.get(id);
          if (eb && eb.maxX >= b.minX && eb.minX <= b.maxX && eb.maxY >= b.minY && eb.minY <= b.maxY) {
            out.push(id);
          }
        }
      }
    }
    return out;
  }

  get cellCount(): number {
    return this.cells.size;
  }
}
