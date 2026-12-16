import { adviseBottleneckFixes } from './advancedAnalytics';
import { computeWeightedCrashSummary } from './crashRegistry';
import { applyPeakCalibrationToNetwork } from './peakCalibration';
import { SpatialEdgeIndex } from './spatialIndex';
import type { ShirazNetwork } from './types';

export interface OfflineBenchmarkResult {
  edgeCount: number;
  spatialBuildMs: number;
  viewportQueryMs: number;
  bprCalibrationMs: number;
  advisorMs: number;
  crashSummaryMs: number;
  totalMs: number;
}

export function runOfflineBenchmark(net: ShirazNetwork): OfflineBenchmarkResult {
  const t0 = performance.now();

  const idx = new SpatialEdgeIndex(250);
  const s0 = performance.now();
  idx.rebuild(net);
  const s1 = performance.now();

  for (let i = 0; i < 100; i++) {
    idx.queryViewport({ minX: -800, minY: -800, maxX: 800, maxY: 800 });
  }
  const s2 = performance.now();

  applyPeakCalibrationToNetwork(net, 'evening_peak', false);
  const s3 = performance.now();

  adviseBottleneckFixes(net, 5);
  const s4 = performance.now();

  computeWeightedCrashSummary(net.blackspots ?? []);
  const s5 = performance.now();

  return {
    edgeCount: Object.keys(net.edges).length,
    spatialBuildMs: Number((s1 - s0).toFixed(2)),
    viewportQueryMs: Number(((s2 - s1) / 100).toFixed(3)),
    bprCalibrationMs: Number((s3 - s2).toFixed(2)),
    advisorMs: Number((s4 - s3).toFixed(2)),
    crashSummaryMs: Number((s5 - s4).toFixed(2)),
    totalMs: Number((s5 - t0).toFixed(2)),
  };
}
