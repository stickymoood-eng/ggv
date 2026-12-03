/** The ground, barriers and obstacles of one rally location, built from a closed centre line */
import type { GroundHit, RallyWorld } from "./physics";
import { SURFACES, type SurfaceId } from "./surfaces";

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  /** Barrier distance from the centre line to each side, Infinity for none */
  wallLeft: number;
  wallRight: number;
  surface: SurfaceId;
}

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
  kind: "conifer" | "broadleaf" | "rock" | "palm";
  scale: number;
}

export interface Puddle {
  x: number;
  z: number;
  radius: number;
}

export interface StageData {
  id: string;
  name: string;
  /** Points about 2 m apart, closed */
  path: PathPoint[];
  verge: SurfaceId;
  /** Ground away from the road */
  natural: (x: number, z: number) => number;
  obstacles: Obstacle[];
  puddles: Puddle[];
  /** Draw hills (a stage) or a flat plain (a circuit) */
  hills: boolean;
}

const CELL = 1.5;
const REACH = 30;
const MARGIN = 90;
const SHOULDER = 2.5;
const BLEND = 18;

const smooth = (t: number) => t * t * (3 - 2 * t);

export function hashNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const h = (a: number, b: number) => {
    let n = (a * 374761393 + b * 668265263) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const top = h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx;
  const bottom = h(ix, iz + 1) + (h(ix + 1, iz + 1) - h(ix, iz + 1)) * fx;
  return top + (bottom - top) * fz;
}

export class StageWorld implements RallyWorld {
  readonly minX: number;
  readonly minZ: number;
  readonly cols: number;
  readonly rows: number;
  readonly cell = CELL;
  readonly heights: Float32Array;
  /** Index of the nearest path point, -1 beyond REACH */
  private readonly nearest: Int32Array;
  private readonly buckets = new Map<string, Obstacle[]>();

  constructor(readonly stage: StageData) {
    const path = stage.path;
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of path) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    this.minX = minX - MARGIN;
    this.minZ = minZ - MARGIN;
    this.cols = Math.ceil((maxX + MARGIN - this.minX) / CELL) + 1;
    this.rows = Math.ceil((maxZ + MARGIN - this.minZ) / CELL) + 1;
    const size = this.cols * this.rows;
    this.nearest = new Int32Array(size).fill(-1);
    const best = new Float32Array(size).fill(REACH * REACH);
    const r = Math.ceil(REACH / CELL);
    path.forEach((p, i) => {
      const ci = Math.round((p.x - this.minX) / CELL);
      const ri = Math.round((p.z - this.minZ) / CELL);
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          const col = ci + dc;
          const row = ri + dr;
          if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) continue;
          const d = (this.minX + col * CELL - p.x) ** 2 + (this.minZ + row * CELL - p.z) ** 2;
          const k = row * this.cols + col;
          if (d < best[k]) {
            best[k] = d;
            this.nearest[k] = i;
          }
        }
      }
    });
    this.heights = new Float32Array(size);
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const k = row * this.cols + col;
        const x = this.minX + col * CELL;
        const z = this.minZ + row * CELL;
        const i = this.nearest[k];
        const natural = stage.natural(x, z);
        if (i < 0) {
          this.heights[k] = natural;
          continue;
        }
        const at = this.project(x, z, i);
        const t = smooth(Math.min(1, Math.max(0, (Math.abs(at.lateral) - at.point.halfWidth - SHOULDER) / BLEND)));
        this.heights[k] = at.y + (natural - at.y) * t;
      }
    }
    for (const o of stage.obstacles) {
      const key = `${Math.floor(o.x / 8)},${Math.floor(o.z / 8)}`;
      const list = this.buckets.get(key);
      if (list) list.push(o);
      else this.buckets.set(key, [o]);
    }
  }

  /** Nearest place on the centre line, searching round a nearby index. lateral > 0 is right of the direction of travel */
  project(x: number, z: number, near: number): { index: number; lateral: number; y: number; point: PathPoint; distance: number } {
    const path = this.stage.path;
    const n = path.length;
    let bestD = Infinity;
    let bestI = near;
    let bestT = 0;
    for (let o = -3; o <= 3; o++) {
      const i = (near + o + n) % n;
      const a = path[i];
      const b = path[(i + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const d = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
      if (d < bestD) {
        bestD = d;
        bestI = i;
        bestT = t;
      }
    }
    const a = path[bestI];
    const b = path[(bestI + 1) % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const lateral = ((x - a.x) * -(b.z - a.z) + (z - a.z) * (b.x - a.x)) / len;
    return { index: bestI, lateral, y: a.y + (b.y - a.y) * bestT, point: a, distance: Math.sqrt(bestD) };
  }

  /** Index of the nearest path point, or -1 well away from the road */
  indexAt(x: number, z: number): number {
    const col = Math.round((x - this.minX) / CELL);
    const row = Math.round((z - this.minZ) / CELL);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return -1;
    return this.nearest[row * this.cols + col];
  }

  height(x: number, z: number): number {
    const fx = Math.min(this.cols - 1.001, Math.max(0, (x - this.minX) / CELL));
    const fz = Math.min(this.rows - 1.001, Math.max(0, (z - this.minZ) / CELL));
    const col = Math.floor(fx);
    const row = Math.floor(fz);
    const tx = fx - col;
    const tz = fz - row;
    const k = row * this.cols + col;
    const h = this.heights;
    const top = h[k] + (h[k + 1] - h[k]) * tx;
    const bottom = h[k + this.cols] + (h[k + this.cols + 1] - h[k + this.cols]) * tx;
    return top + (bottom - top) * tz;
  }

  surfaceAt(x: number, z: number): SurfaceId {
    for (const p of this.stage.puddles) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.radius * p.radius) return "water";
    const i = this.indexAt(x, z);
    if (i < 0) return this.stage.verge;
    const at = this.project(x, z, i);
    return Math.abs(at.lateral) <= at.point.halfWidth ? at.point.surface : this.stage.verge;
  }

  ground(x: number, z: number, out: GroundHit): GroundHit {
    const surface = this.surfaceAt(x, z);
    const rough = SURFACES[surface].roughness;
    const e = CELL / 2;
    out.normal.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize();
    out.y = this.height(x, z) + rough * (hashNoise(x / 1.1, z / 1.1) - 0.5) * 2;
    out.surface = surface;
    return out;
  }

  collide(x: number, z: number, radius: number): { nx: number; nz: number; depth: number } | null {
    const bx = Math.floor(x / 8);
    const bz = Math.floor(z / 8);
    for (let i = bx - 1; i <= bx + 1; i++) {
      for (let j = bz - 1; j <= bz + 1; j++) {
        for (const o of this.buckets.get(`${i},${j}`) ?? []) {
          const dx = x - o.x;
          const dz = z - o.z;
          const d = Math.hypot(dx, dz);
          if (d < radius + o.radius && d > 1e-6) return { nx: dx / d, nz: dz / d, depth: radius + o.radius - d };
        }
      }
    }
    const i = this.indexAt(x, z);
    if (i < 0) return null;
    const at = this.project(x, z, i);
    const side = Math.sign(at.lateral) || 1;
    const wall = side > 0 ? at.point.wallRight : at.point.wallLeft;
    const depth = Math.abs(at.lateral) + radius - wall;
    // Well past the line means the car came from outside (another leg of the lap): leave it
    if (!(depth > 0) || depth > 3) return null;
    const a = this.stage.path[at.index];
    const b = this.stage.path[(at.index + 1) % this.stage.path.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { nx: (side * (b.z - a.z)) / len, nz: (-side * (b.x - a.x)) / len, depth };
  }

  /** Where to put the car at path point i, facing along it */
  startAt(i: number): { x: number; y: number; z: number; heading: number } {
    const path = this.stage.path;
    const a = path[i % path.length];
    const b = path[(i + 1) % path.length];
    return { x: a.x, y: a.y, z: a.z, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
  }
}

