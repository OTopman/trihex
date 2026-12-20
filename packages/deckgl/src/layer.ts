import { CompositeLayer, CompositeLayerProps, PickingInfo } from '@deck.gl/core';
import { SolidPolygonLayer } from '@deck.gl/layers';
import { TriHexId } from 'trihex';
import {
  BinaryPolygonData,
  BoundaryLRUCache,
  buildBinaryPolygons,
  RGBAColor,
} from './binary-geometry';

export interface TriHexLayerProps<DataT = TriHexId> extends CompositeLayerProps {
  /** Input cells or arbitrary records mapped via `getCell`. */
  data: DataT[];
  /** Extracts a `TriHexId` or 16-char hex string from each datum. Defaults to identity. */
  getCell?: (d: DataT) => TriHexId | string;
  /** Override cell mode (`'triangle'` | `'hexDual'`); inferred per ID when omitted. */
  mode?: 'triangle' | 'hexDual';
  /** Per-cell fill color callback (RGBA 0..255). */
  getFillColor?: (d: DataT, index: number) => RGBAColor;
  /** Per-cell outline color callback (RGBA 0..255). */
  getLineColor?: (d: DataT, index: number) => RGBAColor;
  /** Per-cell extrusion elevation in meters. */
  getElevation?: (d: DataT, index: number) => number;
  /** Extrude cells in 3D. */
  extruded?: boolean;
  /** Render polygon fills (default: `true`). */
  filled?: boolean;
  /** Render wireframe edges when extruded (default: `false`). */
  wireframe?: boolean;
  /** Elevation multiplier (default: `1`). */
  elevationScale?: number;
  /** Maximum cached cell boundaries in the internal LRU cache (default: `200_000`). */
  cacheSize?: number;
  /** Constant fallback fill color when `getFillColor` is omitted. */
  fillColor?: RGBAColor;
  /** Constant fallback wireframe/line color when `getLineColor` is omitted. */
  lineColor?: RGBAColor;
}

const DEFAULT_FILL_COLOR: RGBAColor = [0, 212, 255, 80];
const DEFAULT_LINE_COLOR: RGBAColor = [0, 240, 255, 190];

/**
 * High-performance deck.gl layer for TriHex 63-bit primal triangles and dual Voronoi
 * hexagons/pentagons. Packs boundaries directly into binary typed arrays for
 * `SolidPolygonLayer` with zero GeoJSON object allocation and LRU boundary caching.
 */
export class TriHexLayer<DataT = TriHexId> extends CompositeLayer<TriHexLayerProps<DataT>> {
  static override layerName = 'TriHexLayer';
  static override defaultProps = {
    filled: true,
    extruded: false,
    wireframe: false,
    pickable: true,
    elevationScale: 1,
    cacheSize: 200_000,
    fillColor: DEFAULT_FILL_COLOR,
    lineColor: DEFAULT_LINE_COLOR,
  };

  declare state: {
    cache: BoundaryLRUCache;
    binary: BinaryPolygonData | null;
  };

  override initializeState(): void {
    this.setState({
      cache: new BoundaryLRUCache(this.props.cacheSize ?? 200_000),
      binary: null,
    });
  }

  override updateState({
    props,
    oldProps,
    changeFlags,
  }: {
    props: TriHexLayerProps<DataT>;
    oldProps: TriHexLayerProps<DataT>;
    changeFlags: { dataChanged?: unknown; propsChanged?: unknown };
  }): void {
    const cacheSize = props.cacheSize ?? 200_000;
    const cache =
      this.state.cache.maxSize === cacheSize ? this.state.cache : new BoundaryLRUCache(cacheSize);

    const needsRebuild =
      !this.state.binary ||
      Boolean(changeFlags.dataChanged) ||
      props.mode !== oldProps.mode ||
      props.getCell !== oldProps.getCell ||
      props.getFillColor !== oldProps.getFillColor ||
      props.getLineColor !== oldProps.getLineColor ||
      props.getElevation !== oldProps.getElevation;

    if (needsRebuild) {
      const binary = buildBinaryPolygons(props.data ?? [], {
        getCell: props.getCell,
        mode: props.mode,
        getFillColor: props.getFillColor,
        getLineColor: props.getLineColor,
        getElevation: props.getElevation,
        cache,
      });
      this.setState({ cache, binary });
    }
  }

  override getPickingInfo({ info }: { info: PickingInfo }): PickingInfo {
    if (info.index >= 0 && this.state.binary) {
      const object = this.props.data[info.index];
      const cellId = this.state.binary.cellIds[info.index];
      return { ...info, object: object ?? cellId };
    }
    return info;
  }

  override renderLayers(): SolidPolygonLayer {
    const { binary } = this.state;
    const {
      filled,
      extruded,
      wireframe,
      elevationScale,
      pickable,
      fillColor = DEFAULT_FILL_COLOR,
      lineColor = DEFAULT_LINE_COLOR,
      updateTriggers,
    } = this.props;

    if (!binary || binary.length === 0) {
      return new SolidPolygonLayer(this.getSubLayerProps({ id: 'solid', data: [] }));
    }

    const attributes: Record<string, { value: Float64Array | Float32Array | Uint8Array; size: number }> = {
      getPolygon: { value: binary.positions, size: 2 },
    };
    if (binary.fillColors) {
      attributes.getFillColor = { value: binary.fillColors, size: 4 };
    }
    if (binary.lineColors) {
      attributes.getLineColor = { value: binary.lineColors, size: 4 };
    }
    if (binary.elevations) {
      attributes.getElevation = { value: binary.elevations, size: 1 };
    }

    return new SolidPolygonLayer(
      this.getSubLayerProps({
        id: 'solid',
        data: {
          length: binary.length,
          startIndices: binary.startIndices,
          attributes,
        },
        _normalize: false,
        _windingOrder: 'CCW',
        positionFormat: 'XY',
        filled,
        extruded,
        wireframe,
        elevationScale,
        pickable,
        getFillColor: fillColor,
        getLineColor: lineColor,
        updateTriggers,
      })
    );
  }
}
