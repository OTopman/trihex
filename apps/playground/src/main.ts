import { GeoJsonLayer, ScatterplotLayer } from '@deck.gl/layers';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { TriHexLayer } from '@trihex/deckgl';
import maplibregl from 'maplibre-gl';
import {
  BBox,
  bboxToCells,
  cellArea,
  cellDiskDistances,
  cellPerimeter,
  cellsToCentroid,
  cellsToConvexHull,
  cellsToMultiPolygon,
  cellToBBox,
  cellToLatLng,
  cellToString,
  compactCells,
  connectedComponents,
  GeoCoord,
  getCellFace,
  getCellNeighbors,
  getCellResolution,
  getHexDual,
  getHexNeighbors,
  getPentagonCells,
  getResolutionAvgArea,
  getResolutionAvgEdgeLength,
  gridDistance,
  gridPath,
  hexRingDistances,
  isDualCellId,
  isPentagon,
  latticeDBSCAN,
  latLngToCell,
  latLngToDualCell,
  polygonToCells,
  primalToDualCells,
  smoothCellValues,
  SmoothingKernel,
  TriHexId,
} from 'trihex';

const BASEMAPS: Record<string, string> = {
  dark: 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
  positron: 'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
  osm: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
};

const CITY_PRESETS: Record<string, [number, number, number]> = {
  lagos: [3.3792, 6.5244, 9],
  london: [-0.1278, 51.5074, 9],
  'san francisco': [-122.4194, 37.7749, 9],
  tokyo: [139.6917, 35.6895, 9],
  'new york': [-74.006, 40.7128, 9],
  sydney: [151.2093, -33.8688, 9],
};

function makeStyle(tileUrl: string): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      basemap: { type: 'raster', tiles: [tileUrl], tileSize: 256 },
    },
    layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }],
  };
}

interface AnalyticsPoint {
  lat: number;
  lng: number;
  value: number;
}

const state = {
  mode: 'hexDual' as 'triangle' | 'hexDual',
  resolution: 2,
  autoLod: true,
  globe: true,
  opacity: 0.35,
  selectedCell: null as TriHexId | null,
  pentagonIndex: 0,
  highlightPentagons: false,
  drawing: false,
  drawCoords: [] as GeoCoord[],
  showCompact: true,
  showDissolve: true,
  showHull: false,
  pickingRoute: false,
  routeOrigin: null as TriHexId | null,
  routeDest: null as TriHexId | null,
  showRings: true,
  analyticsPoints: [] as AnalyticsPoint[],
  kernel: 'none' as 'none' | SmoothingKernel,
  kRadius: 1,
  useDbscan: false,
  extrude: true,
};

const map = new maplibregl.Map({
  container: 'map',
  style: makeStyle(BASEMAPS.dark),
  center: [3.3792, 6.5244],
  zoom: 2.2,
});

map.on('style.load', () => {
  map.setProjection({ type: state.globe ? 'globe' : 'mercator' });
});

const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
map.addControl(overlay as unknown as maplibregl.IControl);

function autoResolution(zoom: number): number {
  if (zoom < 2.2) return 1;
  if (zoom < 3.4) return 2;
  if (zoom < 4.5) return 3;
  if (zoom < 5.7) return 4;
  if (zoom < 6.8) return 5;
  if (zoom < 7.9) return 6;
  if (zoom < 9.0) return 7;
  if (zoom < 10.2) return 8;
  if (zoom < 11.4) return 9;
  return 10;
}

function visibleCells(): TriHexId[] {
  const b = map.getBounds();
  const bbox: BBox = [
    Math.max(-180, b.getWest()),
    Math.max(-85, b.getSouth()),
    Math.min(180, b.getEast()),
    Math.min(85, b.getNorth()),
  ];
  const res = state.resolution;
  if (res <= 1) {
    const primal: TriHexId[] = [];
    for (let f = 0; f < 20; f++) {
      const count = 1 << (res * 2);
      for (let m = 0; m < count; m++) {
        primal.push((BigInt(f) << 58n) | (BigInt(res) << 54n) | BigInt(m));
      }
    }
    if (state.mode === 'triangle') return primal;
    const seen = new Set<TriHexId>();
    const out: TriHexId[] = [];
    for (const p of primal) {
      for (const d of primalToDualCells(p)) {
        if (!seen.has(d)) {
          seen.add(d);
          out.push(d);
        }
      }
    }
    return out;
  }

  try {
    const primal = bboxToCells(bbox, res, { maxCells: 6000 });
    if (state.mode === 'triangle') return primal;
    const seen = new Set<TriHexId>();
    const duals: TriHexId[] = [];
    for (const p of primal) {
      for (const d of primalToDualCells(p)) {
        if (!seen.has(d)) {
          seen.add(d);
          duals.push(d);
        }
      }
    }
    return duals;
  } catch {
    return [];
  }
}

function cellCenter(id: TriHexId): GeoCoord {
  return isDualCellId(id) ? getHexDual(id).center : cellToLatLng(id);
}

function encodePoint(lat: number, lng: number, res: number): TriHexId {
  return state.mode === 'hexDual' ? latLngToDualCell(lat, lng, res) : latLngToCell(lat, lng, res);
}

function formatMetrics(): void {
  const res = state.resolution;
  const count = state.mode === 'hexDual' ? 10 * 4 ** res + 2 : 20 * 4 ** res;
  const edgeKm = getResolutionAvgEdgeLength(res, 'km');
  const areaKm2 = getResolutionAvgArea(res, state.mode, 'km2');
  (document.getElementById('res-val')!).textContent = String(res);
  (document.getElementById('res-slider') as HTMLInputElement).value = String(res);
  (document.getElementById('m-count')!).textContent = count.toLocaleString();
  (document.getElementById('m-edge')!).textContent =
    edgeKm >= 1 ? `${edgeKm.toFixed(1)} km` : `${(edgeKm * 1000).toFixed(0)} m`;
  (document.getElementById('m-area')!).textContent =
    areaKm2 >= 1 ? `${areaKm2.toFixed(1)} km²` : `${(areaKm2 * 1e6).toFixed(0)} m²`;
}

function updateInspector(id: TriHexId | null): void {
  const el = document.getElementById('inspector-body')!;
  if (id === null) {
    el.innerHTML = '<p class="hint">Click any cell on the map to inspect its properties.</p>';
    return;
  }
  const dual = isDualCellId(id);
  const res = getCellResolution(id);
  const face = getCellFace(id);
  const pent = dual && isPentagon(id);
  const deg = dual ? (pent ? 5 : 6) : 3;
  const area = cellArea(id, 'km2');
  const perim = cellPerimeter(id, 'km');
  const bbox = cellToBBox(id);
  el.innerHTML = `
    <div class="kv"><span>Hex ID</span><code>${cellToString(id)}</code></div>
    <div class="kv"><span>Type</span><strong>${dual ? (pent ? 'Pentagon ⬠' : 'Hexagon ⬡') : 'Triangle △'}</strong></div>
    <div class="kv"><span>Face / Res</span><strong>${face} / ${res}</strong></div>
    <div class="kv"><span>Degree</span><strong>${deg}</strong></div>
    <div class="kv"><span>Area</span><strong>${area.toFixed(3)} km²</strong></div>
    <div class="kv"><span>Perimeter</span><strong>${perim.toFixed(3)} km</strong></div>
    <div class="kv"><span>BBox</span><code>${bbox.map((n) => n.toFixed(2)).join(', ')}</code></div>
  `;
}

function render(): void {
  formatMetrics();
  const layers: unknown[] = [];
  const alpha = Math.round(state.opacity * 255);
  const cells = visibleCells();

  // Base grid layer
  layers.push(
    new TriHexLayer({
      id: 'trihex-base',
      data: cells,
      mode: state.mode,
      filled: true,
      wireframe: true,
      pickable: true,
      getFillColor: (id: TriHexId) => {
        if (state.selectedCell === id) return [245, 158, 11, Math.min(220, alpha + 90)];
        if (state.mode === 'hexDual' && isPentagon(id)) return [244, 63, 94, Math.min(230, alpha + 110)];
        return [0, 212, 255, alpha];
      },
      getLineColor: (id: TriHexId) =>
        state.mode === 'hexDual' && isPentagon(id) ? [255, 100, 130, 240] : [0, 240, 255, 150],
      updateTriggers: {
        getFillColor: [state.selectedCell, state.opacity, state.mode],
      },
      onClick: (info: { object?: unknown }) => {
        const id = info.object as TriHexId | undefined;
        if (typeof id !== 'bigint') return;
        if (state.pickingRoute) {
          if (!state.routeOrigin || state.routeDest) {
            state.routeOrigin = id;
            state.routeDest = null;
          } else {
            state.routeDest = id;
          }
          render();
          return;
        }
        if (!state.drawing) {
          state.selectedCell = id;
          updateInspector(id);
          render();
        }
      },
    })
  );

  // Highlight selected neighbors
  if (state.selectedCell && getCellResolution(state.selectedCell) === state.resolution) {
    const nbs = isDualCellId(state.selectedCell)
      ? getHexNeighbors(state.selectedCell)
      : getCellNeighbors(state.selectedCell);
    layers.push(
      new TriHexLayer({
        id: 'trihex-neighbors',
        data: nbs,
        filled: true,
        pickable: false,
        getFillColor: () => [245, 158, 11, 70],
        getLineColor: () => [245, 158, 11, 220],
      })
    );
  }

  // Highlight all 12 pentagons
  if (state.highlightPentagons) {
    const pents = getPentagonCells(state.resolution);
    layers.push(
      new TriHexLayer({
        id: 'trihex-pentagons',
        data: pents,
        mode: 'hexDual',
        filled: true,
        pickable: true,
        getFillColor: () => [244, 63, 94, 190],
        getLineColor: () => [255, 220, 230, 255],
      })
    );
  }

  // Polyfill & Dissolve panel
  if (state.drawCoords.length > 0) {
    layers.push(
      new ScatterplotLayer({
        id: 'draw-vertices',
        data: state.drawCoords,
        getPosition: (d: GeoCoord) => [d.lng, d.lat],
        getRadius: 4,
        radiusUnits: 'pixels',
        getFillColor: [245, 158, 11, 255],
      })
    );
  }
  if (state.drawCoords.length >= 3) {
    try {
      const filled = polygonToCells(state.drawCoords, state.resolution, { maxCells: 10000 });
      const compacted = compactCells(filled);
      const active = state.showCompact ? compacted : filled;
      (document.getElementById('pf-verts')!).textContent = String(state.drawCoords.length);
      (document.getElementById('pf-cells')!).textContent = String(filled.length);
      (document.getElementById('pf-compact')!).textContent = String(compacted.length);
      layers.push(
        new TriHexLayer({
          id: 'polyfill-cells',
          data: active,
          mode: 'triangle',
          filled: true,
          getFillColor: () => [34, 197, 94, 110],
          getLineColor: () => [74, 222, 128, 220],
        })
      );
      if (state.showDissolve && filled.length > 0) {
        const mp = cellsToMultiPolygon(filled, 'triangle');
        layers.push(
          new GeoJsonLayer({
            id: 'polyfill-dissolve',
            data: { type: 'Feature', geometry: mp, properties: {} },
            filled: false,
            stroked: true,
            lineWidthMinPixels: 3,
            getLineColor: [250, 204, 21, 255],
          })
        );
      }
      if (state.showHull && filled.length > 0) {
        const hull = cellsToConvexHull(filled, { mode: 'triangle' });
        layers.push(
          new GeoJsonLayer({
            id: 'polyfill-hull',
            data: { type: 'Feature', geometry: hull, properties: {} },
            filled: false,
            stroked: true,
            lineWidthMinPixels: 2,
            getLineColor: [236, 72, 153, 255],
          })
        );
      }
    } catch {
      // ignore oversized polygons while drawing
    }
  }

  // Routing panel
  if (state.routeOrigin && state.routeDest) {
    try {
      const dist = gridDistance(state.routeOrigin, state.routeDest, { maxHops: 120 });
      const path = gridPath(state.routeOrigin, state.routeDest, { maxHops: 120 });
      (document.getElementById('rt-hops')!).textContent = String(dist);
      (document.getElementById('rt-origin')!).textContent = cellToString(state.routeOrigin).slice(0, 8);
      (document.getElementById('rt-dest')!).textContent = cellToString(state.routeDest).slice(0, 8);
      layers.push(
        new TriHexLayer({
          id: 'route-path',
          data: path,
          filled: true,
          getFillColor: (_d: TriHexId, i: number) =>
            i === 0 ? [34, 197, 94, 220] : i === path.length - 1 ? [244, 63, 94, 220] : [250, 204, 21, 190],
        })
      );
      if (state.showRings) {
        const shells = isDualCellId(state.routeOrigin)
          ? hexRingDistances(state.routeOrigin, 3)
          : cellDiskDistances(state.routeOrigin, 3);
        const flat = shells.flatMap((s, d) => s.map((c) => ({ cell: c, d })));
        layers.push(
          new TriHexLayer({
            id: 'route-rings',
            data: flat,
            getCell: (item: { cell: TriHexId; d: number }) => item.cell,
            filled: true,
            getFillColor: (item: { cell: TriHexId; d: number }) => [56, 189, 248, Math.max(25, 110 - item.d * 25)],
          })
        );
      }
    } catch {
      (document.getElementById('rt-hops')!).textContent = '>120';
    }
  }

  // Analytics panel
  if (state.analyticsPoints.length > 0) {
    const rawMap = new Map<TriHexId, number>();
    for (const pt of state.analyticsPoints) {
      const id = encodePoint(pt.lat, pt.lng, state.resolution);
      rawMap.set(id, (rawMap.get(id) ?? 0) + pt.value);
    }
    const activeMap =
      state.kernel === 'none'
        ? rawMap
        : smoothCellValues(rawMap, { k: state.kRadius, kernel: state.kernel, normalize: true });
    const entries = Array.from(activeMap.entries()).map(([cell, val]) => ({ cell, val }));
    const maxVal = Math.max(1e-9, ...entries.map((e) => e.val));

    const clusterColors = new Map<TriHexId, number>();
    let clusterCount = connectedComponents(Array.from(rawMap.keys())).length;
    if (state.useDbscan) {
      const res = latticeDBSCAN(
        Array.from(rawMap.entries()).map(([cell, weight]) => ({ cell, weight })),
        { k: state.kRadius, minPts: 3 }
      );
      clusterCount = res.clusters.length;
      res.clusters.forEach((c, idx) => c.forEach((id) => clusterColors.set(id, idx + 1)));
    }

    (document.getElementById('an-points')!).textContent = String(state.analyticsPoints.length);
    (document.getElementById('an-cells')!).textContent = String(activeMap.size);
    (document.getElementById('an-clusters')!).textContent = String(clusterCount);

    const palette: [number, number, number][] = [
      [56, 189, 248],
      [244, 63, 94],
      [34, 197, 94],
      [250, 204, 21],
      [168, 85, 247],
      [249, 115, 22],
    ];
    layers.push(
      new TriHexLayer({
        id: 'analytics-layer',
        data: entries,
        getCell: (e: { cell: TriHexId; val: number }) => e.cell,
        extruded: state.extrude,
        filled: true,
        elevationScale: 1,
        getElevation: (e: { cell: TriHexId; val: number }) =>
          (e.val / maxVal) * getResolutionAvgEdgeLength(state.resolution, 'm') * 1.5,
        getFillColor: (e: { cell: TriHexId; val: number }) => {
          if (state.useDbscan) {
            const cIdx = clusterColors.get(e.cell);
            if (!cIdx) return [100, 116, 139, 110];
            const rgb = palette[(cIdx - 1) % palette.length];
            return [rgb[0], rgb[1], rgb[2], 210];
          }
          const t = Math.min(1, e.val / maxVal);
          return [Math.round(t * 255), Math.round((1 - Math.abs(t - 0.5) * 2) * 220), Math.round((1 - t) * 255), 195];
        },
      })
    );

    const centroid = cellsToCentroid(Array.from(activeMap.keys()));
    layers.push(
      new ScatterplotLayer({
        id: 'analytics-centroid',
        data: [centroid],
        getPosition: (d: GeoCoord) => [d.lng, d.lat],
        getRadius: 7,
        radiusUnits: 'pixels',
        getFillColor: [255, 255, 255, 255],
      })
    );
  }

  overlay.setProps({ layers: layers as never });
}

map.on('click', (e) => {
  if (state.drawing) {
    state.drawCoords.push({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    render();
  }
});

map.on('moveend', () => {
  if (state.autoLod) {
    state.resolution = autoResolution(map.getZoom());
  }
  render();
});

// UI bindings
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = (btn as HTMLElement).dataset.tab!;
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-body').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${tab}`)!.classList.add('active');
  });
});

document.getElementById('btn-proj')!.addEventListener('click', (e) => {
  state.globe = !state.globe;
  map.setProjection({ type: state.globe ? 'globe' : 'mercator' });
  (e.currentTarget as HTMLElement).textContent = state.globe ? 'Globe' : 'Mercator';
});

document.getElementById('btn-auto-lod')!.addEventListener('click', (e) => {
  state.autoLod = !state.autoLod;
  (e.currentTarget as HTMLElement).textContent = `Auto-LOD: ${state.autoLod ? 'ON' : 'OFF'}`;
  (e.currentTarget as HTMLElement).classList.toggle('active', state.autoLod);
});

document.getElementById('basemap-select')!.addEventListener('change', (e) => {
  const key = (e.currentTarget as HTMLSelectElement).value;
  map.setStyle(makeStyle(BASEMAPS[key] ?? BASEMAPS.dark));
});

document.getElementById('btn-search')!.addEventListener('click', () => {
  const raw = (document.getElementById('search-input') as HTMLInputElement).value.trim().toLowerCase();
  const preset = CITY_PRESETS[raw];
  if (preset) {
    map.flyTo({ center: [preset[0], preset[1]], zoom: preset[2] });
    return;
  }
  const parts = raw.split(',').map(Number);
  if (parts.length === 2 && parts.every(Number.isFinite)) {
    map.flyTo({ center: [parts[1], parts[0]], zoom: 8 });
  }
});

document.getElementById('btn-toggle-ui')!.addEventListener('click', (e) => {
  const hidden = document.body.classList.toggle('ui-hidden');
  (e.currentTarget as HTMLElement).textContent = hidden ? 'Show Panels' : 'Hide Panels';
});

document.getElementById('mode-triangle')!.addEventListener('click', () => {
  state.mode = 'triangle';
  document.getElementById('mode-triangle')!.classList.add('active');
  document.getElementById('mode-dual')!.classList.remove('active');
  render();
});

document.getElementById('mode-dual')!.addEventListener('click', () => {
  state.mode = 'hexDual';
  document.getElementById('mode-dual')!.classList.add('active');
  document.getElementById('mode-triangle')!.classList.remove('active');
  render();
});

document.getElementById('res-slider')!.addEventListener('input', (e) => {
  state.autoLod = false;
  document.getElementById('btn-auto-lod')!.textContent = 'Auto-LOD: OFF';
  document.getElementById('btn-auto-lod')!.classList.remove('active');
  state.resolution = Number((e.currentTarget as HTMLInputElement).value);
  render();
});

document.getElementById('opacity-slider')!.addEventListener('input', (e) => {
  const pct = Number((e.currentTarget as HTMLInputElement).value);
  state.opacity = pct / 100;
  document.getElementById('opacity-val')!.textContent = `${pct}%`;
  render();
});

function flyToPentagon(index: number): void {
  const pents = getPentagonCells(state.resolution);
  state.pentagonIndex = ((index % 12) + 12) % 12;
  const target = pents[state.pentagonIndex];
  state.selectedCell = target;
  state.highlightPentagons = true;
  document.getElementById('pent-label')!.textContent = `Pentagon ${state.pentagonIndex + 1} / 12`;
  const c = cellCenter(target);
  updateInspector(target);
  map.flyTo({ center: [c.lng, c.lat], zoom: Math.max(2.5, map.getZoom()) });
  render();
}

document.getElementById('btn-pent-prev')!.addEventListener('click', () => flyToPentagon(state.pentagonIndex - 1));
document.getElementById('btn-pent-next')!.addEventListener('click', () => flyToPentagon(state.pentagonIndex + 1));
document.getElementById('btn-pent-show-all')!.addEventListener('click', () => {
  state.highlightPentagons = !state.highlightPentagons;
  render();
});

document.getElementById('btn-draw-toggle')!.addEventListener('click', (e) => {
  state.drawing = !state.drawing;
  (e.currentTarget as HTMLElement).textContent = state.drawing ? 'Stop Drawing' : 'Start Drawing';
  (e.currentTarget as HTMLElement).classList.toggle('active', state.drawing);
});
document.getElementById('btn-draw-clear')!.addEventListener('click', () => {
  state.drawCoords = [];
  (document.getElementById('pf-verts')!).textContent = '0';
  (document.getElementById('pf-cells')!).textContent = '0';
  (document.getElementById('pf-compact')!).textContent = '0';
  render();
});
document.getElementById('chk-compact')!.addEventListener('change', (e) => {
  state.showCompact = (e.currentTarget as HTMLInputElement).checked;
  render();
});
document.getElementById('chk-dissolve')!.addEventListener('change', (e) => {
  state.showDissolve = (e.currentTarget as HTMLInputElement).checked;
  render();
});
document.getElementById('chk-hull')!.addEventListener('change', (e) => {
  state.showHull = (e.currentTarget as HTMLInputElement).checked;
  render();
});

document.getElementById('btn-route-start')!.addEventListener('click', (e) => {
  state.pickingRoute = !state.pickingRoute;
  (e.currentTarget as HTMLElement).classList.toggle('active', state.pickingRoute);
});
document.getElementById('btn-route-clear')!.addEventListener('click', () => {
  state.routeOrigin = null;
  state.routeDest = null;
  (document.getElementById('rt-hops')!).textContent = '—';
  (document.getElementById('rt-origin')!).textContent = '—';
  (document.getElementById('rt-dest')!).textContent = '—';
  render();
});
document.getElementById('chk-rings')!.addEventListener('change', (e) => {
  state.showRings = (e.currentTarget as HTMLInputElement).checked;
  render();
});

document.getElementById('btn-load-sample')!.addEventListener('click', () => {
  const pts: AnalyticsPoint[] = [];
  const centers = [
    [6.5244, 3.3792],
    [6.4281, 3.4219],
    [6.6018, 3.3515],
  ];
  for (let i = 0; i < 120; i++) {
    const [clat, clng] = centers[i % centers.length];
    pts.push({
      lat: clat + (Math.sin(i * 12.9898) * 0.04),
      lng: clng + (Math.cos(i * 78.233) * 0.04),
      value: 1 + (i % 5),
    });
  }
  state.analyticsPoints = pts;
  state.autoLod = false;
  state.resolution = 7;
  map.flyTo({ center: [3.38, 6.52], zoom: 9 });
  render();
});

document.getElementById('csv-upload')!.addEventListener('change', async (e) => {
  const file = (e.currentTarget as HTMLInputElement).files?.[0];
  if (!file) return;
  const text = await file.text();
  const pts: AnalyticsPoint[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cols = line.split(',').map((s) => Number(s.trim()));
    if (cols.length >= 2 && Number.isFinite(cols[0]) && Number.isFinite(cols[1])) {
      pts.push({ lat: cols[0], lng: cols[1], value: Number.isFinite(cols[2]) ? cols[2] : 1 });
    }
  }
  state.analyticsPoints = pts;
  if (pts.length > 0) map.flyTo({ center: [pts[0].lng, pts[0].lat], zoom: 8 });
  render();
});

document.getElementById('kernel-select')!.addEventListener('change', (e) => {
  state.kernel = (e.currentTarget as HTMLSelectElement).value as 'none' | SmoothingKernel;
  render();
});
document.getElementById('k-slider')!.addEventListener('input', (e) => {
  state.kRadius = Number((e.currentTarget as HTMLInputElement).value);
  document.getElementById('k-val')!.textContent = String(state.kRadius);
  render();
});
document.getElementById('chk-dbscan')!.addEventListener('change', (e) => {
  state.useDbscan = (e.currentTarget as HTMLInputElement).checked;
  render();
});
document.getElementById('chk-extrude')!.addEventListener('change', (e) => {
  state.extrude = (e.currentTarget as HTMLInputElement).checked;
  render();
});

render();
