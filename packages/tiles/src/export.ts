import fs from 'node:fs';
import {
  BBox,
  bboxToCells,
  cellArea,
  cellToGeoJSON,
  cellToString,
  getCellFace,
  getCellResolution,
  hexDualToGeoJSON,
  isPentagon,
  primalToDualCells,
  TriHexId,
} from 'trihex';
import { resolutionForZoom } from './zoom';

export interface ExportTilesOptions {
  outPath: string;
  minZoom?: number;
  maxZoom?: number;
  bbox?: BBox;
  mode?: 'triangle' | 'hexDual';
  maxCellsPerLevel?: number;
}

/**
 * Generates the exact tippecanoe command to compile a GeoJSONL export into a
 * serverless `.pmtiles` archive.
 */
export function tippecanoeCommand(inputPath: string, outputPath: string, layerName = 'trihex'): string {
  return [
    'tippecanoe',
    `-o ${outputPath}`,
    `-l ${layerName}`,
    '--read-parallel',
    '--drop-densest-as-needed',
    '--force',
    inputPath,
  ].join(' ');
}

/**
 * Exports TriHex cells across zoom levels as newline-delimited GeoJSON (GeoJSONSeq / `.geojsonl`)
 * ready to be packed into PMTiles via `tippecanoe`.
 */
export function exportTilesGeoJSONL(options: ExportTilesOptions): { featureCount: number; tippecanoe: string } {
  const minZoom = options.minZoom ?? 0;
  const maxZoom = options.maxZoom ?? 4;
  const mode = options.mode ?? 'hexDual';
  const bbox: BBox = options.bbox ?? [-180, -85, 180, 85];
  const maxCells = options.maxCellsPerLevel ?? 200_000;

  const stream = fs.createWriteStream(options.outPath, 'utf8');
  let featureCount = 0;

  for (let z = minZoom; z <= maxZoom; z++) {
    const res = resolutionForZoom(z);
    const primal = bboxToCells(bbox, res, { maxCells });
    let cells: TriHexId[];
    if (mode === 'hexDual') {
      const seen = new Set<TriHexId>();
      cells = [];
      for (const p of primal) {
        for (const d of primalToDualCells(p)) {
          if (!seen.has(d)) {
            seen.add(d);
            cells.push(d);
          }
        }
      }
    } else {
      cells = primal;
    }

    for (const id of cells) {
      const f = mode === 'hexDual' ? hexDualToGeoJSON(id) : cellToGeoJSON(id);
      const record = {
        type: 'Feature',
        tippecanoe: { minzoom: z, maxzoom: z },
        geometry: f.geometry,
        properties: {
          id: cellToString(id),
          res: getCellResolution(id),
          face: getCellFace(id),
          isPentagon: mode === 'hexDual' ? isPentagon(id) : false,
          areaKm2: Number(cellArea(id, 'km2').toFixed(6)),
        },
      };
      stream.write(`${JSON.stringify(record)}\n`);
      featureCount++;
    }
  }

  stream.end();
  const pmOut = options.outPath.replace(/\.geojsonl?$/i, '') + '.pmtiles';
  return { featureCount, tippecanoe: tippecanoeCommand(options.outPath, pmOut) };
}
