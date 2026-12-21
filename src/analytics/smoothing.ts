import { MAX_CELL_RING_RADIUS } from '../adjacency';
import { cellDiskDistances, hexRingDistances } from '../grid-traversal';
import { getCellResolution, isDualCellId, isPrimalCellId, MAX_HEX_RING_RADIUS } from '../hex-dual';
import { getResolutionAvgEdgeLength } from '../spatial-metrics';
import { TriHexId } from '../types';
import {
  validateCellId,
  validateHomogeneousType,
  validateRadius,
  validateSameResolution,
} from '../validation';

export type SmoothingKernel = 'gaussian' | 'uniform' | 'idw';

export interface SmoothCellValuesOptions {
  /** Kernel support radius in graph hops (0 <= k <= 15). */
  k: number;
  /** Kernel shape. Defaults to `'gaussian'`. */
  kernel?: SmoothingKernel;
  /** Gaussian sigma in hops (or meters when `distanceUnit: 'm'`). Defaults to `Math.max(1, k / 2)` in the chosen unit. */
  sigma?: number;
  /** IDW exponent p in `1 / (d + 1)^p`. Defaults to `1`. */
  power?: number;
  /** Unit used to evaluate Gaussian kernel distance. Defaults to `'hops'`. */
  distanceUnit?: 'hops' | 'm';
  /** If true (default), normalizes each source cell's outgoing kernel weights to sum to 1 (conserves total value, including near pentagons). */
  normalize?: boolean;
  /** Override representation mode ('triangle' | 'hexDual'); inferred from input IDs by default. */
  mode?: 'triangle' | 'hexDual';
}

/**
 * Applies discrete kernel smoothing / kernel density estimation (KDE) over the
 * TriHex primal or dual adjacency graph using concentric distance shells.
 *
 * Uses a scatter formulation: each source cell distributes its value across its
 * full `k`-disk weighted by the chosen kernel. With `normalize: true` (default),
 * the global total is strictly conserved even around degree-5 pentagonal singularities.
 */
export function smoothCellValues(
  values: Map<TriHexId, number>,
  options: SmoothCellValuesOptions
): Map<TriHexId, number> {
  if (!(values instanceof Map)) {
    throw new TypeError('smoothCellValues expects a Map<TriHexId, number>');
  }
  if (values.size === 0) {
    return new Map();
  }

  const cells: TriHexId[] = [];
  for (const [id, val] of values) {
    validateCellId(id);
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new RangeError(`Cell value must be a finite number. Received ${val}`);
    }
    cells.push(id);
  }

  validateHomogeneousType(cells);
  validateSameResolution(cells);

  const mode = options.mode ?? (isDualCellId(cells[0]) ? 'hexDual' : 'triangle');
  if (mode === 'hexDual' && !isDualCellId(cells[0])) {
    throw new TypeError(
      `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
    );
  }
  if (mode === 'triangle' && !isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }

  const maxRadius = mode === 'hexDual' ? MAX_HEX_RING_RADIUS : MAX_CELL_RING_RADIUS;
  validateRadius(options.k, maxRadius);

  const kernel: SmoothingKernel = options.kernel ?? 'gaussian';
  if (kernel !== 'gaussian' && kernel !== 'uniform' && kernel !== 'idw') {
    throw new TypeError(`Unsupported smoothing kernel "${String(kernel)}"`);
  }

  const distanceUnit = options.distanceUnit ?? 'hops';
  if (distanceUnit !== 'hops' && distanceUnit !== 'm') {
    throw new TypeError(`Unsupported distanceUnit "${String(distanceUnit)}"`);
  }

  const resolution = getCellResolution(cells[0]);
  const scale = distanceUnit === 'm' ? getResolutionAvgEdgeLength(resolution, 'm') : 1;
  const sigma = options.sigma ?? Math.max(1, options.k / 2) * scale;
  const power = options.power ?? 1;
  const normalize = options.normalize ?? true;

  if (typeof sigma !== 'number' || !Number.isFinite(sigma) || sigma <= 0) {
    throw new RangeError(`sigma must be a finite positive number. Received ${sigma}`);
  }
  if (typeof power !== 'number' || !Number.isFinite(power) || power <= 0) {
    throw new RangeError(`power must be a finite positive number. Received ${power}`);
  }

  const shellWeights: number[] = new Array(options.k + 1);
  for (let d = 0; d <= options.k; d++) {
    if (kernel === 'uniform') {
      shellWeights[d] = 1;
    } else if (kernel === 'gaussian') {
      const dist = d * scale;
      shellWeights[d] = Math.exp(-(dist * dist) / (2 * sigma * sigma));
    } else {
      shellWeights[d] = 1 / Math.pow(d + 1, power);
    }
  }

  const result = new Map<TriHexId, number>();

  for (const [cell, value] of values) {
    const shells =
      mode === 'hexDual' ? hexRingDistances(cell, options.k) : cellDiskDistances(cell, options.k);

    let totalWeight = 1;
    if (normalize) {
      totalWeight = 0;
      for (let d = 0; d < shells.length; d++) {
        totalWeight += shells[d].length * shellWeights[d];
      }
    }

    for (let d = 0; d < shells.length; d++) {
      const w = shellWeights[d] / totalWeight;
      const contrib = value * w;
      for (const target of shells[d]) {
        result.set(target, (result.get(target) ?? 0) + contrib);
      }
    }
  }

  return result;
}
