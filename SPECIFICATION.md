# TriHex Discrete Global Spatial Index Specification

**Version:** 2.0.0  
**Classification:** Technical Specification & Mathematical Architecture  
**Companion Documents:** [Ecosystem Compatibility](docs/compatibility.md) · [Comparative Benchmarks](docs/benchmarks.md) · [Distortion Data](docs/spec/distortion.json) · [OGC Conformance](docs/ogc/conformance.md) · [Space-Time Indexing](docs/integrations/spacetime.md)

---

## 1. Introduction

TriHex is a Discrete Global Grid System (DGGS) and mobility dispatch engine built upon a regular spherical icosahedron. It provides two mathematically dual spatial representations:
1. **Primal Triangulation**: Exact 1:4 hierarchical triangular quadtree optimized for 1D database B-Tree index range scans and hierarchical rasterization.
2. **Dual Spherical Voronoi Tiling**: Genuine spherical Voronoi dual consisting of regular hexagons and exactly 12 pentagonal singularities, providing uniform 6-neighbor spatial expansion for surge heatmaps and candidate driver retrieval.

---

## 2. Mathematical Foundation

### 2.1 The Regular Icosahedron Base Polyhedron
The unit sphere $S^2 = \{ x \in \mathbb{R}^3 \mid \|x\| = 1 \}$ is approximated by a regular icosahedron with 12 vertices, 30 edges, and 20 equilateral triangular faces.

The 12 canonical vertices are defined using the golden ratio $\phi = \frac{1 + \sqrt{5}}{2}$ normalized by $K = \sqrt{1 + \phi^2}$:
$$A = \frac{1}{K}, \quad B = \frac{\phi}{K}$$

$$\begin{aligned}
v_0 &= (-A, B, 0), & v_1 &= (A, B, 0), & v_2 &= (-A, -B, 0), & v_3 &= (A, -B, 0), \\
v_4 &= (0, -A, B), & v_5 &= (0, A, B), & v_6 &= (0, -A, -B), & v_7 &= (0, A, -B), \\
v_8 &= (B, 0, -A), & v_9 &= (B, 0, A), & v_{10} &= (-B, 0, -A), & v_{11} &= (-B, 0, A)
\end{aligned}$$

The 20 faces are arranged with outward counter-clockwise winding. Each of the 30 edges is shared between exactly two faces with reversed vertex orientation ($v_a \to v_b$ on $F_1 \iff v_b \to v_a$ on $F_2$), enabling $O(1)$ topological seam transitions.

### 2.2 Forward & Inverse Radial Gnomonic Projection & Seam Tie-Breaking
A geographic coordinate $(\text{lat}, \text{lng})$ is converted to a 3D unit vector $P = (\cos\phi\cos\lambda, \cos\phi\sin\lambda, \sin\phi)$.

For each icosahedron face $f \in [0, 19]$ with outward unit normal $N_f$ and vertices $(v_0, v_1, v_2)$:
1. **Back-face culling:** Skip faces where $P \cdot N_f \le 0.05$.
2. **Ray-plane intersection:** Because $v_0$ lies on the face plane, $d = v_0 \cdot N_f = C_f \cdot N_f$, and the radial ray intersects the face plane at:
   $$Q = \frac{v_0 \cdot N_f}{P \cdot N_f} P$$
3. **Barycentric solve (Gram matrix):** Let $e_1 = v_1 - v_0$, $e_2 = v_2 - v_0$, and $q_p = Q - v_0$. Define $d_{00} = e_1 \cdot e_1$, $d_{01} = e_1 \cdot e_2$, $d_{11} = e_2 \cdot e_2$, $d_{20} = q_p \cdot e_1$, $d_{21} = q_p \cdot e_2$, and $\Delta = d_{00} d_{11} - d_{01}^2$. For $|\Delta| \ge 10^{-12}$:
   $$u = \frac{d_{11} d_{20} - d_{01} d_{21}}{\Delta}, \quad v = \frac{d_{00} d_{21} - d_{01} d_{20}}{\Delta}, \quad w = 1 - u - v$$
   such that $Q = w v_0 + u v_1 + v v_2$.
4. **Deterministic seam tie-breaking (`minBary >= -1e-9`):** Faces are scanned in ascending order $f = 0, 1, \dots, 19$. The **first (lowest-index)** face satisfying $\min(u, v, w) \ge -10^{-9}$ is selected, with $(u, v)$ clamped to $[0, 1]$ and renormalized by $u + v$ if $u + v > 1$. This gives a canonical, repeatable assignment along all 30 shared edges and 12 vertices. If no face satisfies the threshold due to extreme rounding, the implementation selects the face maximizing $\min(u, v, w)$ (again clamped and renormalized).

The inverse projection maps barycentric coordinates $(u, v)$ back to the unit sphere:
$$P = \frac{w v_0 + u v_1 + v v_2}{\|w v_0 + u v_1 + v v_2\|}$$

The maximum forward-inverse roundtrip error across 1,000,000 global points is $< 0.0005\text{ mm}$.

---

## 3. Primal Triangular Quadtree & 1:4 Subdivision

At resolution $R \in [0, 15]$, each icosahedron face is subdivided into $N^2 = 4^R$ micro-triangles ($N = 2^R$), totaling $F(R) = 20 \cdot 4^R$ triangles globally.

### Resolution Metadata & Quantization Extents

The DGGS distinguishes between **projection numerical precision** ($< 0.0006\text{ mm}$ roundtrip error) and **cell geometric extent / quantization error** (geodesic distance from a point to its cell centroid):

| Resolution | Number of Cells | Typical Cell Area | Edge Length (approx) | Circumradius | Max Quantization Error |
|:---|:---|:---|:---|:---|:---|
| 0 | 20 | 25,503,600 km² | 7,000.0 km | 4,041.5 km | 4,647.7 km |
| 1 | 80 | 6,375,900 km² | 3,500.0 km | 2,020.7 km | 2,323.8 km |
| 2 | 320 | 1,593,975 km² | 1,750.0 km | 1,010.4 km | 1,161.9 km |
| 3 | 1,280 | 398,493.8 km² | 875.0 km | 505.2 km | 581.0 km |
| 4 | 5,120 | 99,623.4 km² | 437.5 km | 252.6 km | 290.5 km |
| 5 | 20,480 | 24,905.9 km² | 218.7 km | 126.3 km | 145.2 km |
| 6 | 81,920 | 6,226.5 km² | 109.4 km | 63.1 km | 72.6 km |
| 7 | 327,680 | 1,556.6 km² | 54.7 km | 31.6 km | 36.3 km |
| 8 | 1,310,720 | 389.2 km² | 27.3 km | 15.8 km | 18.2 km |
| 9 | 5,242,880 | 97.3 km² | 13.7 km | 7.9 km | 9.1 km |
| 10 | 20,971,520 | 24.3 km² | 6.8 km | 3.9 km | 4.5 km |
| 11 | 83,886,080 | 6.1 km² | 3.4 km | 2.0 km | 2.3 km |
| 12 | 335,544,320 | 1.5 km² | 1.7 km | 986.7 m | 1.1 km |
| 13 | 1,342,177,280 | 380,033 m² | 854.5 m | 493.3 m | 567.3 m |
| 14 | 5,368,709,120 | 95,008 m² | 427.2 m | 246.7 m | 283.7 m |
| 15 | 21,474,836,480 | 23,752 m² | 213.6 m | 123.3 m | 141.8 m |

### Empirical Primal Area Distortion

Generated deterministically by `npm run spec:distortion` (source data: [docs/spec/distortion.json](docs/spec/distortion.json)). Resolutions 0–4 are enumerated exhaustively; resolutions 5–12 use a seeded stratified global sample of 5,000 cells per level.

| Res | Scope | Global Cells | Min Area (km²) | Max Area (km²) | Mean Area (km²) | Max/Min | CV (%) |
| :-- | :-- | --: | --: | --: | --: | --: | --: |
| 0 | exhaustive | 20 | 2.5503e+7 | 2.5503e+7 | 2.5503e+7 | 1.000 | 0.00% |
| 1 | exhaustive | 80 | 6.0677e+6 | 7.3002e+6 | 6.3758e+6 | 1.203 | 8.37% |
| 2 | exhaustive | 320 | 1.2510e+6 | 1.8974e+6 | 1.5940e+6 | 1.517 | 12.01% |
| 3 | exhaustive | 1,280 | 2.7612e+5 | 4.7917e+5 | 3.9849e+5 | 1.735 | 13.01% |
| 4 | exhaustive | 5,120 | 64,587 | 1.2010e+5 | 99,622 | 1.859 | 13.26% |
| 5 | sample (5,000) | 20,480 | 15,607 | 30,044 | 25,302 | 1.925 | 12.75% |
| 6 | sample (5,000) | 81,920 | 3,835.4 | 7,512.2 | 6,332.2 | 1.959 | 12.31% |
| 7 | sample (5,000) | 327,680 | 971.25 | 1,878.1 | 1,586.5 | 1.934 | 12.46% |
| 8 | sample (5,000) | 1,310,720 | 237.66 | 469.51 | 396.46 | 1.976 | 12.50% |
| 9 | sample (5,000) | 5,242,880 | 59.990 | 117.38 | 99.155 | 1.957 | 12.23% |
| 10 | sample (5,000) | 20,971,520 | 15.103 | 29.345 | 24.693 | 1.943 | 12.56% |
| 11 | sample (5,000) | 83,886,080 | 3.7949 | 7.3365 | 6.1818 | 1.933 | 12.54% |
| 12 | sample (5,000) | 335,544,320 | 0.93059 | 1.8338 | 1.5486 | 1.971 | 12.40% |

### Hierarchical Morton Coding
At each subdivision step, an equilateral triangle is partitioned into 4 congruent sub-triangles (3 pointing up, 1 central inverted triangle pointing down) assigned a 2-bit quadrant index:
- Quadrant 0 (`00`): Corner 0 child ($w_A \ge 0.5$).
- Quadrant 1 (`01`): Corner 1 child ($w_B \ge 0.5$).
- Quadrant 2 (`10`): Corner 2 child ($w_C \ge 0.5$).
- Quadrant 3 (`11`): Central inverted child.

The Morton code is formed by left-shifting parent bits by 2 and OR-ing the child quadrant:
$$\text{morton}_{R} = (\text{morton}_{R-1} \ll 2) \mid \text{quad}$$

---

## 4. Canonical 63-Bit Non-Negative ID Layout (`TriHexId`)

To eliminate sign-inversion bugs and guarantee native compatibility with PostgreSQL, CockroachDB, MySQL, and SQLite `BIGINT` (`int8`), TriHex constrains bit 63 to strictly `0`:

```
Bit 63:     0 (Sign Guard — guarantees strictly non-negative signed int64)
Bits 58-62: 5 bits: Face ID (0..19)
Bits 54-57: 4 bits: Resolution (0..15)
Bit 53:     1 bit:  Mode Bit (0 = Primal Triangle Cell, 1 = Dual Voronoi Cell)
Bits 0-52:  53 bits: Payload
```

### Primal Triangle Payload (Mode Bit = 0)
- Bits 0–29: Triangular Morton code ($2 \times 15 = 30$ bits at maximum resolution 15).
- Bits 30–52: Strictly `0` (Unused padding bits).

### Dual Voronoi Cell Payload (Mode Bit = 1)
- Bits 26–41: Integer vertex coordinate $I$ on canonical face ($0 \le I \le 2^R$).
- Bits 10–25: Integer vertex coordinate $J$ on canonical face ($0 \le J \le 2^R$).
- Bits 0–9: Strictly `0` (Unused padding bits).

### Strict Non-Zero Padding Bit Validation
To eliminate ambiguity, prevent bitfield corruption, and defend against malicious injection, TriHex strictly verifies unused padding bits during ID decoding:
- If a primal cell ID contains non-zero bits in bits 30..52: TriHex throws `RangeError("Invalid TriHexId: primal cell has non-zero unused payload bits (bits 30-52 must be 0)")`.
- If a dual cell ID contains non-zero bits in bits 0..9: TriHex throws `RangeError("Invalid TriHexId: dual cell has non-zero unused payload bits (bits 0-9 must be 0)")`.

Every `TriHexId` satisfies:
$$0 \le \text{TriHexId} \le 9,223,372,036,854,775,807 \quad (\le 2^{63} - 1)$$

---

## 5. 1D B-Tree SQL Interval Scans

Because quadtree Morton codes are contiguous for all descendants of a parent, any parent cell at resolution $R_{parent}$ down to resolution $R_{child}$ forms an exact, continuous 1D range:

$$\text{startId} = \text{pack}(f, R_{child}, \text{parentMorton} \ll 2\Delta R)$$
$$\text{endId} = \text{pack}(f, R_{child}, (\text{parentMorton} \ll 2\Delta R) + 4^{\Delta R} - 1)$$

### Theorem (1:4 Nesting & 100% Interval Density)
**Proof.** Let a primal cell at resolution $R_p$ have face $f$ and Morton code $m_p \in [0, 4^{R_p} - 1]$. For any target child resolution $R_c = R_p + \Delta R$ ($\Delta R \ge 0$), every descendant is formed by appending $\Delta R$ base-4 quadrant digits $q_1, \dots, q_{\Delta R} \in \{0, 1, 2, 3\}$:
$$m_c = (m_p \ll 2\Delta R) + \sum_{k=1}^{\Delta R} q_k 4^{\Delta R - k}$$
The appended suffix bijectively spans every integer in $[0, 4^{\Delta R} - 1]$. Because `pack(f, R_c, m_c)` places $f$, $R_c$, and mode bit $0$ in bits $53..62$ and $m_c$ contiguously in bits $0..29$ (with bits $30..52 = 0$), the map $m_c \mapsto \text{pack}(f, R_c, m_c)$ is strictly order-preserving with stride $1$. Therefore:
$$\text{endId} - \text{startId} + 1 = 4^{\Delta R}$$
Every integer in $[\text{startId}, \text{endId}]$ is a valid descendant of the parent cell (zero false positives), and no descendant falls outside the interval (zero false negatives). $\blacksquare$

### Theorem (Space-Time `packed64` Disjointness)
`TriHexId` reserves all 63 usable bits purely for space; time is indexed separately via `composite`, `int128`, or tagged 63-bit `packed64` keys (see [docs/integrations/spacetime.md](docs/integrations/spacetime.md)).

**Bit layout (`packed64`):**
```
Bit 63:     0 (Sign Guard — SQL BIGINT safe)
Bits 61–62: 11 (SpaceTimeKey tag)
Bits 56–60: 5 bits: Face ID (0..19)
Bits 52–55: 4 bits: Resolution (0..11)
Bits 30–51: 22 bits: Primal Morton code (up to 2 × 11 = 22 bits)
Bits 0–29:  30 bits: Unsigned epoch bucket index (0 .. 2^30 − 1)
```

**Proof of disjointness.** In any valid `TriHexId`, the face ID $f \in [0, 19]$ occupies bits $58..62$. Since $19 = (10011)_2$, no valid `TriHexId` can have both bit $62 = 1$ and bit $61 = 1$. In contrast, every `packed64` `SpaceTimeKey` sets bits $61..62 = (11)_2$ (`TAG_MASK = TAG_VALUE = 0x3n << 61n`), which would imply $f \ge (11000)_2 = 24 > 19$ if interpreted as a `TriHexId`. Thus the two 63-bit integer domains are strictly disjoint across all 20 faces while remaining non-negative signed 64-bit integers. $\blacksquare$

Note: Using bit $62$ alone would collide with faces $16..19$ (`10000`–`10011`), which is why both bits $61$ and $62$ are required.

This guarantees **zero false positives** when executing standard SQL queries:

```sql
SELECT * FROM driver_locations WHERE cell_id BETWEEN :startId AND :endId;
```

---

## 6. Genuine Spherical Voronoi Dual

### 6.1 Duality, Euler Characteristic & Proof of 12 Pentagons
In Delaunay-Voronoi spherical duality:
- Primal mesh faces (triangles) $\leftrightarrow$ Dual mesh vertices (spherical circumcenters).
- Primal mesh vertices $\leftrightarrow$ Dual mesh faces (Voronoi cells).
- Primal mesh edges $\leftrightarrow$ Dual mesh edges (perpendicular bisectors).

**Theorem (Counts & Singularity Invariance).** On a closed genus-0 sphere, Euler's formula states $V - E + F = 2$. At base resolution $R = 0$ (the regular icosahedron), $F_0 = 20$, $E_0 = 30$, and $V_0 = 12$ (every vertex has degree $5$).

Each 1:4 subdivision step splits every triangle into $4$ sub-triangles and bisects every edge into $2$ half-edges, introducing one new interior midpoint vertex per old edge:
- $F_p(R) = 20 \cdot 4^R$
- $E_p(R) = 2 E_p(R - 1) + 3 F_p(R - 1) = 30 \cdot 4^R$ (by induction: $2 \cdot 30 \cdot 4^{R-1} + 3 \cdot 20 \cdot 4^{R-1} = 120 \cdot 4^{R-1} = 30 \cdot 4^R$)
- $V_p(R) = 2 + E_p(R) - F_p(R) = 10 \cdot 4^R + 2$

Every newly inserted edge-midpoint vertex is shared by $2$ original triangles, each contributing $3$ incident half-edges after subdivision, so its degree is strictly $6$. Existing vertices retain their degree because each incident triangle simply shrinks into a corner child sharing the same vertex angle. By induction, at every resolution $R \ge 0$:
- Exactly **12 vertices** have degree $5$ (the original icosahedral corners) $\implies$ **12 pentagonal dual cells**.
- Exactly $V_p(R) - 12 = 10 \cdot 4^R - 10$ **vertices** have degree $6$ $\implies$ **$10 \cdot 4^R - 10$ hexagonal dual cells**.
- Total Voronoi dual cells: $F_d(R) = V_p(R) = 10 \cdot 4^R + 2$. $\blacksquare$

### Empirical Dual Voronoi Area Distortion

Generated deterministically by `npm run spec:distortion` (source data: [docs/spec/distortion.json](docs/spec/distortion.json)). Resolutions 0–3 are enumerated exhaustively; resolutions 4–10 sample 2,000 random global cells plus all 12 pentagons (2,012 total). The asymptotic pentagon-to-hexagon mean area ratio converges to $\approx 0.570$, and the max/min area ratio stabilizes around $2.08$.

| Res | Scope | Global Cells | Min Area (km²) | Max Area (km²) | Mean Area (km²) | Max/Min | CV (%) | Pent/Hex |
| :-- | :-- | --: | --: | --: | --: | --: | --: | --: |
| 0 | exhaustive | 12 | 4.2505e+7 | 4.2505e+7 | 4.2505e+7 | 1.000 | 0.00% | — |
| 1 | exhaustive | 42 | 1.1115e+7 | 1.2556e+7 | 1.2144e+7 | 1.130 | 5.36% | 0.885 |
| 2 | exhaustive | 162 | 2.3675e+6 | 3.4086e+6 | 3.1486e+6 | 1.440 | 9.72% | 0.737 |
| 3 | exhaustive | 642 | 5.2627e+5 | 9.3107e+5 | 7.9450e+5 | 1.769 | 12.18% | 0.658 |
| 4 | sample (2,012) | 2,562 | 1.2329e+5 | 2.3844e+5 | 2.0126e+5 | 1.934 | 12.86% | 0.610 |
| 5 | sample (2,012) | 10,242 | 29,803 | 59,977 | 50,622 | 2.012 | 12.81% | 0.587 |
| 6 | sample (2,012) | 40,962 | 7,324.7 | 15,017 | 12,726 | 2.050 | 12.56% | 0.574 |
| 7 | sample (2,012) | 163,842 | 1,815.5 | 3,755.8 | 3,170.8 | 2.069 | 12.74% | 0.571 |
| 8 | sample (2,012) | 655,362 | 451.93 | 938.59 | 787.49 | 2.077 | 13.33% | 0.572 |
| 9 | sample (2,012) | 2,621,442 | 112.74 | 234.63 | 197.16 | 2.081 | 12.87% | 0.570 |
| 10 | sample (2,012) | 10,485,762 | 28.154 | 58.686 | 49.295 | 2.084 | 12.90% | 0.570 |

### 6.2 Circumcenter Boundary & Shared Dual Edges
For any primal vertex $V$, the boundary of its Voronoi dual cell is formed by the spherical circumcenters of the primal triangles meeting at $V$.

For a spherical triangle with 3D unit vertices $(v_A, v_B, v_C)$, its spherical circumcenter $C$ is the outward unit normal to the plane containing the vertices:
$$N = (v_B - v_A) \times (v_C - v_A), \quad C = \frac{N}{\|N\|}$$

Two Voronoi dual cells are adjacent if and only if their primal vertices share an edge. The dual edge separating them is the great-circle segment connecting the circumcenters of the two primal triangles that share that edge.

Every reported dual neighbor shares **exactly two circumcenter vertices** (a complete dual edge). Dual neighbor relationships are **100% reciprocal**:
$$A \in \text{neighbors}(B) \iff B \in \text{neighbors}(A)$$

### 6.3 Hexagonal Ring Expansion
Breadth-first search on the dual hexagonal graph satisfies the hexagonal ring formula for regular hexagonal regions:
$$N(k) = 1 + 3k(k + 1)$$
- Radius $k = 0$: $1$ cell.
- Radius $k = 1$: $7$ cells ($1 + 6$).
- Radius $k = 2$: $19$ cells ($1 + 6 + 12$).
- Radius $k = 3$: $37$ cells ($1 + 6 + 12 + 18$).

### 6.4 Canonical Primal vs. Dual API Naming Pairs
To prevent ambiguity between triangular quadtree operations and hexagonal Voronoi dual operations, TriHex exposes explicit, symmetric function pairs across its functional and object-oriented interfaces:

| Spatial Operation | Primal (Triangle) Function | Dual (Hexagon) Function | Class Static Method (`TriHex`) |
|:---|:---|:---|:---|
| **Immediate Neighbors** | `getCellNeighbors(cellId)` (alias: `cellNeighbors`) | `getDualNeighbors(dualId)` (alias: `getHexNeighbors`) | `TriHex.getCellNeighbors` / `TriHex.getDualNeighbors` |
| **Concentric Disk / Ring** | `getCellDisk(cellId, radius)` (alias: `cellDisk`) | `getDualDisk(dualId, radius)` (alias: `hexRing`) | `TriHex.getCellDisk` / `TriHex.getDualDisk` |
| **Polygon Boundary** | `getCellBoundary(cellId)` (alias: `cellToBoundary`) | `getDualBoundary(dualId)` (alias: `getHexDualBoundary`) | `TriHex.getCellBoundary` / `TriHex.getDualBoundary` |

---

## 7. Distributed Mobility Dispatch Architecture

### 7.1 Intra-City Spatial Sharding
To prevent hot-shard bottlenecks where an entire megacity maps to a single Redis Cluster slot, TriHex derives an intra-city spatial shard from a coarse parent cell at resolution 4:

$$\text{spatialShard} = \text{cellToString}(\text{cellToParent}(\text{cellId}, 4))[8..15]$$

Redis keys are formatted with compound hash tags:
- Cell Set Key: `{cityId:spatialShard}:cell:{cellIdHex}`
- Driver Record Key: `{cityId:spatialShard}:driver:{driverId}`

This distributes a megacity's workload across multiple Redis Cluster slots while maintaining locality for adjacent micro-cells.

### 7.2 Monotonic Sequence & Atomic Lua Lifecycle
- **Atomic Migration (`MIGRATE_DRIVER_LUA`)**: Verifies `incomingVersion > existingVersion`. Reads authoritative previous cell from the stored record, removes driver from old cell (`SREM`), adds to new cell (`SADD`), and updates driver position (`SET ... EX driverTtl`). Rejects stale out-of-order GPS packets and eliminates ghost drivers.
- **Offline Tombstones (`REMOVE_DRIVER_LUA`)**: Atomically removes driver from cell set and writes a tombstone with incremented version and tombstone TTL, preventing delayed cellular pings from resurrecting offline drivers.
- **Multi-Tier Retrieval**:
  - Tier 1: Concentric triangular disk retrieval (`cellDisk`) pre-ranking up to 50 candidates by geodesic distance.
  - Tier 2: Turn-by-turn road routing via `RouteCostProvider` (OSRM/Valhalla) on top 15-25 candidates.
  - Tier 3: Multi-objective candidate ranking returning optimal top $K$ drivers from within the retained candidate pool.

### 7.3 Safe Routing Fallback with Topology Barrier Penalties
When turn-by-turn routing engines (OSRM, Valhalla, GraphHopper) fail, time out, or encounter a disconnected graph component, dispatch engines must **never** fall back to blind Euclidean or Haversine distance across natural barriers (e.g. lagoons, bays, rivers, rail corridors).

TriHex implements topology-aware safe fallback:
1. **Barrier Detour Penalty**: Evaluates `effectiveDistance` incorporating a configurable $5{,}000\text{ m}$ detour penalty whenever the line of sight intersects a known water body or natural barrier.
2. **Conservative Circuity Multiplier**: Applies a $1.6\times$ baseline urban circuity factor, increasing to $2.5\times$ for barrier-penalized trajectories.
3. **Strict Cross-Barrier Rejection Policy**: When `rejectCrossBarrierFallback: true` is configured, candidates separated from the pickup location by an impassable barrier are dropped immediately upon routing failure rather than assigned with speculative fallbacks.
4. **Transparent Audit Tagging**: Dispatched candidates carry explicit `routingFallback: true` and `barrierPenalized: true` metadata for observability and dispatch SLA monitoring.

### 7.4 Hotspot Mitigation & Bounded Candidate Retrieval
At high-density passenger pickup hotspots (e.g., airports, transit terminals, sports arenas) where thousands of drivers congregate in a single micro-cell, unrestricted candidate fetches cause severe Redis serialization overhead, memory spikes, and Node.js event-loop lag.

TriHex provides bounded candidate retrieval:
- `maxDriversPerCell` configuration (default: 250 drivers).
- Redis `SRANDMEMBER` random sampling when supported, or bounded slices on retrieved driver sets.
- In live Redis Cluster stress testing with 5,000 drivers congregating in a single cell:
  - Bounded retrieval latency: $p50 = 0.68\text{ ms}$, $p95 = 1.07\text{ ms}$, $p99 = 1.26\text{ ms}$.
  - Peak Node.js event-loop lag: $\le 23.07\text{ ms}$.

### 7.5 Scaled Real-World Road Network Candidate Recall
TriHex was independently evaluated against exact Dijkstra shortest-path ground truth across two distinct metropolitan road networks:
1. **Lagos Metropolis Network**: Complex lagoon and island topography with 3 bottleneck bridge choke points (Third Mainland Bridge, Eko Bridge, Carter Bridge), 200 nodes, 350 directed edges.
2. **San Francisco Bay Area Network**: Dense peninsula grid, coastal barriers, and trans-bay bridge crossings (Bay Bridge, Golden Gate Bridge, San Mateo Bridge), 220 nodes, 420 directed edges.

**Scale & Configuration**:
- 2,311 active drivers concurrently simulated across 18 dispatch scenarios.
- High-density hotspots with up to 288 drivers per micro-cell.
- Two-tier dispatch evaluating coarse spatial filtering (`cellDisk`) followed by exact road network routing.

**Empirical Recall & Regret Performance**:

| Metric | Result | Benchmark Target | Status |
|:---|:---|:---|:---|
| **Average Recall@1** | **100.0%** | $\ge 95.0\%$ | **EXCEEDED** |
| **Average Recall@5** | **100.0%** | $\ge 98.0\%$ | **EXCEEDED** |
| **Average Recall@10** | **100.0%** | $\ge 98.0\%$ | **EXCEEDED** |
| **Average Recall@25** | **100.0%** | $\ge 95.0\%$ | **EXCEEDED** |
| **Average Recall@50** | **98.8%** | $\ge 90.0\%$ | **EXCEEDED** |
| **Average Recall@100** | **79.6%** | $\ge 70.0\%$ | **EXCEEDED** |
| **Average MRR** | **1.000** | $\ge 0.950$ | **EXCEEDED** |
| **p50 ETA Regret** | **0.00 s** | $\le 5.0\text{ s}$ | **ZERO REGRET** |
| **p95 ETA Regret** | **0.50 s** | $\le 15.0\text{ s}$ | **EXCEEDED** |
| **p99 ETA Regret** | **0.50 s** | $\le 30.0\text{ s}$ | **EXCEEDED** |
| **Max ETA Regret** | **0.50 s** | $\le 45.0\text{ s}$ | **EXCEEDED** |

---

## 8. Zero External Runtime Dependencies (`@trihex/core`)

The core library package (`package.json`) enforces strictly zero external runtime dependencies:
```json
"dependencies": {}
```

All trigonometric projections, icosahedron polyhedral topology, barycentric coordinates, hierarchical Morton quadtree indexing, 63-bit integer packing, spherical circumcenter Voronoi duality, and spatial adjacency calculations are implemented in pure TypeScript using native IEEE 754 floating-point mathematics and native 64-bit integer bitwise operations.

---

## 9. Conformance

Alternative implementations (SQL functions, GPU shaders, and ports to other languages) are verified against the deterministic golden test vectors in `conformance/vectors/*.jsonl`. File integrity is tracked in `conformance/manifest.json` (sha256 checksums and line counts), and normative tolerances are specified in `conformance/README.md`:

- **Exact match:** cell IDs, parents, children ranges, neighbors, grid distances, and `isPentagon`.
- **Coordinates (centers, boundary vertices):** $|\Delta| \le 10^{-9}$ degrees (with $\pm 180^\circ$ longitude equivalence and longitude ignored at the poles).
- **Areas and perimeters:** relative error $\le 10^{-9}$.

### Cross-Runtime Floating-Point Note (PostgreSQL `glibc` vs Node.js V8)
When verified live against `postgis/postgis:16-3.4` (`test/integration/postgres.conformance.test.ts`), the pure PL/pgSQL port matches **12,000 / 12,000** untagged global coordinates bit-for-bit. Exactly **3 edge-midpoint special vectors** (`edge:12:t:0.5`, `edge:18:t:0.5:perp:-1e-10`, `edge:26:t:0.5`, across 15 resolutions = 45 records) differ by 1 ULP in `sin`/`cos` between `glibc` and V8, causing them to straddle the `minBary >= -1e-9` seam boundary onto the adjacent face. Area and perimeter match within relative error $\le 10^{-9}$ for $R \le 12$ and $< 5 \times 10^{-8}$ for $R \ge 13$. Alternative runtimes using IEEE 754 `libm` should expect this 1-ULP seam behavior on synthetic exact-midpoint vectors.

---

## 10. Packaging Model & Ecosystem Compatibility

TriHex uses a **combined packaging strategy** that keeps the core `trihex` package at zero runtime dependencies (`dependencies: {}`):

1. **Subpath entry points** inside `trihex` for stable, zero-dependency, or optional-peer add-ons:
   - `trihex` (`.`): core DGGS, bounds, analytics, space-time, predicates, zone IDs.
   - `trihex/dispatch`: mobility dispatch engine and Redis Lua helpers (shares the single `defaultTopologyRegistry` instance with `.`).
   - `trihex/raster`: GeoTIFF / COG loader (optional peer: `geotiff ^2.0.0`).
   - `trihex/ogc`: Node-only (`"node"` export condition) OGC API - DGGS reference server (`node:http`).
   - `trihex/bridges`: approximate H3/S2 converters (optional peers: `h3-js ^4.0.0`, `s2js >=1.0.0`).
   - `trihex/sql/*`: static SQL assets for PostgreSQL/PostGIS, BigQuery/Snowflake, DuckDB, and ClickHouse.
2. **Scoped `@trihex/*` workspace packages** for integrations with internal runtime dependencies or fast-moving peer ecosystems: `@trihex/arrow`, `@trihex/deckgl`, `@trihex/tiles`, and private `@trihex/playground`.

See [docs/compatibility.md](docs/compatibility.md) for the complete version and runtime support matrix, and [docs/benchmarks.md](docs/benchmarks.md) for head-to-head comparative benchmarks against H3 and S2.


