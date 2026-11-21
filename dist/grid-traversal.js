"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cellDiskDistances = cellDiskDistances;
exports.hexRingDistances = hexRingDistances;
exports.gridDistance = gridDistance;
exports.gridPath = gridPath;
const adjacency_1 = require("./adjacency");
const hex_dual_1 = require("./hex-dual");
const validation_1 = require("./validation");
/**
 * Returns concentric ring shells of primal triangular cells partitioned by graph distance.
 * Output is an array where result[k] contains the cells at exact graph distance k from origin.
 */
function cellDiskDistances(originId, radius) {
    (0, validation_1.validateCellId)(originId);
    (0, validation_1.validateRadius)(radius, adjacency_1.MAX_CELL_RING_RADIUS);
    const result = [[originId]];
    if (radius === 0)
        return result;
    const visited = new Set([originId.toString()]);
    let frontier = [originId];
    for (let distance = 1; distance <= radius; distance++) {
        const next = [];
        for (const cell of frontier) {
            for (const neighbour of (0, adjacency_1.getCellNeighbors)(cell)) {
                const key = neighbour.toString();
                if (!visited.has(key)) {
                    visited.add(key);
                    next.push(neighbour);
                }
            }
        }
        result.push(next);
        frontier = next;
    }
    return result;
}
/**
 * Returns concentric ring shells of spherical Voronoi dual cells partitioned by graph distance.
 * Output is an array where result[k] contains the dual cells at exact graph distance k from origin.
 * For regular hexagonal regions: result[0].length = 1, result[1].length = 6, result[2].length = 12.
 */
function hexRingDistances(originId, radius) {
    (0, validation_1.validateCellId)(originId);
    (0, validation_1.validateRadius)(radius, hex_dual_1.MAX_HEX_RING_RADIUS);
    const dual = (0, hex_dual_1.getHexDual)(originId);
    const rootId = dual.id;
    const result = [[rootId]];
    if (radius === 0)
        return result;
    const visited = new Set([rootId.toString()]);
    let frontier = [rootId];
    for (let distance = 1; distance <= radius; distance++) {
        const next = [];
        for (const cell of frontier) {
            for (const neighbour of (0, hex_dual_1.getHexNeighbors)(cell)) {
                const key = neighbour.toString();
                if (!visited.has(key)) {
                    visited.add(key);
                    next.push(neighbour);
                }
            }
        }
        result.push(next);
        frontier = next;
    }
    return result;
}
/**
 * Computes the discrete topological grid distance (number of cell hops) between two cells.
 * Operates on both primal triangular meshes (3 neighbors/hop) and dual Voronoi meshes (5-6 neighbors/hop).
 *
 * @throws {TypeError} If one cell is primal and the other is dual.
 * @throws {RangeError} If the two cells have different resolutions.
 * @throws {RangeError} If the grid distance exceeds maxHops.
 */
function gridDistance(origin, destination, options) {
    (0, validation_1.validateCellId)(origin);
    (0, validation_1.validateCellId)(destination);
    (0, validation_1.validateHomogeneousType)(origin, destination);
    (0, validation_1.validateSameResolution)(origin, destination);
    if (origin === destination) {
        return 0;
    }
    const isDual = (0, hex_dual_1.isDualCellId)(origin);
    const getNeighbors = isDual ? hex_dual_1.getHexNeighbors : adjacency_1.getCellNeighbors;
    const maxHops = options?.maxHops ?? 500;
    const originKey = origin.toString();
    const destKey = destination.toString();
    const forwardDistances = new Map([[originKey, 0]]);
    const backwardDistances = new Map([[destKey, 0]]);
    let forwardFrontier = [origin];
    let backwardFrontier = [destination];
    let forwardLevel = 0;
    let backwardLevel = 0;
    while (forwardFrontier.length > 0 && backwardFrontier.length > 0) {
        if (forwardLevel + backwardLevel >= maxHops) {
            throw new RangeError(`Grid distance between cell 0x${origin.toString(16)} and 0x${destination.toString(16)} exceeds maximum permitted search budget (${maxHops} hops)`);
        }
        if (forwardFrontier.length <= backwardFrontier.length) {
            forwardLevel++;
            const nextFrontier = [];
            for (const curr of forwardFrontier) {
                const d = forwardDistances.get(curr.toString());
                for (const nbr of getNeighbors(curr)) {
                    const key = nbr.toString();
                    if (backwardDistances.has(key)) {
                        return d + 1 + backwardDistances.get(key);
                    }
                    if (!forwardDistances.has(key)) {
                        forwardDistances.set(key, d + 1);
                        nextFrontier.push(nbr);
                    }
                }
            }
            forwardFrontier = nextFrontier;
        }
        else {
            backwardLevel++;
            const nextFrontier = [];
            for (const curr of backwardFrontier) {
                const d = backwardDistances.get(curr.toString());
                for (const nbr of getNeighbors(curr)) {
                    const key = nbr.toString();
                    if (forwardDistances.has(key)) {
                        return forwardDistances.get(key) + 1 + d;
                    }
                    if (!backwardDistances.has(key)) {
                        backwardDistances.set(key, d + 1);
                        nextFrontier.push(nbr);
                    }
                }
            }
            backwardFrontier = nextFrontier;
        }
    }
    throw new RangeError(`No grid path found between cell 0x${origin.toString(16)} and 0x${destination.toString(16)}`);
}
/**
 * Computes the discrete shortest grid path of contiguous cells between origin and destination.
 * Operates on both primal triangular meshes and dual Voronoi meshes.
 * Returns an ordered array of cells starting with origin and ending with destination.
 *
 * @throws {TypeError} If one cell is primal and the other is dual.
 * @throws {RangeError} If the two cells have different resolutions.
 * @throws {RangeError} If the path length exceeds maxHops.
 */
function gridPath(origin, destination, options) {
    (0, validation_1.validateCellId)(origin);
    (0, validation_1.validateCellId)(destination);
    (0, validation_1.validateHomogeneousType)(origin, destination);
    (0, validation_1.validateSameResolution)(origin, destination);
    if (origin === destination) {
        return [origin];
    }
    const isDual = (0, hex_dual_1.isDualCellId)(origin);
    const getNeighbors = isDual ? hex_dual_1.getHexNeighbors : adjacency_1.getCellNeighbors;
    const maxHops = options?.maxHops ?? 500;
    const originKey = origin.toString();
    const destKey = destination.toString();
    const forwardParents = new Map([[originKey, null]]);
    const backwardParents = new Map([[destKey, null]]);
    let forwardFrontier = [origin];
    let backwardFrontier = [destination];
    let forwardLevel = 0;
    let backwardLevel = 0;
    let meetingNodeA = null;
    let meetingNodeB = null;
    searchLoop: while (forwardFrontier.length > 0 && backwardFrontier.length > 0) {
        if (forwardLevel + backwardLevel >= maxHops) {
            throw new RangeError(`Grid path between cell 0x${origin.toString(16)} and 0x${destination.toString(16)} exceeds maximum permitted search budget (${maxHops} hops)`);
        }
        if (forwardFrontier.length <= backwardFrontier.length) {
            forwardLevel++;
            const nextFrontier = [];
            for (const curr of forwardFrontier) {
                for (const nbr of getNeighbors(curr)) {
                    const key = nbr.toString();
                    if (backwardParents.has(key)) {
                        meetingNodeA = curr;
                        meetingNodeB = nbr;
                        break searchLoop;
                    }
                    if (!forwardParents.has(key)) {
                        forwardParents.set(key, curr);
                        nextFrontier.push(nbr);
                    }
                }
            }
            forwardFrontier = nextFrontier;
        }
        else {
            backwardLevel++;
            const nextFrontier = [];
            for (const curr of backwardFrontier) {
                for (const nbr of getNeighbors(curr)) {
                    const key = nbr.toString();
                    if (forwardParents.has(key)) {
                        meetingNodeA = nbr;
                        meetingNodeB = curr;
                        break searchLoop;
                    }
                    if (!backwardParents.has(key)) {
                        backwardParents.set(key, curr);
                        nextFrontier.push(nbr);
                    }
                }
            }
            backwardFrontier = nextFrontier;
        }
    }
    if (meetingNodeA === null || meetingNodeB === null) {
        throw new RangeError(`No grid path found between cell 0x${origin.toString(16)} and 0x${destination.toString(16)}`);
    }
    // meetingNodeA is in forward tree, meetingNodeB is in backward tree
    // Reconstruct path from origin to meetingNodeA
    const pathForward = [];
    let currA = meetingNodeA;
    while (currA !== null) {
        pathForward.push(currA);
        currA = forwardParents.get(currA.toString()) ?? null;
    }
    pathForward.reverse();
    // Reconstruct path from meetingNodeB to destination
    const pathBackward = [];
    let currB = meetingNodeB;
    while (currB !== null) {
        pathBackward.push(currB);
        currB = backwardParents.get(currB.toString()) ?? null;
    }
    return [...pathForward, ...pathBackward];
}
