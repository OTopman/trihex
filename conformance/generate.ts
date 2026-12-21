/**
 * TriHex golden conformance vector generator.
 *
 * Usage: npm run conformance:generate
 *
 * Produces deterministic JSONL vectors from the JavaScript reference implementation.
 * Regenerating with unchanged code yields byte-identical files. If regenerated output
 * differs, the library's observable behavior changed: record it in CHANGELOG.md under
 * "Conformance changes" and bump the version accordingly.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  cellArea,
  cellPerimeter,
  cellToBoundary,
  cellToChildrenRange,
  cellToLatLng,
  cellToParent,
  getCellNeighbors,
  getHexDual,
  getHexNeighbors,
  getPentagonCells,
  gridDistance,
  ICOSAHEDRON_FACES,
  ICOSAHEDRON_VERTICES,
  latLngToCell,
  latLngToDualCell,
  normalize,
  slerp,
  unpackTriHexId,
  vector3DToGeo,
  crossProduct,
  GeoCoord,
  TriHexId,
  Vector3D,
} from '../src/index';
import {
  CellAreaVector,
  CellGeometryVector,
  GridDistanceVector,
  HexDualVector,
  HierarchyVector,
  LatLngPair,
  LatLngToCellVector,
  Manifest,
  MANIFEST_PATH,
  mulberry32,
  NeighborsVector,
  SEED,
  sha256,
  SPEC_VERSION,
  VECTORS_DIR,
  VectorFile,
  hex,
} from './format';

const MAX_RES = 15;
const RANDOM_POINT_COUNT = 12_000;
const GEOMETRY_SAMPLE_EVERY = 6;
const DUAL_RANDOM_COUNT = 1_800;
const DUAL_PENTAGON_RESOLUTIONS = [0, 3, 7, 12];
const GRID_DISTANCE_PAIRS = 500;
const AREA_SAMPLE_COUNT = 1_000;

const rand = mulberry32(SEED);

/** Round-trips a number through JSON so generated expectations match serialized inputs. */
function canon(x: number): number {
  return Number(JSON.stringify(x));
}

function pair(c: GeoCoord): LatLngPair {
  return [c.lat, c.lng];
}

function randInt(maxInclusive: number): number {
  return Math.floor(rand() * (maxInclusive + 1));
}

/** Uniform random point on the sphere (no pole oversampling). */
function randomPoint(): GeoCoord {
  const z = rand() * 2 - 1;
  const lambda = (rand() * 2 - 1) * Math.PI;
  return { lat: canon((Math.asin(z) * 180) / Math.PI), lng: canon((lambda * 180) / Math.PI) };
}

function toGeo(v: Vector3D): GeoCoord {
  const g = vector3DToGeo(v);
  return { lat: canon(g.lat), lng: canon(g.lng) };
}

/** Offsets a unit vector by `epsRad` radians along a unit direction. */
function offset(v: Vector3D, dir: Vector3D, epsRad: number): Vector3D {
  return normalize([v[0] + epsRad * dir[0], v[1] + epsRad * dir[1], v[2] + epsRad * dir[2]]);
}

function uniqueEdges(): [number, number][] {
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  for (const [a, b, c] of ICOSAHEDRON_FACES) {
    for (const [i, j] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push(i < j ? [i, j] : [j, i]);
      }
    }
  }
  return edges;
}

/** Special-case inputs evaluated at every resolution. */
function specialPoints(): { point: GeoCoord; tag: string }[] {
  const points: { point: GeoCoord; tag: string }[] = [];

  // 12 icosahedron vertices (+ perturbations towards a neighbouring vertex)
  ICOSAHEDRON_VERTICES.forEach((v, i) => {
    points.push({ point: toGeo(v), tag: `vertex:${i}` });
    const towards = ICOSAHEDRON_VERTICES[(i + 1) % 12];
    const dir = normalize([towards[0] - v[0], towards[1] - v[1], towards[2] - v[2]]);
    for (const eps of [1e-12, -1e-12, 1e-7, -1e-7]) {
      points.push({ point: toGeo(offset(v, dir, eps)), tag: `vertex:${i}:eps:${eps}` });
    }
  });

  // 30 icosahedron edges: points along the seam and tiny perpendicular offsets
  uniqueEdges().forEach(([i, j], e) => {
    const A = ICOSAHEDRON_VERTICES[i];
    const B = ICOSAHEDRON_VERTICES[j];
    const n = normalize(crossProduct(A, B));
    for (const t of [0.137, 0.5, 0.731, 0.9]) {
      const p = slerp(A, B, t);
      points.push({ point: toGeo(p), tag: `edge:${e}:t:${t}` });
      for (const eps of [1e-10, -1e-10]) {
        points.push({ point: toGeo(offset(p, n, eps)), tag: `edge:${e}:t:${t}:perp:${eps}` });
      }
    }
  });

  // 20 face centroids
  ICOSAHEDRON_FACES.forEach(([a, b, c], f) => {
    const [A, B, C] = [ICOSAHEDRON_VERTICES[a], ICOSAHEDRON_VERTICES[b], ICOSAHEDRON_VERTICES[c]];
    const centroid = normalize([A[0] + B[0] + C[0], A[1] + B[1] + C[1], A[2] + B[2] + C[2]]);
    points.push({ point: toGeo(centroid), tag: `face-centroid:${f}` });
  });

  // Poles, antimeridian and origin
  for (const lng of [-180, -135, -90, -45, 0, 45, 90, 135]) {
    points.push({ point: { lat: 90, lng }, tag: `north-pole:${lng}` });
    points.push({ point: { lat: -90, lng }, tag: `south-pole:${lng}` });
  }
  for (const lat of [-60, -1e-9, 0, 37.5]) {
    for (const lng of [180, -180, 179.9999999, -179.9999999]) {
      points.push({ point: { lat, lng }, tag: `antimeridian:${lat}:${lng}` });
    }
  }
  points.push({ point: { lat: 0, lng: 0 }, tag: 'origin' });

  return points;
}

function generateLatLngToCell(): LatLngToCellVector[] {
  const out: LatLngToCellVector[] = [];
  for (const { point, tag } of specialPoints()) {
    for (let res = 0; res <= MAX_RES; res++) {
      out.push({
        lat: point.lat,
        lng: point.lng,
        res,
        cell: hex(latLngToCell(point.lat, point.lng, res)),
        tag,
      });
    }
  }
  for (let i = 0; i < RANDOM_POINT_COUNT; i++) {
    const p = randomPoint();
    const res = randInt(MAX_RES);
    out.push({ lat: p.lat, lng: p.lng, res, cell: hex(latLngToCell(p.lat, p.lng, res)) });
  }
  return out;
}

function primalSample(latlng: LatLngToCellVector[]): TriHexId[] {
  const seen = new Set<string>();
  const cells: TriHexId[] = [];
  latlng.forEach((v, i) => {
    if (i % GEOMETRY_SAMPLE_EVERY === 0 && !seen.has(v.cell)) {
      seen.add(v.cell);
      cells.push(BigInt(`0x${v.cell}`));
    }
  });
  return cells;
}

function generateCellGeometry(cells: TriHexId[]): CellGeometryVector[] {
  return cells.map((id) => ({
    cell: hex(id),
    center: pair(cellToLatLng(id)),
    boundary: cellToBoundary(id).map(pair),
  }));
}

function generateHierarchy(cells: TriHexId[]): HierarchyVector[] {
  return cells.slice(0, 1_500).map((id) => {
    const { resolution } = unpackTriHexId(id);
    const parents: Record<string, string> = {};
    for (let r = 0; r < resolution; r++) {
      parents[String(r)] = hex(cellToParent(id, r));
    }
    const childRes = Math.min(resolution + 2, MAX_RES);
    let childrenRange: HierarchyVector['childrenRange'] = null;
    if (childRes > resolution) {
      const range = cellToChildrenRange(id, childRes);
      childrenRange = { res: childRes, start: hex(range.start), end: hex(range.end) };
    }
    return { cell: hex(id), parents, childrenRange };
  });
}

function generateNeighbors(cells: TriHexId[]): NeighborsVector[] {
  return cells.slice(0, 1_500).map((id) => ({
    cell: hex(id),
    neighbors: getCellNeighbors(id).map(hex),
  }));
}

function generateHexDual(): HexDualVector[] {
  const inputs: TriHexId[] = [];
  for (const res of DUAL_PENTAGON_RESOLUTIONS) {
    inputs.push(...getPentagonCells(res));
  }
  for (let i = 0; i < DUAL_RANDOM_COUNT; i++) {
    const p = randomPoint();
    inputs.push(latLngToDualCell(p.lat, p.lng, randInt(12)));
  }
  return inputs.map((id) => {
    const dual = getHexDual(id);
    return {
      cell: hex(id),
      canonical: hex(dual.id),
      center: pair(dual.center),
      boundary: dual.boundary.map(pair),
      neighbors: dual.neighbors.map(hex),
      isPentagon: dual.isPentagon,
    };
  });
}

function randomWalk(start: TriHexId, steps: number, dual: boolean): TriHexId {
  let current = start;
  for (let s = 0; s < steps; s++) {
    const neighbors = dual ? getHexNeighbors(current) : getCellNeighbors(current);
    current = neighbors[randInt(neighbors.length - 1)];
  }
  return current;
}

function generateGridDistance(): GridDistanceVector[] {
  const edges = uniqueEdges();
  const out: GridDistanceVector[] = [];
  for (let i = 0; i < GRID_DISTANCE_PAIRS; i++) {
    const dual = i % 2 === 1;
    const res = 2 + randInt(8);
    // Every 4th origin sits on an icosahedron edge to force seam crossings
    let origin: GeoCoord;
    if (i % 4 === 0) {
      const [a, b] = edges[randInt(edges.length - 1)];
      origin = toGeo(slerp(ICOSAHEDRON_VERTICES[a], ICOSAHEDRON_VERTICES[b], 0.05 + rand() * 0.9));
    } else {
      origin = randomPoint();
    }
    const start = dual
      ? latLngToDualCell(origin.lat, origin.lng, res)
      : latLngToCell(origin.lat, origin.lng, res);
    const end = randomWalk(start, randInt(12), dual);
    out.push({ a: hex(start), b: hex(end), distance: gridDistance(start, end) });
  }
  return out;
}

function generateCellArea(primal: TriHexId[], dual: HexDualVector[]): CellAreaVector[] {
  const ids: TriHexId[] = [
    ...primal.slice(0, AREA_SAMPLE_COUNT / 2),
    ...dual.slice(0, AREA_SAMPLE_COUNT / 2).map((d) => BigInt(`0x${d.canonical}`)),
  ];
  return ids.map((id) => ({
    cell: hex(id),
    rads2: cellArea(id, 'rads2'),
    m2: cellArea(id, 'm2'),
    perimeterM: cellPerimeter(id, 'm'),
  }));
}

function writeJsonl(file: VectorFile, records: unknown[], manifest: Manifest): void {
  const content = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(VECTORS_DIR, file), content);
  manifest.files[file] = { lines: records.length, sha256: sha256(content) };
  console.log(
    `  ✓ ${file.padEnd(22)} ${String(records.length).padStart(6)} lines  ${(content.length / 1024).toFixed(0)} KB`
  );
}

function main(): void {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  fs.mkdirSync(VECTORS_DIR, { recursive: true });

  const manifest: Manifest = {
    specVersion: SPEC_VERSION,
    trihexVersion: pkg.version,
    seed: SEED,
    files: {},
  };
  console.log(`Generating TriHex conformance vectors (seed 0x${SEED.toString(16)})`);

  const latlng = generateLatLngToCell();
  writeJsonl('latlng_to_cell.jsonl', latlng, manifest);

  const primal = primalSample(latlng);
  writeJsonl('cell_geometry.jsonl', generateCellGeometry(primal), manifest);
  writeJsonl('hierarchy.jsonl', generateHierarchy(primal), manifest);
  writeJsonl('neighbors.jsonl', generateNeighbors(primal), manifest);

  const dual = generateHexDual();
  writeJsonl('hex_dual.jsonl', dual, manifest);
  writeJsonl('grid_distance.jsonl', generateGridDistance(), manifest);
  writeJsonl('cell_area.jsonl', generateCellArea(primal, dual), manifest);

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log('  ✓ manifest.json');
}

main();
