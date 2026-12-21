#!/usr/bin/env node
import { BBox } from 'trihex';
import { exportTilesGeoJSONL } from './export';
import { createTileServer } from './server';

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function main(): void {
  const [, , cmd, ...rest] = process.argv;

  if (cmd === 'serve') {
    const port = Number(getArg(rest, '--port') ?? 8080);
    const mode = (getArg(rest, '--mode') ?? 'hexDual') as 'triangle' | 'hexDual';
    const maxZoom = Number(getArg(rest, '--max-zoom') ?? 12);
    const server = createTileServer({ port, mode, maxZoom });
    server.listen(port, () => {
      console.log(`TriHex MVT server listening on http://localhost:${port}`);
      console.log(`  TileJSON: http://localhost:${port}/tilejson.json`);
      console.log(`  Tiles:    http://localhost:${port}/{z}/{x}/{y}.mvt`);
    });
    return;
  }

  if (cmd === 'export') {
    const outPath = getArg(rest, '--out') ?? 'trihex-grid.geojsonl';
    const minZoom = Number(getArg(rest, '--min-zoom') ?? 0);
    const maxZoom = Number(getArg(rest, '--max-zoom') ?? 4);
    const mode = (getArg(rest, '--mode') ?? 'hexDual') as 'triangle' | 'hexDual';
    const bboxStr = getArg(rest, '--bbox');
    let bbox: BBox | undefined;
    if (bboxStr) {
      const parts = bboxStr.split(',').map(Number);
      if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error('--bbox must be minLng,minLat,maxLng,maxLat');
      }
      bbox = parts as BBox;
    }
    const { featureCount, tippecanoe } = exportTilesGeoJSONL({ outPath, minZoom, maxZoom, bbox, mode });
    console.log(`Exported ${featureCount} features to ${outPath}`);
    console.log(`Convert to PMTiles with:\n  ${tippecanoe}`);
    return;
  }

  console.log(`Usage:
  trihex-tiles serve [--port 8080] [--mode hexDual|triangle] [--max-zoom 12]
  trihex-tiles export --out grid.geojsonl [--min-zoom 0] [--max-zoom 4] [--bbox minLng,minLat,maxLng,maxLat] [--mode hexDual|triangle]`);
  process.exit(cmd ? 1 : 0);
}

main();
