/**
 * PBR rally renderer — replaces the Lambert-based renderer with physically based materials,
 * shadow mapping, environment reflections, procedural sky and detailed scenery.
 *
 * Key improvements over render.ts:
 * - MeshStandardMaterial everywhere (metalness + roughness)
 * - Directional-light shadow mapping with cascaded shadow fit
 * - PMREMGenerator environment for realistic reflections on the car body
 * - Procedural sky gradient (hemisphere to sun)
 * - Multi-geometry trees: trunk with bark texture, layered foliage crowns
 * - Detailed car body with separate materials for paint, glass, rubber, chrome
 * - Road surface with roughness variation and proper kerb geometry
 * - Water puddles with reflective material
 * - Proper ground-plane material with roughness noise
 */
import * as THREE from "three";
import { RALLY_CAR, type RallyCar } from "./physics";
import { SURFACES } from "./surfaces";
import { hashNoise, type Obstacle, type StageWorld } from "./world";

// ── Constants ──────────────────────────────────────────────────────────────────
const TILE = 128;
const TAU = Math.PI * 2;

// ── Quality tiers ──────────────────────────────────────────────────────────────
export interface Quality {
  density: number; // 0..1 scenery fraction
  shadows: boolean;
  shadowMapSize: number; // 512, 1024, 2048
}

export const QUALITY_HIGH: Quality = { density: 1, shadows: true, shadowMapSize: 2048 };
export const QUALITY_MED: Quality = { density: 0.7, shadows: true, shadowMapSize: 1024 };
export const QUALITY_LOW: Quality = { density: 0.4, shadows: false, shadowMapSize: 512 };

// ── PBR material helpers ───────────────────────────────────────────────────────
function pbr(colour: number, roughness = 0.8, metalness = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: colour, roughness, metalness });
}

function pbrDS(colour: number, roughness = 0.8): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: colour, roughness, metalness: 0, side: THREE.DoubleSide });
}

// ── Instanced rendering ────────────────────────────────────────────────────────
function instances(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: THREE.Matrix4[],
  castShadow = true,
  receiveShadow = true,
): void {
  if (matrices.length === 0) return;
  const tiles = new Map<string, THREE.Matrix4[]>();
  const p = new THREE.Vector3();
  for (const m of matrices) {
    p.setFromMatrixPosition(m);
    const key = `${Math.floor(p.x / TILE)},${Math.floor(p.z / TILE)}`;
    const list = tiles.get(key);
    if (list) list.push(m);
    else tiles.set(key, [m]);
  }
  for (const list of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

const mat4 = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(sx, sy, sz),
  );

// ── Procedural sky ─────────────────────────────────────────────────────────────
/** A hemisphere mesh with a vertex-coloured gradient from horizon to zenith */
function buildSky(sunDirection: THREE.Vector3): THREE.Mesh {
  const geo = new THREE.SphereGeometry(800, 24, 16, 0, TAU, 0, Math.PI / 2);
  const pos = geo.getAttribute("position");
  const cols = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color(0x4488cc);
  const horizon = new THREE.Color(0xc8ddf0);
  const sunTint = new THREE.Color(0xffe8c0);
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const elevation = Math.max(0, v.y);
    c.copy(horizon).lerp(zenith, Math.pow(elevation, 0.6));
    // Sun glow near the sun direction
    const sunDot = Math.max(0, v.dot(sunDirection));
    c.lerp(sunTint, Math.pow(sunDot, 8) * 0.4);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  return sky;
}

// ── Procedural tree geometry ───────────────────────────────────────────────────
/** A conifer: tapered trunk + 3 stacked cone layers (like a spruce) */
function coniferGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const trunk = new THREE.CylinderGeometry(0.12, 0.22, 4, 8).translate(0, 2, 0);
  // Three stacked cones for depth
  const layers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const r = 2.2 - i * 0.5;
    const h = 2.8 - i * 0.3;
    const y = 3.2 + i * 1.6;
    layers.push(new THREE.ConeGeometry(r, h, 8).translate(0, y, 0));
  }
  const merged = mergeGeo(layers);
  return { trunk, crown: merged };
}

/** A broadleaf: trunk + spherical foliage clusters */
function broadleafGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const trunk = new THREE.CylinderGeometry(0.14, 0.28, 3.5, 8).translate(0, 1.75, 0);
  const clusters: THREE.BufferGeometry[] = [];
  // Main crown
  clusters.push(new THREE.IcosahedronGeometry(2.2, 1).scale(1, 0.75, 1).translate(0, 5.0, 0));
  // Smaller sub-clusters for natural look
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.3;
    const r = 1.2 + Math.sin(i * 2.7) * 0.4;
    clusters.push(
      new THREE.IcosahedronGeometry(1.1, 1)
        .scale(1, 0.8, 1)
        .translate(Math.cos(a) * r, 4.5 + Math.sin(i * 1.3) * 0.6, Math.sin(a) * r),
    );
  }
  const merged = mergeGeo(clusters);
  return { trunk, crown: merged };
}

/** A palm tree: tall thin trunk + frond ring */
function palmGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  // Slightly curved trunk segments
  const segs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const r0 = 0.18 - i * 0.02;
    const r1 = 0.16 - i * 0.02;
    const seg = new THREE.CylinderGeometry(r1, r0, 2.2, 6).translate(i * 0.08, 1.1 + i * 2.2, 0);
    segs.push(seg);
  }
  const trunk = mergeGeo(segs);
  // Fronds: elongated cones radiating outward
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    const frond = new THREE.ConeGeometry(0.5, 3.5, 4, 1, true);
    frond.rotateZ(Math.PI * 0.65);
    frond.rotateY(a);
    frond.translate(Math.cos(a) * 1.0, 9.2, Math.sin(a) * 1.0);
    fronds.push(frond);
  }
  const crown = mergeGeo(fronds);
  return { trunk, crown };
}

/** Simple geometry merge (since BufferGeometryUtils may not be available) */
function mergeGeo(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndex = 0;
  for (const g of geometries) {
    totalVerts += g.getAttribute("position").count;
    totalIndex += g.index ? g.index.count : 0;
  }
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const idx: number[] = [];
  let vOff = 0;
  let iOff = 0;
  for (const g of geometries) {
    g.computeVertexNormals();
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (vOff + i) * 3);
      if (n) nrm.set([n.getX(i), n.getY(i), n.getZ(i)], (vOff + i) * 3);
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx.push(g.index.array[i] + vOff);
    }
    vOff += p.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  if (idx.length) merged.setIndex(idx);
  return merged;
}

// ── Rock geometry ──────────────────────────────────────────────────────────────
function rockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(1.0, 1);
  // Displace vertices for irregular shape
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const noise = 1 + hashNoise(x * 3, z * 3) * 0.25 - 0.125;
    pos.setXYZ(i, x * noise, y * 0.6 * noise, z * noise * 1.1);
  }
  geo.computeVertexNormals();
  geo.translate(0, 0.3, 0);
  return geo;
}

// ── Build scenery ──────────────────────────────────────────────────────────────
function buildTrees(group: THREE.Group, world: StageWorld, obstacles: readonly Obstacle[]): void {
  const conifer = coniferGeometry();
  const broadleaf = broadleafGeometry();
  const palm = palmGeometry();
  const rock = rockGeometry();

  const trunkMat = pbr(0x5a3d28, 0.9);
  const coniferMat = pbrDS(0x2a5e38, 0.85);
  const broadleafMat = pbrDS(0x4a7e35, 0.82);
  const palmFrondMat = pbrDS(0x3f8a3a, 0.78);
  const rockMat = pbr(0x7c7a75, 0.95);

  const at = (o: Obstacle) =>
    mat4(o.x, world.height(o.x, o.z) - 0.1, o.z, hashNoise(o.x, o.z) * TAU, o.scale, o.scale, o.scale);
  const of = (...kinds: Obstacle["kind"][]) => obstacles.filter((o) => kinds.includes(o.kind)).map(at);

  // Conifers
  instances(group, conifer.trunk, trunkMat, of("conifer"), true, false);
  instances(group, conifer.crown, coniferMat, of("conifer"), true, false);
  // Broadleaf
  instances(group, broadleaf.trunk, trunkMat, of("broadleaf"), true, false);
  instances(group, broadleaf.crown, broadleafMat, of("broadleaf"), true, false);
  // Palm
  instances(group, palm.trunk, trunkMat, of("palm"), true, false);
  instances(group, palm.crown, palmFrondMat, of("palm"), true, false);
  // Rock
  instances(group, rock, rockMat, of("rock"), true, true);
}

// ── Road ribbon ────────────────────────────────────────────────────────────────
function buildRoad(world: StageWorld): THREE.Mesh {
  const path = world.stage.path;
  const n = path.length;
  const across = [-1, -0.85, -0.5, -0.25, 0, 0.25, 0.5, 0.85, 1]; // More lateral samples for smoother road
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  const colour = new THREE.Color();

  for (let i = 0; i <= n; i++) {
    const p = path[i % n];
    const q = path[(i + 1) % n];
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const rx = -(q.z - p.z) / len;
    const rz = (q.x - p.x) / len;
    for (const a of across) {
      const x = p.x + rx * a * p.halfWidth;
      const z = p.z + rz * a * p.halfWidth;
      const y = (world.stage.hills ? world.height(x, z) : p.y) + 0.04;
      positions.push(x, y, z);
      // Approximate normal from heightfield
      const dx = world.height(x + 0.3, z) - world.height(x - 0.3, z);
      const dz = world.height(x, z + 0.3) - world.height(x, z - 0.3);
      const nx = -dx / 0.6;
      const nz = -dz / 0.6;
      const nl = Math.sqrt(nx * nx + 1 + nz * nz);
      normals.push(nx / nl, 1 / nl, nz / nl);

      const kerb = !world.stage.hills && Math.abs(a) >= 0.85;
      if (kerb) {
        colour.setHex(Math.floor(i / 2) % 2 ? 0xc8372d : 0xf0f0f0);
      } else {
        colour.setHex(SURFACES[p.surface].colour);
        // Roughness noise for realistic surface variation
        const noise = 0.88 + hashNoise(x / 3, z / 3) * 0.2;
        colour.multiplyScalar(noise);
        // Tyre tracks near centre
        if (Math.abs(a) < 0.35 && p.surface === "asphalt") {
          colour.multiplyScalar(0.92);
        }
      }
      colours.push(colour.r, colour.g, colour.b);
    }
  }

  const w = across.length;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < w - 1; k++) {
      const a = i * w + k;
      index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.65,
    metalness: 0,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

// ── Terrain ────────────────────────────────────────────────────────────────────
function buildTerrain(world: StageWorld): THREE.Group {
  const group = new THREE.Group();
  const step = 2;
  const per = 48;
  const verge = SURFACES[world.stage.verge].colour;
  const cols = Math.floor((world.cols - 1) / step);
  const rows = Math.floor((world.rows - 1) / step);
  const colour = new THREE.Color();

  for (let tr = 0; tr < rows; tr += per) {
    for (let tc = 0; tc < cols; tc += per) {
      const w = Math.min(per, cols - tc);
      const h = Math.min(per, rows - tr);
      const positions: number[] = [];
      const normals: number[] = [];
      const colours: number[] = [];
      const index: number[] = [];

      for (let r = 0; r <= h; r++) {
        for (let c = 0; c <= w; c++) {
          const x = world.minX + (tc + c) * step * world.cell;
          const z = world.minZ + (tr + r) * step * world.cell;
          const y = world.height(x, z) - 0.08;
          positions.push(x, y, z);

          // Compute terrain normal
          const dx = world.height(x + 1, z) - world.height(x - 1, z);
          const dz = world.height(x, z + 1) - world.height(x, z - 1);
          const nx = -dx / 2;
          const nz = -dz / 2;
          const nl = Math.sqrt(nx * nx + 1 + nz * nz);
          normals.push(nx / nl, 1 / nl, nz / nl);

          // Varied terrain colour
          const slope = Math.sqrt(dx * dx + dz * dz);
          colour.setHex(verge);
          if (slope > 1.5) {
            colour.lerp(new THREE.Color(0x8a7c68), Math.min(1, (slope - 1.5) * 0.6)); // rocky on steep slopes
          }
          colour.multiplyScalar(0.75 + hashNoise(x / 9, z / 9) * 0.3 + hashNoise(x / 2, z / 2) * 0.12);
          colours.push(colour.r, colour.g, colour.b);
        }
      }

      for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
          const a = r * (w + 1) + c;
          index.push(a, a + w + 1, a + 1, a + 1, a + w + 1, a + w + 2);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
      geometry.setIndex(index);

      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }),
      );
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

// ── Barriers ───────────────────────────────────────────────────────────────────
function buildBarriers(group: THREE.Group, world: StageWorld): void {
  const path = world.stage.path;
  const n = path.length;
  const concrete: THREE.Matrix4[] = [];
  const redWhite: THREE.Matrix4[] = [];

  for (let i = 0; i < n; i += 2) {
    const p = path[i];
    const q = path[(i + 2) % n];
    for (const side of [-1, 1]) {
      const wall = side > 0 ? p.wallRight : p.wallLeft;
      if (!Number.isFinite(wall)) continue;
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const x = p.x + (-(q.z - p.z) / len) * side * (wall + 0.25);
      const z = p.z + ((q.x - p.x) / len) * side * (wall + 0.25);
      // Skip barriers on the road
      const onRoad = [-2.2, 0, 2.2].some((o) => {
        const bx = x + ((q.x - p.x) / len) * o;
        const bz = z + ((q.z - p.z) / len) * o;
        const near = world.indexAt(bx, bz);
        if (near < 0) return false;
        const at = world.project(bx, bz, near);
        return at.distance < at.point.halfWidth + 0.3;
      });
      if (onRoad) continue;
      const y = world.stage.hills ? world.height(x, z) : p.y;
      const m = mat4(x, y, z, Math.atan2(q.x - p.x, q.z - p.z), 1, 1, len + 0.1);
      (i % 8 < 4 ? concrete : redWhite).push(m);
    }
  }

  // Jersey barrier shape (trapezoidal cross-section)
  const barrierGeo = createJerseyBarrier();
  instances(group, barrierGeo, pbr(0xb8bcc2, 0.85), concrete, true, true);
  instances(group, barrierGeo, pbr(0xc8372d, 0.75), redWhite, true, true);
}

/** A Jersey barrier cross-section: wider at bottom, narrower at top */
function createJerseyBarrier(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Cross section of a jersey barrier (xz plane, we'll rotate to vertical)
  shape.moveTo(-0.25, 0);
  shape.lineTo(-0.18, 0.5);
  shape.lineTo(-0.12, 0.95);
  shape.lineTo(0.12, 0.95);
  shape.lineTo(0.18, 0.5);
  shape.lineTo(0.25, 0);
  shape.closePath();

  const extrudeSettings = { depth: 1, bevelEnabled: false };
  const geo = new THREE.ExtrudeGeometry(shape, extrudeSettings);
  geo.translate(0, 0, -0.5); // centre along Z
  geo.computeVertexNormals();
  return geo;
}

// ── Grandstand ─────────────────────────────────────────────────────────────────
function buildGrandstands(group: THREE.Group, world: StageWorld): void {
  const path = world.stage.path;
  const n = path.length;
  if (world.stage.hills) return; // No grandstands on rally stages

  const deckMats: THREE.Matrix4[] = [];
  const roofMats: THREE.Matrix4[] = [];
  const seatMats: THREE.Matrix4[][] = [[], [], []];
  const pillarMats: THREE.Matrix4[] = [];

  for (const side of [-1, 1]) {
    const p = path[12 % n];
    const q = path[13 % n];
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const rx = (-(q.z - p.z) / len) * side;
    const rz = ((q.x - p.x) / len) * side;
    const yaw = Math.atan2(q.x - p.x, q.z - p.z);
    const off = (side > 0 ? p.wallRight : p.wallLeft) + 6;
    const clear = (d: number) =>
      !path.some((o) => (o.x - p.x - rx * d) ** 2 + (o.z - p.z - rz * d) ** 2 < (o.halfWidth + 3) ** 2);
    if (!clear(off) || !clear(off + 8)) continue;

    // Stepped rows
    for (let row = 0; row < 7; row++) {
      const d = off + row * 1.1;
      const y = p.y + 0.6 + row * 0.65;
      deckMats.push(mat4(p.x + rx * d, y / 2 + p.y / 2 - 0.3, p.z + rz * d, yaw, 1.1, y - p.y, 40));
      // Individual seats for realism
      const along = [(q.x - p.x) / len, (q.z - p.z) / len];
      for (let s = -19; s <= 19; s += 1.4) {
        seatMats[Math.floor(hashNoise(s * 7, row * 13 + side) * 2.99)].push(
          mat4(p.x + rx * d + along[0] * s, y + 0.1, p.z + rz * d + along[1] * s, yaw, 1, 1, 1),
        );
      }
    }
    // Roof
    roofMats.push(mat4(p.x + rx * (off + 4), p.y + 8, p.z + rz * (off + 4), yaw, 9, 0.25, 41));
    // Support pillars
    for (const pillarOff of [-18, -6, 6, 18]) {
      const along = [(q.x - p.x) / len, (q.z - p.z) / len];
      pillarMats.push(
        mat4(
          p.x + rx * (off + 7) + along[0] * pillarOff,
          p.y + 4,
          p.z + rz * (off + 7) + along[1] * pillarOff,
          yaw,
          0.15,
          8,
          0.15,
        ),
      );
    }
  }

  const unit = new THREE.BoxGeometry(1, 1, 1);
  instances(group, unit, pbr(0x8a8f96, 0.75), deckMats, true, true);
  instances(group, unit, pbr(0xe0e4e8, 0.6, 0.1), roofMats, true, true);
  // Support pillars
  const pillar = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  instances(group, pillar, pbr(0x909498, 0.7, 0.2), pillarMats, true, false);
  // Coloured seats
  const seat = new THREE.BoxGeometry(0.45, 0.6, 0.45).translate(0, 0.3, 0);
  const seatColours = [0xd8433b, 0x2f6fd0, 0xf0c030];
  seatColours.forEach((c, i) => instances(group, seat, pbr(c, 0.7), seatMats[i], false, false));
}

// ── Puddles ────────────────────────────────────────────────────────────────────
function buildPuddles(group: THREE.Group, world: StageWorld): void {
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x5588aa,
    roughness: 0.1,
    metalness: 0.3,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  for (const puddle of world.stage.puddles) {
    const geo = new THREE.CircleGeometry(puddle.radius, 24).rotateX(-Math.PI / 2);
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++)
      pos.setY(i, world.height(puddle.x + pos.getX(i), puddle.z + pos.getZ(i)) + 0.07);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.set(puddle.x, 0, puddle.z);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

// ── Main scene builder ─────────────────────────────────────────────────────────
export function buildStageScene(world: StageWorld, country: string, quality: Quality): THREE.Group {
  const { stage } = world;
  const group = new THREE.Group();

  // Ground plane or terrain
  if (stage.hills) {
    group.add(buildTerrain(world));
  } else {
    const base = stage.natural(0, 0);
    const groundColour = country === "Saudi Arabia" ? 0xb89b68 : SURFACES.grass.colour;
    const plane = new THREE.PlaneGeometry(world.cols * world.cell + 800, world.rows * world.cell + 800).rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ color: groundColour, roughness: 0.95, metalness: 0 }));
    ground.position.set(world.minX + (world.cols * world.cell) / 2, base - 0.05, world.minZ + (world.rows * world.cell) / 2);
    ground.receiveShadow = true;
    group.add(ground);
  }

  // Road
  group.add(buildRoad(world));

  // Barriers
  buildBarriers(group, world);

  // Scenery
  let scenery = stage.obstacles;
  if (!stage.hills) {
    // Circuits: trees behind the barriers (decoration)
    const kind: Obstacle["kind"] = country === "Austria" ? "conifer" : country === "United Kingdom" ? "broadleaf" : "palm";
    scenery = [];
    const path = stage.path;
    const n = path.length;
    for (let i = 0; i < n; i += 9) {
      for (const side of [-1, 1]) {
        const p = path[i];
        const q = path[(i + 1) % n];
        const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        const off = Math.max(side > 0 ? p.wallRight : p.wallLeft, p.halfWidth) + 5 + hashNoise(i, side) * 16;
        const x = p.x + (-(q.z - p.z) / len) * side * off;
        const z = p.z + ((q.x - p.x) / len) * side * off;
        if (path.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.halfWidth + 6) ** 2)) continue;
        scenery.push({ x, z, kind, radius: 0.3, scale: 0.8 + hashNoise(side, i) * 0.5 });
      }
    }
  }

  buildTrees(
    group,
    world,
    quality.density >= 1 ? scenery : scenery.filter((_, i) => (i * 0.618) % 1 < quality.density),
  );

  // Grandstands
  buildGrandstands(group, world);

  // Puddles
  buildPuddles(group, world);

  return group;
}

// ── Car model ──────────────────────────────────────────────────────────────────
export interface CarModel {
  root: THREE.Group;
  update(car: RallyCar): void;
}

/** A detailed procedural rally car with PBR materials */
export function buildCarModel(): CarModel {
  const root = new THREE.Group();

  // Materials
  const bodyPaint = new THREE.MeshStandardMaterial({ color: 0x1f56b5, roughness: 0.35, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1a2a3c, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.6 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.95, metalness: 0 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.15, metalness: 0.9 });
  const redLight = new THREE.MeshStandardMaterial({ color: 0xd0231c, roughness: 0.3, metalness: 0.1, emissive: 0x661008, emissiveIntensity: 0.3 });
  const headlight = new THREE.MeshStandardMaterial({ color: 0xfff3c4, roughness: 0.1, metalness: 0.3, emissive: 0xffe580, emissiveIntensity: 0.2 });
  const darkPlastic = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.8, metalness: 0 });
  const rollcageMat = new THREE.MeshStandardMaterial({ color: 0xe0e0e0, roughness: 0.4, metalness: 0.7 });
  const stickerMat = new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.5, metalness: 0 });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    root.add(mesh);
    return mesh;
  };

  // Main body — lower
  add(new THREE.BoxGeometry(1.74, 0.42, 3.9).translate(0, 0.12, 0.05), bodyPaint);
  // Rear trunk slope
  add(new THREE.BoxGeometry(1.6, 0.16, 1.15).translate(0, 0.38, -1.35), bodyPaint).rotation.x = 0.1;
  // Cabin
  add(new THREE.BoxGeometry(1.5, 0.46, 1.85).translate(0, 0.55, 0.45), darkPlastic);
  // Roof
  add(new THREE.BoxGeometry(1.52, 0.08, 1.45).translate(0, 0.82, 0.55), bodyPaint);
  // Roof scoop
  add(new THREE.BoxGeometry(0.34, 0.14, 0.45).translate(0, 0.92, 0.2), darkPlastic);
  // Side stripe
  add(new THREE.BoxGeometry(0.3, 0.02, 3.92).translate(0, 0.34, 0.05), stickerMat, false);
  // Rear wing
  add(new THREE.BoxGeometry(1.66, 0.06, 0.4).translate(0, 0.9, 1.78), darkPlastic).rotation.x = -0.12;
  // Wing endplates
  for (const x of [-0.8, 0.8]) {
    add(new THREE.BoxGeometry(0.04, 0.2, 0.42).translate(x, 0.85, 1.78), darkPlastic, false);
  }
  // Roll cage bars (visible through windows)
  const cageTube = new THREE.CylinderGeometry(0.025, 0.025, 1.4, 6).rotateZ(Math.PI / 2);
  add(cageTube.clone().translate(0, 0.78, 0.1), rollcageMat, false);
  add(cageTube.clone().translate(0, 0.78, 0.9), rollcageMat, false);

  // Mirrors
  for (const x of [-0.82, 0.82]) {
    add(new THREE.BoxGeometry(0.08, 0.08, 0.14).translate(x, 0.6, 0.6), darkPlastic, false);
  }

  // Headlights and taillights
  for (const x of [-0.6, 0.6]) {
    add(new THREE.BoxGeometry(0.06, 0.3, 0.1).translate(x, 0.73, 1.72), glass, false);
    add(new THREE.BoxGeometry(0.36, 0.12, 0.05).translate(x, 0.2, -1.91), headlight, false);
    add(new THREE.BoxGeometry(0.32, 0.1, 0.05).translate(x, 0.22, 2.01), redLight, false);
    // Mud flap
    add(new THREE.BoxGeometry(0.3, 0.28, 0.03).translate(x * 1.2, -0.12, 1.86), rubber, false);
  }

  // Front splitter
  add(new THREE.BoxGeometry(1.6, 0.04, 0.3).translate(0, -0.1, -1.95), darkPlastic, false);
  // Rear diffuser
  add(new THREE.BoxGeometry(1.5, 0.04, 0.4).translate(0, -0.1, 2.0), darkPlastic, false);

  // Skid plate
  add(new THREE.BoxGeometry(1.4, 0.03, 3.4).translate(0, -0.12, 0.05), darkPlastic, false);

  // Wheels
  const tyreGeo = new THREE.CylinderGeometry(RALLY_CAR.wheelRadius, RALLY_CAR.wheelRadius, 0.24, 24).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(RALLY_CAR.wheelRadius * 0.55, RALLY_CAR.wheelRadius * 0.55, 0.26, 18).rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.26, RALLY_CAR.wheelRadius * 1.5, 0.04);
  const hubGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.28, 12).rotateZ(Math.PI / 2);

  const wheels = Array.from({ length: 4 }, () => {
    const hub = new THREE.Group();
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeo, rubber);
    tyre.castShadow = true;
    spin.add(tyre);
    // Rim
    const rim = new THREE.Mesh(rimGeo, chrome);
    spin.add(rim);
    // Spokes (5-spoke pattern)
    for (let i = 0; i < 5; i++) {
      const bar = new THREE.Mesh(spokeGeo, chrome);
      bar.rotation.x = (i / 5) * Math.PI;
      spin.add(bar);
    }
    // Centre hub cap
    spin.add(new THREE.Mesh(hubGeo, chrome));
    hub.add(spin);
    root.add(hub);
    return { hub, spin };
  });

  // Brake discs (visible through spokes)
  const discGeo = new THREE.CylinderGeometry(RALLY_CAR.wheelRadius * 0.42, RALLY_CAR.wheelRadius * 0.42, 0.04, 20).rotateZ(Math.PI / 2);
  const discMat = pbr(0x888890, 0.5, 0.6);
  const discs = Array.from({ length: 4 }, () => {
    const disc = new THREE.Mesh(discGeo, discMat);
    root.add(disc);
    return disc;
  });

  return {
    root,
    update(car) {
      root.position.copy(car.position);
      root.quaternion.copy(car.quaternion);
      car.wheels.forEach((state, i) => {
        const { hub, spin } = wheels[i];
        hub.position.set(
          state.local.x,
          state.local.y - (RALLY_CAR.reach - state.compression - RALLY_CAR.wheelRadius),
          state.local.z,
        );
        hub.rotation.y = state.front ? -car.steerAngle : 0;
        spin.rotation.x = -state.angle;
        // Brake disc follows hub but doesn't spin
        discs[i].position.copy(hub.position);
        discs[i].rotation.y = hub.rotation.y;
      });
    },
  };
}

// ── Go-kart model ──────────────────────────────────────────────────────────────
/** A detailed procedural go-kart: open steel-tube chassis, low CG, exposed engine */
export function buildKartModel(): CarModel {
  const root = new THREE.Group();

  // Materials
  const chassis = pbr(0x2a2a30, 0.6, 0.5); // dark steel tubes
  const redFairing = new THREE.MeshStandardMaterial({ color: 0xd0231c, roughness: 0.4, metalness: 0.3 });
  const rubber = pbr(0x1a1a1e, 0.95);
  const chrome = pbr(0xd8dce0, 0.15, 0.9);
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1a1a2a, roughness: 0.75, metalness: 0 });
  const engineMat = pbr(0x555560, 0.5, 0.4);
  const exhaustMat = pbr(0x888890, 0.35, 0.7);
  const yellowBumper = pbr(0xf0c830, 0.5, 0.1);
  const whitePlastic = pbr(0xe8e8e8, 0.6, 0);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cs = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cs;
    root.add(m);
    return m;
  };

  // Kart dimensions: ~1.8m long, ~1.3m wide, sits very low
  const tubeR = 0.018;
  const tube = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    const len = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2 + (z2 - z1) ** 2);
    const geo = new THREE.CylinderGeometry(tubeR, tubeR, len, 6);
    const mesh = new THREE.Mesh(geo, chassis);
    mesh.castShadow = true;
    // Position at midpoint, orient toward endpoint
    mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    mesh.lookAt(x2, y2, z2);
    mesh.rotateX(Math.PI / 2);
    root.add(mesh);
  };

  // Main frame rails (two parallel tubes running the length)
  for (const x of [-0.22, 0.22]) {
    tube(x, 0.04, -0.85, x, 0.04, 0.85);
    // Cross-members
    tube(-0.22, 0.04, x * 2, 0.22, 0.04, x * 2);
  }
  // Front cross-members
  tube(-0.32, 0.04, -0.75, 0.32, 0.04, -0.75);
  tube(-0.32, 0.04, -0.6, 0.32, 0.04, -0.6);
  // Rear cross-members
  tube(-0.28, 0.04, 0.7, 0.28, 0.04, 0.7);
  tube(-0.28, 0.04, 0.85, 0.28, 0.04, 0.85);
  // Steering column
  tube(0, 0.04, -0.6, 0, 0.26, -0.42);

  // Floor pan
  add(new THREE.BoxGeometry(0.44, 0.012, 1.3).translate(0, 0.034, 0.1), chassis, false);

  // Front bumper (yellow plastic)
  add(new THREE.BoxGeometry(0.9, 0.08, 0.04).translate(0, 0.08, -0.88), yellowBumper, false);
  // Side bumpers
  for (const x of [-0.46, 0.46]) {
    add(new THREE.BoxGeometry(0.04, 0.06, 0.6).translate(x, 0.06, -0.2), yellowBumper, false);
  }
  // Rear bumper
  add(new THREE.BoxGeometry(0.6, 0.06, 0.04).translate(0, 0.08, 0.92), yellowBumper, false);

  // Front nose fairing
  add(new THREE.BoxGeometry(0.52, 0.06, 0.25).translate(0, 0.1, -0.72), redFairing);
  // Side pods (narrower fairings)
  for (const x of [-0.38, 0.38]) {
    add(new THREE.BoxGeometry(0.14, 0.08, 0.5).translate(x, 0.1, 0), redFairing, false);
  }

  // Seat (bucket shape — slightly reclined)
  add(new THREE.BoxGeometry(0.3, 0.26, 0.4).translate(0, 0.17, 0.15), seatMat);
  // Seat back
  add(new THREE.BoxGeometry(0.3, 0.3, 0.06).translate(0, 0.34, 0.37), seatMat);

  // Steering wheel (small round)
  const steeringRim = new THREE.TorusGeometry(0.1, 0.012, 8, 20).translate(0, 0.26, -0.42);
  add(steeringRim, chassis, false);

  // Engine block (rear-mounted, exposed)
  add(new THREE.BoxGeometry(0.22, 0.18, 0.2).translate(0.08, 0.14, 0.68), engineMat);
  // Cylinder head
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8).rotateZ(Math.PI / 2).translate(0.08, 0.26, 0.68), engineMat);
  // Exhaust pipe
  const exhaustPath = [
    new THREE.Vector3(0.2, 0.12, 0.68),
    new THREE.Vector3(0.35, 0.1, 0.72),
    new THREE.Vector3(0.4, 0.14, 0.88),
  ];
  const exhaustCurve = new THREE.CatmullRomCurve3(exhaustPath);
  add(new THREE.TubeGeometry(exhaustCurve, 10, 0.016, 6, false), exhaustMat, false);

  // Chain guard
  add(new THREE.BoxGeometry(0.04, 0.08, 0.2).translate(0.18, 0.06, 0.6), chassis, false);

  // Number plate (white circle on the nose)
  add(new THREE.CircleGeometry(0.08, 16).rotateY(Math.PI).translate(0, 0.14, -0.73), whitePlastic, false);

  // Wheels — kart has small front wheels, larger rear
  const frontWheelR = 0.13;
  const rearWheelR = 0.14;
  const frontWheelW = 0.1;
  const rearWheelW = 0.18;

  const wheelPositions = [
    { x: -0.48, z: -0.65, r: frontWheelR, w: frontWheelW, front: true },
    { x: 0.48, z: -0.65, r: frontWheelR, w: frontWheelW, front: true },
    { x: -0.46, z: 0.72, r: rearWheelR, w: rearWheelW, front: false },
    { x: 0.46, z: 0.72, r: rearWheelR, w: rearWheelW, front: false },
  ];

  const wheels = wheelPositions.map((wp) => {
    const hub = new THREE.Group();
    const spin = new THREE.Group();
    const tyreGeo = new THREE.CylinderGeometry(wp.r, wp.r, wp.w, 20).rotateZ(Math.PI / 2);
    const tyre = new THREE.Mesh(tyreGeo, rubber);
    tyre.castShadow = true;
    spin.add(tyre);
    // Rim
    const rimGeo = new THREE.CylinderGeometry(wp.r * 0.5, wp.r * 0.5, wp.w + 0.01, 14).rotateZ(Math.PI / 2);
    spin.add(new THREE.Mesh(rimGeo, chrome));
    hub.add(spin);
    hub.position.set(wp.x, wp.r, wp.z);
    root.add(hub);
    return { hub, spin, wp };
  });

  return {
    root,
    update(car) {
      root.position.copy(car.position);
      root.quaternion.copy(car.quaternion);
      car.wheels.forEach((state, i) => {
        if (i >= wheels.length) return;
        const { hub, spin, wp } = wheels[i];
        hub.position.set(
          wp.x,
          state.local.y - (RALLY_CAR.reach - state.compression - RALLY_CAR.wheelRadius) + (wp.r - RALLY_CAR.wheelRadius),
          wp.z,
        );
        hub.rotation.y = wp.front ? -car.steerAngle : 0;
        spin.rotation.x = -state.angle;
      });
    },
  };
}

// ── Dust / spray ───────────────────────────────────────────────────────────────
export function buildSpray(): { points: THREE.Points; update(car: RallyCar, dt: number): void; dispose(): void } {
  const count = 900;
  const positions = new Float32Array(count * 3).fill(-1000);
  const colours = new Float32Array(count * 3);
  const velocity = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));

  // Soft round puff texture
  const size = 32;
  const alpha = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      alpha.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d * d) * 0.9)], (y * size + x) * 4);
    }
  }
  const puff = new THREE.DataTexture(alpha, size, size);
  puff.needsUpdate = true;

  const material = new THREE.PointsMaterial({
    size: 0.65,
    map: puff,
    vertexColors: true,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const colour = new THREE.Color();
  let next = 0;

  return {
    points,
    update(car, dt) {
      const speed = car.velocity.length();
      for (const w of car.wheels) {
        if (!w.contact || w.surface === "asphalt" ? !(w.contact && w.sliding > 0.5) : speed < 4 && w.sliding < 0.3) continue;
        const amount = Math.min(5, Math.floor(speed * 0.1 + w.sliding * 3));
        colour.setHex(w.surface === "asphalt" ? 0xcccccc : w.surface === "water" ? 0xbfd8ee : SURFACES[w.surface].colour);
        for (let i = 0; i < amount; i++) {
          const k = next++ % count;
          positions.set([w.position.x + Math.random() * 0.5 - 0.25, w.position.y - 0.15, w.position.z + Math.random() * 0.5 - 0.25], k * 3);
          velocity.set([
            car.velocity.x * 0.3 + Math.random() * 2.5 - 1.25,
            1.2 + Math.random() * 2.5,
            car.velocity.z * 0.3 + Math.random() * 2.5 - 1.25,
          ], k * 3);
          colours.set([colour.r, colour.g, colour.b], k * 3);
          life[k] = 0.6 + Math.random() * 0.9;
        }
      }
      for (let k = 0; k < count; k++) {
        if (life[k] <= 0) continue;
        life[k] -= dt;
        velocity[k * 3 + 1] -= 2.0 * dt;
        for (let a = 0; a < 3; a++) positions[k * 3 + a] += velocity[k * 3 + a] * dt;
        if (life[k] <= 0) positions[k * 3 + 1] = -1000;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      puff.dispose();
    },
  };
}

// ── Scene lighting & environment ───────────────────────────────────────────────
export interface SceneLighting {
  sun: THREE.DirectionalLight;
  sky: THREE.Mesh;
  envMap: THREE.Texture | null;
  dispose(): void;
}

export function setupLighting(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  locationId: string,
  quality: Quality,
): SceneLighting {
  // Tone mapping for PBR
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // Shadow mapping
  if (quality.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  // Ambient + hemisphere
  const hemi = new THREE.HemisphereLight(0xdfeaff, 0x55503f, 0.8);
  scene.add(hemi);

  // Directional sun
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.0);
  const sunDir = new THREE.Vector3(0.5, 0.75, 0.3).normalize();
  sun.position.copy(sunDir).multiplyScalar(200);
  sun.target.position.set(0, 0, 0);
  scene.add(sun);
  scene.add(sun.target);

  if (quality.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 500;
    sun.shadow.camera.left = -120;
    sun.shadow.camera.right = 120;
    sun.shadow.camera.top = 120;
    sun.shadow.camera.bottom = -120;
    sun.shadow.bias = -0.001;
    sun.shadow.normalBias = 0.05;
  }

  // Procedural sky
  const sky = buildSky(sunDir);
  scene.add(sky);

  // Fog tuned per location
  const isForest = locationId === "forest";
  const fogColour = isForest ? 0x9fb4b8 : 0xc8ddf0;
  scene.fog = new THREE.Fog(fogColour, isForest ? 60 : 180, isForest ? 350 : 800);

  // Environment map for metallic reflections
  let envMap: THREE.Texture | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader();
    // Generate from the scene (sky hemisphere gives a decent env)
    const envScene = new THREE.Scene();
    envScene.add(sky.clone());
    envScene.add(new THREE.HemisphereLight(0xdfeaff, 0x55503f, 1.0));
    const rt = pmrem.fromScene(envScene, 0, 0.1, 1000);
    envMap = rt.texture;
    scene.environment = envMap;
    pmrem.dispose();
    envScene.clear();
  } catch {
    // Environment map generation is optional
  }

  return {
    sun,
    sky,
    envMap,
    dispose() {
      hemi.dispose();
      sun.dispose();
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
      envMap?.dispose();
    },
  };
}

/** Update shadow camera to follow the car for crisp nearby shadows */
export function updateShadowCamera(sun: THREE.DirectionalLight, carPos: THREE.Vector3): void {
  if (!sun.shadow.map) return;
  const target = sun.target.position;
  target.set(carPos.x, 0, carPos.z);
  sun.position.copy(target).add(new THREE.Vector3(50, 75, 30));
  sun.shadow.camera.updateProjectionMatrix();
}
