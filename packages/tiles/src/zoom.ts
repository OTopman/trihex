import { getResolutionAvgEdgeLength } from 'trihex';

const EARTH_CIRCUMFERENCE_METERS = 40_075_016.686;
const TILE_SIZE_PX = 512;
const TARGET_CELL_PX = 24;

/**
 * Selects the TriHex resolution whose average cell edge length projects closest to
 * `targetPx` (default 24 px, keeping cells comfortably in the 8–40 px range) at a
 * given Web Mercator zoom level `z`.
 */
export function resolutionForZoom(
  zoom: number,
  options?: { offset?: number; targetPx?: number; maxResolution?: number }
): number {
  const z = Math.max(0, Math.min(22, zoom));
  const targetPx = options?.targetPx ?? TARGET_CELL_PX;
  const maxRes = options?.maxResolution ?? 15;
  const metersPerPx = EARTH_CIRCUMFERENCE_METERS / (TILE_SIZE_PX * Math.pow(2, z));
  const targetEdgeMeters = metersPerPx * targetPx;

  let bestRes = 0;
  let bestDiff = Infinity;
  for (let r = 0; r <= maxRes; r++) {
    const edge = getResolutionAvgEdgeLength(r, 'm');
    const diff = Math.abs(Math.log2(edge / targetEdgeMeters));
    if (diff < bestDiff) {
      bestDiff = diff;
      bestRes = r;
    }
  }

  const shifted = bestRes + (options?.offset ?? 0);
  return Math.max(0, Math.min(maxRes, shifted));
}
