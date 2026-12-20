import { MAX_CELL_RING_RADIUS } from './adjacency';
import { cellDiskDistances, hexRingDistances } from './grid-traversal';
import { latLngToDualCell, MAX_HEX_RING_RADIUS } from './hex-dual';
import {
  geodesicDistance,
  geoToVector3D,
  projectToFace,
  slerp,
  vector3DToGeo,
} from './icosahedron';
import { getResolutionCellRadius } from './rasterization';
import { barycentricToMorton, packTriHexId } from './triangle-quadtree';
import { GeoCoord, TriHexId } from './types';
import { validateCoordinates, validateRadius, validateResolution } from './validation';

export interface RouteCorridorOptions {
  /** Spatial buffer around the planned route centerline in grid hops (default: `1`). */
  bufferK?: number;
  /** Expected arrival timestamps (Unix ms or relative ms offsets) aligned 1:1 with `route`. */
  etaTimestamps: number[];
  /** Allowed early/late slack around each cell's interpolated ETA window, in ms (default: `60_000`). */
  timeSlackMs?: number;
  /** Lattice mode: `'triangle'` (default) or `'hexDual'`. */
  mode?: 'triangle' | 'hexDual';
}

export interface CorridorCellWindow {
  readonly cell: TriHexId;
  /** Earliest allowed timestamp (ms). */
  readonly tMin: number;
  /** Latest allowed timestamp (ms). */
  readonly tMax: number;
  /** Minimum hop distance from the planned route centerline (`0` = on route). */
  readonly hopOffset: number;
}

export interface RouteCorridor {
  readonly resolution: number;
  readonly mode: 'triangle' | 'hexDual';
  readonly windows: ReadonlyMap<TriHexId, CorridorCellWindow>;
}

export type CorridorStatus = 'ON_ROUTE' | 'OFF_ROUTE' | 'EARLY' | 'LATE';

function encodeCoord(c: GeoCoord, resolution: number, mode: 'triangle' | 'hexDual'): TriHexId {
  if (mode === 'hexDual') {
    return latLngToDualCell(c.lat, c.lng, resolution);
  }
  const vec = geoToVector3D(c.lat, c.lng);
  const proj = projectToFace(vec);
  const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
  return packTriHexId(proj.face, resolution, morton);
}

/**
 * Constructs a 4D spatio-temporal safety / ETA corridor around a planned route.
 *
 * Each cell along the route receives an interpolated arrival timestamp window
 * expanded by `±timeSlackMs`, then buffered spatially by `bufferK` grid hops.
 */
export function routeCorridor(
  route: GeoCoord[],
  resolution: number,
  options: RouteCorridorOptions
): RouteCorridor {
  if (!Array.isArray(route) || route.length < 2) {
    throw new RangeError('routeCorridor requires at least 2 route waypoints');
  }
  validateResolution(resolution);

  const etas = options.etaTimestamps;
  if (!Array.isArray(etas) || etas.length !== route.length) {
    throw new RangeError(
      `etaTimestamps length (${etas?.length ?? 0}) must match route length (${route.length})`
    );
  }

  for (let i = 0; i < route.length; i++) {
    validateCoordinates(route[i].lat, route[i].lng);
    if (typeof etas[i] !== 'number' || !Number.isFinite(etas[i])) {
      throw new RangeError(`etaTimestamps[${i}] must be a finite number. Received ${etas[i]}`);
    }
    if (i > 0 && etas[i] < etas[i - 1]) {
      throw new RangeError('etaTimestamps must be monotonically non-decreasing');
    }
  }

  const mode = options.mode ?? 'triangle';
  const bufferK = options.bufferK ?? 1;
  const maxRadius = mode === 'hexDual' ? MAX_HEX_RING_RADIUS : MAX_CELL_RING_RADIUS;
  validateRadius(bufferK, maxRadius);

  const slackMs = options.timeSlackMs ?? 60_000;
  if (typeof slackMs !== 'number' || !Number.isFinite(slackMs) || slackMs < 0) {
    throw new RangeError(`timeSlackMs must be a finite non-negative number. Received ${slackMs}`);
  }

  const cellRadius = getResolutionCellRadius(resolution);
  const stepMeters = Math.max(2, cellRadius * 0.4);
  const windows = new Map<TriHexId, CorridorCellWindow>();

  const record = (cell: TriHexId, t: number, hopOffset: number): void => {
    const tMin = t - slackMs;
    const tMax = t + slackMs;
    const existing = windows.get(cell);
    if (!existing) {
      windows.set(cell, { cell, tMin, tMax, hopOffset });
    } else {
      windows.set(cell, {
        cell,
        tMin: Math.min(existing.tMin, tMin),
        tMax: Math.max(existing.tMax, tMax),
        hopOffset: Math.min(existing.hopOffset, hopOffset),
      });
    }
  };

  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const tA = etas[i];
    const tB = etas[i + 1];
    const dist = geodesicDistance(a, b);
    const steps = Math.max(1, Math.min(2000, Math.ceil(dist / stepMeters)));
    const vA = geoToVector3D(a.lat, a.lng);
    const vB = geoToVector3D(b.lat, b.lng);

    for (let s = 0; s <= steps; s++) {
      const frac = s / steps;
      const coord = s === 0 ? a : s === steps ? b : vector3DToGeo(slerp(vA, vB, frac));
      const t = tA + (tB - tA) * frac;
      const centerCell = encodeCoord(coord, resolution, mode);

      if (bufferK === 0) {
        record(centerCell, t, 0);
      } else {
        const shells =
          mode === 'hexDual'
            ? hexRingDistances(centerCell, bufferK)
            : cellDiskDistances(centerCell, bufferK);
        for (let hop = 0; hop < shells.length; hop++) {
          for (const nb of shells[hop]) {
            record(nb, t, hop);
          }
        }
      }
    }
  }

  return { resolution, mode, windows };
}

/**
 * Checks the live status of a vehicle/entity at `(cell, t)` against a planned corridor.
 */
export function checkCorridorStatus(
  corridor: RouteCorridor,
  cell: TriHexId,
  t: number
): CorridorStatus {
  const win = corridor.windows.get(cell);
  if (!win) {
    return 'OFF_ROUTE';
  }
  if (t < win.tMin) {
    return 'EARLY';
  }
  if (t > win.tMax) {
    return 'LATE';
  }
  return 'ON_ROUTE';
}

/**
 * Returns `true` if `(cell, t)` falls within both the spatial and temporal bounds of `corridor`.
 */
export function isInCorridor(corridor: RouteCorridor, cell: TriHexId, t: number): boolean {
  return checkCorridorStatus(corridor, cell, t) === 'ON_ROUTE';
}
