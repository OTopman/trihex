/**
 * Entry point for the BigQuery / Snowflake JavaScript UDF bundle (sql/cloud/trihex.udf.js).
 *
 * Neither platform allows INT64 values to cross the JavaScript UDF boundary, so every
 * cell ID is passed in and out as its canonical 16-character lowercase hex string.
 * SQL wrapper functions convert hex <-> INT64 / NUMBER.
 *
 * Built by scripts/build.cjs as an IIFE exposing the global `TriHexLib`.
 */
import {
  cellArea,
  cellDisk,
  cellPerimeter,
  cellToBoundary,
  cellToChildrenRange,
  cellToGeoJSON,
  cellToLatLng,
  cellToParent,
  cellToString,
  getCellNeighbors,
  hexDualToGeoJSON,
  isDualCellId,
  isValidCell,
  latLngToCell,
  latLngToDualCell,
  stringToCell,
} from '../../src/index';
import { AreaUnit, LengthUnit } from '../../src/types';

function toInt(value: unknown, name: string): number {
  const n = typeof value === 'string' ? Number(value) : (value as number);
  if (typeof n !== 'number' || !Number.isInteger(n)) {
    throw new TypeError(`${name} must be an integer, received ${String(value)}`);
  }
  return n;
}

export function latLngToCellHex(lat: number, lng: number, res: number): string {
  return cellToString(latLngToCell(lat, lng, toInt(res, 'res')));
}

export function latLngToDualCellHex(lat: number, lng: number, res: number): string {
  return cellToString(latLngToDualCell(lat, lng, toInt(res, 'res')));
}

export function cellToLatLngObj(hex: string): { lat: number; lng: number } {
  const c = cellToLatLng(stringToCell(hex));
  return { lat: c.lat, lng: c.lng };
}

export function cellToParentHex(hex: string, targetRes: number): string {
  return cellToString(cellToParent(stringToCell(hex), toInt(targetRes, 'targetRes')));
}

export function cellToChildrenRangeHex(
  hex: string,
  targetRes: number
): { start: string; end: string } {
  const range = cellToChildrenRange(stringToCell(hex), toInt(targetRes, 'targetRes'));
  return { start: cellToString(range.start), end: cellToString(range.end) };
}

export function cellNeighborsHex(hex: string): string[] {
  return getCellNeighbors(stringToCell(hex)).map(cellToString);
}

export function cellDiskHex(hex: string, k: number): string[] {
  return cellDisk(stringToCell(hex), toInt(k, 'k')).map(cellToString);
}

export function cellAreaValue(hex: string, unit: string = 'm2'): number {
  return cellArea(stringToCell(hex), unit as AreaUnit);
}

export function cellPerimeterValue(hex: string, unit: string = 'm'): number {
  return cellPerimeter(stringToCell(hex), unit as LengthUnit);
}

export function cellToBoundaryArray(hex: string): [number, number][] {
  return cellToBoundary(stringToCell(hex)).map((c): [number, number] => [c.lat, c.lng]);
}

/** RFC 7946 Polygon geometry as a JSON string (ST_GEOGFROMGEOJSON / TO_GEOGRAPHY friendly). */
export function cellToGeoJSONString(hex: string): string {
  const id = stringToCell(hex);
  const feature = isDualCellId(id) ? hexDualToGeoJSON(id) : cellToGeoJSON(id);
  return JSON.stringify(feature.geometry);
}

export function isValidCellHex(hex: string): boolean {
  return isValidCell(hex);
}

const OPS: Record<string, (...args: never[]) => unknown> = {
  lat_lng_to_cell_hex: latLngToCellHex,
  lat_lng_to_dual_cell_hex: latLngToDualCellHex,
  cell_to_lat_lng: cellToLatLngObj,
  cell_to_parent_hex: cellToParentHex,
  cell_to_children_range_hex: cellToChildrenRangeHex,
  cell_neighbors_hex: cellNeighborsHex,
  cell_disk_hex: cellDiskHex,
  cell_area: cellAreaValue,
  cell_perimeter: cellPerimeterValue,
  cell_to_boundary: cellToBoundaryArray,
  cell_to_geojson: cellToGeoJSONString,
  is_valid_cell: isValidCellHex,
};

/** Single dispatcher used by the Snowflake UDF (one embedded bundle, many SQL wrappers). */
export function dispatch(op: string, args: unknown[]): unknown {
  const fn = OPS[op];
  if (!fn) {
    throw new Error(`Unknown TriHex UDF operation "${op}"`);
  }
  return (fn as (...a: unknown[]) => unknown)(...(args ?? []));
}

export const OPERATIONS = Object.keys(OPS);
