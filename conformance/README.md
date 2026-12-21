# TriHex Golden Conformance Vectors

These vectors are the **normative test suite** for every TriHex implementation: the
JavaScript reference, the SQL functions, GPU shaders and future Rust/C/Python ports.
An implementation conforms to spec version `1` when it reproduces every record within
the tolerances below.

## Files

| File | Record | Checks |
| :-- | :-- | :-- |
| `vectors/latlng_to_cell.jsonl` | `{lat, lng, res, cell, tag?}` | `latLngToCell` |
| `vectors/cell_geometry.jsonl` | `{cell, center, boundary}` | `cellToLatLng`, `cellToBoundary` |
| `vectors/hierarchy.jsonl` | `{cell, parents: {res: id}, childrenRange}` | `cellToParent`, `cellToChildrenRange` |
| `vectors/neighbors.jsonl` | `{cell, neighbors}` | `getCellNeighbors` |
| `vectors/hex_dual.jsonl` | `{cell, canonical, center, boundary, neighbors, isPentagon}` | `getHexDual` |
| `vectors/grid_distance.jsonl` | `{a, b, distance}` | `gridDistance` |
| `vectors/cell_area.jsonl` | `{cell, rads2, m2, perimeterM}` | `cellArea`, `cellPerimeter` |
| `manifest.json` | spec version, generator version, seed, line counts, sha256 | integrity |

Encoding:
- One JSON object per line (JSONL), LF line endings.
- Cell IDs are 16-character lowercase hexadecimal strings of the 63-bit `TriHexId`.
- Coordinates are `[lat, lng]` pairs in degrees (note: **not** GeoJSON `[lng, lat]` order).
- Floats are written in shortest round-trip form, so parsing gives exactly the
  values the reference used.
- `tag` marks special-case inputs: icosahedron vertices, edge seams, face centroids,
  poles, the antimeridian and the origin.

## Tolerances (normative)

| Quantity | Rule |
| :-- | :-- |
| Cell IDs, parents, children ranges, neighbors, grid distance, `isPentagon` | **Exact** |
| Coordinates (centers, boundary vertices) | `\|Δ\| ≤ 1e-9` degrees; `lng` ±180 are equal; `lng` ignored at the poles |
| Areas and perimeters | Relative error `≤ 1e-9` |

The order of neighbors and boundary vertices is part of the JavaScript reference's
contract. Ports **must** match boundary vertex order. They **may** compare neighbor
lists as sets if their documentation says so.

## Regenerating

```bash
npm run conformance:generate
```

Generation is deterministic (seeded mulberry32 PRNG), so regenerating unchanged code
gives byte-identical files. If the output changes, the library's observable behavior
changed:

1. Commit the regenerated vectors **and** `manifest.json` together.
2. Add an entry to `CHANGELOG.md` under **Conformance changes**, explaining the reason.
3. Bump the version: minor for bug fixes that move individual cells, major for layout
   or algorithm changes.

Hand-editing vector files is detected by the sha256 check in `test/conformance.test.ts`.
