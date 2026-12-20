declare module 'vt-pbf' {
  import type { Tile } from 'geojson-vt';
  export interface FromGeojsonVtOptions {
    version?: number;
    extent?: number;
  }
  export function fromGeojsonVt(
    layers: Record<string, Tile>,
    options?: FromGeojsonVtOptions
  ): Uint8Array;
  const vtPbf: {
    fromGeojsonVt: typeof fromGeojsonVt;
  };
  export default vtPbf;
}
