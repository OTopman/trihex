/**
 * `trihex/raster` — Optional-peer GeoTIFF / Cloud Optimized GeoTIFF (COG) adapter.
 *
 * Loads the requested raster window into a typed array upfront so core
 * `rasterToCells` and `zonalStats` execute synchronously with zero per-pixel
 * async overhead.
 *
 * Requires optional peer dependency: `geotiff` (^2.0.0).
 */
import type { RasterSource } from '../analytics/zonal';
import type { BBox } from '../types';

export type { RasterSource };

export interface GeoTIFFReadOptions {
  /** Image index inside the GeoTIFF (0 = full-resolution primary image). Defaults to `0`. */
  imageIndex?: number;
  /** Zero-based band/sample index to read. Defaults to `0`. */
  band?: number;
  /** Optional geographic bounding box to read a partial window (non-wrapping). */
  bbox?: BBox;
  /** Optional override for missing-data sentinel value. Defaults to `image.getGDALNoData()`. */
  noData?: number;
}

export interface SyncRasterSource extends RasterSource {
  /** Raw typed-array pixel buffer in row-major order (`y * width + x`). */
  readonly data: ArrayLike<number>;
}

interface GeoTIFFImageLike {
  getWidth(): number;
  getHeight(): number;
  getOrigin(): number[];
  getResolution(): number[];
  getGDALNoData(): number | null;
  readRasters(options?: Record<string, unknown>): Promise<ArrayLike<ArrayLike<number>>>;
}

interface GeoTIFFLike {
  getImage(index?: number): Promise<GeoTIFFImageLike>;
}

async function loadGeoTIFFModule(): Promise<{ fromUrl: (url: string) => Promise<GeoTIFFLike> }> {
  try {
    return (await import('geotiff')) as unknown as {
      fromUrl: (url: string) => Promise<GeoTIFFLike>;
    };
  } catch (err) {
    throw new Error('Install optional peer dependency "geotiff" (^2.0.0) to use "trihex/raster".', {
      cause: err,
    });
  }
}

/**
 * Converts an already-opened `geotiff` `GeoTIFF` instance into a synchronous
 * `RasterSource` by reading the selected band (and optional window) upfront.
 */
export async function fromGeoTIFF(
  tiff: GeoTIFFLike,
  options: GeoTIFFReadOptions = {}
): Promise<SyncRasterSource> {
  const imageIndex = options.imageIndex ?? 0;
  const band = options.band ?? 0;
  const image = await tiff.getImage(imageIndex);

  const imgWidth = image.getWidth();
  const imgHeight = image.getHeight();
  const [originX, originY] = image.getOrigin();
  const [resX, resY] = image.getResolution();

  let x0 = 0;
  let y0 = 0;
  let x1 = imgWidth;
  let y1 = imgHeight;

  if (options.bbox) {
    const [minLng, minLat, maxLng, maxLat] = options.bbox;
    if (minLng > maxLng) {
      throw new RangeError(
        'fromGeoTIFF bbox windowing does not support antimeridian-wrapping boxes'
      );
    }
    const cols = [(minLng - originX) / resX, (maxLng - originX) / resX];
    const rows = [(minLat - originY) / resY, (maxLat - originY) / resY];
    // Small epsilon prevents IEEE 754 noise (e.g. 3.000000000000004) from adding a phantom border pixel.
    const eps = 1e-9;
    x0 = Math.max(0, Math.floor(Math.min(...cols) + eps));
    x1 = Math.min(imgWidth, Math.ceil(Math.max(...cols) - eps));
    y0 = Math.max(0, Math.floor(Math.min(...rows) + eps));
    y1 = Math.min(imgHeight, Math.ceil(Math.max(...rows) - eps));
    if (x0 >= x1 || y0 >= y1) {
      throw new RangeError('Requested bbox does not intersect the GeoTIFF extent');
    }
  }

  const width = x1 - x0;
  const height = y1 - y0;
  const rasters = await image.readRasters({
    samples: [band],
    window: options.bbox ? [x0, y0, x1, y1] : undefined,
  });

  const data = rasters[0];
  const gdalNoData = image.getGDALNoData();
  const noData = options.noData ?? (gdalNoData !== null ? gdalNoData : undefined);
  const geoTransform: readonly [number, number, number, number, number, number] = [
    originX + x0 * resX,
    resX,
    0,
    originY + y0 * resY,
    0,
    resY,
  ];

  return {
    width,
    height,
    geoTransform,
    noData,
    data,
    read(x: number, y: number): number {
      return data[y * width + x];
    },
  };
}

/**
 * Opens a remote or HTTP-served Cloud Optimized GeoTIFF (COG) via `geotiff.fromUrl`
 * and loads the requested band/window into a synchronous `RasterSource`.
 */
export async function fromCOG(
  url: string,
  options: GeoTIFFReadOptions = {}
): Promise<SyncRasterSource> {
  if (typeof url !== 'string' || !url.trim()) {
    throw new TypeError('fromCOG requires a non-empty URL string');
  }
  const geotiff = await loadGeoTIFFModule();
  const tiff = await geotiff.fromUrl(url);
  return fromGeoTIFF(tiff, options);
}
