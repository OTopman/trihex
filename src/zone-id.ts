import { getCanonicalVertex, isDualCellId, packDualCellId, unpackDualCellId } from './hex-dual';
import { packTriHexId, unpackTriHexId } from './triangle-quadtree';
import { TriHexId } from './types';
import { validateCellId } from './validation';

/**
 * Proposed (non-registered) OGC DGGRS URN prefix for TriHex zone identifiers.
 */
export const TRIHEX_ZONE_URI_PREFIX = 'urn:ogc:dggrs:trihex:';

const PRIMAL_ZONE_RE = /^T-(\d{1,2})-(\d{1,2})-([0-9a-f]+)$/i;
const DUAL_ZONE_RE = /^H-(\d{1,2})-(\d{1,2})-(\d+)-(\d+)$/;

/**
 * Formats a `TriHexId` as a human-readable OGC-style textual zone identifier:
 * - Primal triangle: `T-{face}-{res}-{mortonHex}` (e.g. `T-19-9-5ea2`)
 * - Dual Voronoi cell: `H-{face}-{res}-{I}-{J}` (canonical vertex coordinates)
 */
export function cellToZoneId(id: TriHexId): string {
  validateCellId(id);
  if (isDualCellId(id)) {
    const { face, resolution, I, J } = unpackDualCellId(id);
    const can = getCanonicalVertex(face, resolution, I, J);
    return `H-${can.face}-${resolution}-${can.I}-${can.J}`;
  }
  const { face, resolution, morton } = unpackTriHexId(id);
  return `T-${face}-${resolution}-${morton.toString(16)}`;
}

/**
 * Parses a textual TriHex zone identifier (`T-...` or `H-...`) back into a validated `TriHexId`.
 */
export function zoneIdToCell(zoneId: string): TriHexId {
  if (typeof zoneId !== 'string' || !zoneId.trim()) {
    throw new TypeError(`Expected non-empty zoneId string, received ${typeof zoneId}`);
  }
  const clean = zoneId.trim();

  const pMatch = PRIMAL_ZONE_RE.exec(clean);
  if (pMatch) {
    const face = Number(pMatch[1]);
    const res = Number(pMatch[2]);
    const morton = BigInt(`0x${pMatch[3]}`);
    return packTriHexId(face, res, morton);
  }

  const dMatch = DUAL_ZONE_RE.exec(clean);
  if (dMatch) {
    const face = Number(dMatch[1]);
    const res = Number(dMatch[2]);
    const I = Number(dMatch[3]);
    const J = Number(dMatch[4]);
    const can = getCanonicalVertex(face, res, I, J);
    const id = packDualCellId(can.face, res, can.I, can.J);
    validateCellId(id);
    return id;
  }

  throw new Error(`Invalid TriHex zoneId format: "${zoneId}"`);
}

/**
 * Formats a `TriHexId` as a proposed OGC DGGRS URI (`urn:ogc:dggrs:trihex:{zoneId}`).
 */
export function cellToZoneURI(id: TriHexId): string {
  return `${TRIHEX_ZONE_URI_PREFIX}${cellToZoneId(id)}`;
}

/**
 * Parses a `urn:ogc:dggrs:trihex:{zoneId}` URI back into a validated `TriHexId`.
 */
export function zoneURIToCell(uri: string): TriHexId {
  if (typeof uri !== 'string' || !uri.startsWith(TRIHEX_ZONE_URI_PREFIX)) {
    throw new Error(
      `Invalid TriHex zone URI "${String(uri)}" (expected prefix "${TRIHEX_ZONE_URI_PREFIX}")`
    );
  }
  return zoneIdToCell(uri.slice(TRIHEX_ZONE_URI_PREFIX.length));
}
