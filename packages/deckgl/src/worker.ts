/**
 * Optional Web Worker entry point (`@trihex/deckgl/worker`).
 *
 * Accepts `{ cells: string[], mode?: 'triangle' | 'hexDual' }` messages and
 * responds with `{ startIndices, positions, cellIds }` transferring the
 * underlying ArrayBuffers zero-copy back to the main thread.
 */
import { buildBinaryPolygons } from './binary-geometry';

export interface WorkerRequest {
  requestId: number;
  cells: string[];
  mode?: 'triangle' | 'hexDual';
}

export interface WorkerResponse {
  requestId: number;
  length: number;
  startIndices: Uint32Array;
  positions: Float64Array;
  cellIds: string[];
}

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer: Transferable[]) => void;
};

if (typeof scope.postMessage === 'function' && 'onmessage' in scope) {
  scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
    const { requestId, cells, mode } = event.data;
    const binary = buildBinaryPolygons(cells, { mode });
    const response: WorkerResponse = {
      requestId,
      length: binary.length,
      startIndices: binary.startIndices,
      positions: binary.positions,
      cellIds: binary.cellIds.map((id) => id.toString(16).padStart(16, '0')),
    };
    scope.postMessage(response, [binary.startIndices.buffer, binary.positions.buffer]);
  };
}
