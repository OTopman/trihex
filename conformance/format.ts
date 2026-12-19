/**
 * Shared definitions for the TriHex golden conformance vectors.
 * Used by both the generator (conformance/generate.ts) and the verifier
 * (test/conformance.test.ts). Keep this file dependency-free.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const CONFORMANCE_DIR = __dirname;
export const VECTORS_DIR = path.join(__dirname, 'vectors');
export const MANIFEST_PATH = path.join(__dirname, 'manifest.json');

/** Bump when the vector format (not the values) changes. */
export const SPEC_VERSION = 1;
export const SEED = 0x7121e5;

export const VECTOR_FILES = [
  'latlng_to_cell.jsonl',
  'cell_geometry.jsonl',
  'hierarchy.jsonl',
  'neighbors.jsonl',
  'hex_dual.jsonl',
  'grid_distance.jsonl',
  'cell_area.jsonl',
] as const;

export type VectorFile = (typeof VECTOR_FILES)[number];

/** Normative tolerances (see conformance/README.md). */
export const TOLERANCE = {
  coordinateDegrees: 1e-9,
  relativeMetric: 1e-9,
} as const;

export interface Manifest {
  specVersion: number;
  trihexVersion: string;
  seed: number;
  files: Record<string, { lines: number; sha256: string }>;
}

/** Canonical 16-char lowercase hex encoding of a 63-bit cell ID. */
export function hex(id: bigint): string {
  return id.toString(16).padStart(16, '0');
}

export function fromHex(value: string): bigint {
  return BigInt(`0x${value}`);
}

export function sha256(buffer: Buffer | string): string {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Reads a JSONL vector file into parsed records. */
export function readVectors<T>(file: VectorFile): T[] {
  const text = fs.readFileSync(path.join(VECTORS_DIR, file), 'utf8');
  return text
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as T);
}

/**
 * Deterministic 32-bit PRNG (mulberry32). Same seed → same sequence on every platform.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Record shapes ---------------------------------------------------------

export type LatLngPair = [number, number];

export interface LatLngToCellVector {
  lat: number;
  lng: number;
  res: number;
  cell: string;
  tag?: string;
}

export interface CellGeometryVector {
  cell: string;
  center: LatLngPair;
  boundary: LatLngPair[];
}

export interface HierarchyVector {
  cell: string;
  parents: Record<string, string>;
  childrenRange: { res: number; start: string; end: string } | null;
}

export interface NeighborsVector {
  cell: string;
  neighbors: string[];
}

export interface HexDualVector {
  cell: string;
  canonical: string;
  center: LatLngPair;
  boundary: LatLngPair[];
  neighbors: string[];
  isPentagon: boolean;
}

export interface GridDistanceVector {
  a: string;
  b: string;
  distance: number;
}

export interface CellAreaVector {
  cell: string;
  rads2: number;
  m2: number;
  perimeterM: number;
}
