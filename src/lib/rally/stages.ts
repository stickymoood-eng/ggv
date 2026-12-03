/** The rally locations: two off-road stages made in code, and F1 circuits read from their track data */
import * as THREE from "three";
import type { SurfaceId } from "./surfaces";
import { hashNoise, type Obstacle, type PathPoint, type Puddle, type StageData } from "./world";

export const LOCATIONS = [
  { id: "mountain", name: "Mountain Rally", note: "Gravel and dirt, hairpins, climbs and crests" },
  { id: "forest", name: "Forest Rally", note: "Mud, loose gravel and puddles" },
  { id: "monaco", name: "Monaco", note: "Tarmac street circuit (flat outline)", track: "outline_monaco" },
  { id: "spielberg", name: "Red Bull Ring", note: "Tarmac circuit (flat outline)", track: "outline_spielberg" },
  { id: "jeddah", name: "Jeddah", note: "Tarmac street circuit (flat outline)", track: "outline_jeddah" },
  { id: "rise", name: "RISE Motordrome", note: "Tarmac circuit with elevation", track: "rwanda_official_short" },
] as const satisfies readonly { id: string; name: string; note: string; track?: string }[];

export type LocationId = (typeof LOCATIONS)[number]["id"];

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface StageSpec {
  id: string;
  name: string;
  points: [number, number][];
  halfWidth: number;
  verge: SurfaceId;
  hill: number;
  hillSize: number;
  /** Road surface by fraction of the lap: [from, surface] in order */
  surfaces: [number, SurfaceId][];
  /** Crests that throw the car: lap fraction, height (m), length (m) */
  jumps: [number, number, number][];
  puddles: number[];
  trees: number;
  kinds: Obstacle["kind"][];
  barriers: boolean;
  seed: number;
}

const SPECS: Record<"mountain" | "forest", StageSpec> = {
  mountain: {
    id: "mountain",
    name: "Mountain Rally",
    points: [[0, 0], [0, -140], [30, -220], [110, -250], [180, -210], [150, -160], [90, -150], [80, -105], [130, -80], [230, -110], [300, -190], [340, -150], [320, -60], [250, -20], [270, 40], [340, 60], [330, 130], [240, 150], [150, 100], [110, 140], [130, 210], [60, 240], [0, 180]],
    halfWidth: 3.6,
    verge: "grass",
    hill: 34,
    hillSize: 210,
    surfaces: [[0, "gravel"], [0.28, "dirt"], [0.44, "gravel"], [0.72, "dirt"], [0.86, "gravel"]],
    jumps: [[0.36, 1.1, 22], [0.81, 0.8, 18]],
    puddles: [],
    trees: 900,
    kinds: ["conifer", "conifer", "rock"],
    barriers: true,
    seed: 11,
  },
  forest: {
    id: "forest",
    name: "Forest Rally",
    points: [[0, 0], [10, -90], [-30, -150], [20, -200], [100, -180], [120, -120], [180, -100], [240, -150], [300, -110], [270, -50], [200, -30], [190, 30], [260, 70], [250, 140], [170, 150], [120, 90], [60, 100], [40, 160], [-40, 150], [-60, 70]],
    halfWidth: 3.2,
    verge: "dirt",
    hill: 9,
    hillSize: 90,
    surfaces: [[0, "gravel"], [0.2, "mud"], [0.33, "dirt"], [0.52, "mud"], [0.64, "gravel"], [0.83, "sand"], [0.91, "dirt"]],
    jumps: [[0.46, 0.6, 14]],
    puddles: [0.23, 0.29, 0.56, 0.61, 0.94],
    trees: 1500,
    kinds: ["broadleaf", "broadleaf", "conifer", "rock"],
    barriers: false,
    seed: 29,
  },
};

export function buildStage(id: "mountain" | "forest"): StageData {
  const spec = SPECS[id];
  const curve = new THREE.CatmullRomCurve3(spec.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "centripetal");
  curve.arcLengthDivisions = 4000;
  const length = curve.getLength();
  const n = Math.round(length / 2);
  const natural = (x: number, z: number) =>
    (hashNoise(x / spec.hillSize + spec.seed, z / spec.hillSize) - 0.5) * spec.hill +
    (hashNoise(x / 37, z / 37 + spec.seed) - 0.5) * spec.hill * 0.12;
  const flat = Array.from({ length: n }, (_, i) => curve.getPointAt(i / n));
  // The road follows the land, smoothed over ~80 m so the climbs are drivable
  const raw = flat.map((p) => natural(p.x, p.z));
  const road = raw.map((_, i) => {
    let sum = 0;
    for (let o = -20; o <= 20; o++) sum += raw[(i + o + n) % n];
    return sum / 41;
  });
  for (const [at, height, span] of spec.jumps) {
    const centre = Math.round(at * n);
    const half = Math.round(span / 2);
    for (let o = -half; o <= half; o++) road[(centre + o + n) % n] += (height * (1 + Math.cos((Math.PI * o) / half))) / 2;
  }
  const path: PathPoint[] = flat.map((p, i) => {
    const surface = [...spec.surfaces].reverse().find(([from]) => i / n >= from)![1];
    // Barriers on the outside of tight corners
    const a = flat[(i - 4 + n) % n];
    const b = flat[(i + 4) % n];
    const cross = (p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x);
    const tight = spec.barriers && Math.abs(cross) / 64 > 0.22;
    return {
      x: p.x, y: road[i], z: p.z, halfWidth: spec.halfWidth, surface,
      wallRight: tight && cross < 0 ? spec.halfWidth + 3 : Infinity,
      wallLeft: tight && cross > 0 ? spec.halfWidth + 3 : Infinity,
    };
  });
  const random = seeded(spec.seed);
  const puddles: Puddle[] = spec.puddles.map((at) => {
    const p = path[Math.round(at * n) % n];
    return { x: p.x + (random() - 0.5) * 2.5, z: p.z + (random() - 0.5) * 2.5, radius: 1.8 + random() * 1.6 };
  });
  const clear = spec.halfWidth + 4.5;
  const obstacles: Obstacle[] = [];
  for (let tries = 0; obstacles.length < spec.trees && tries < spec.trees * 6; tries++) {
    // Scatter beside the road, closer in more often
    const p = path[Math.floor(random() * n)];
    const angle = random() * Math.PI * 2;
    const dist = clear + random() ** 1.6 * 45;
    const x = p.x + Math.cos(angle) * dist;
    const z = p.z + Math.sin(angle) * dist;
    if (path.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < clear * clear)) continue;
    const kind = spec.kinds[Math.floor(random() * spec.kinds.length)];
    const scale = 0.7 + random() * 0.7;
    obstacles.push({ x, z, kind, scale, radius: kind === "rock" ? 0.9 * scale : 0.3 * scale });
  }
  return { id: spec.id, name: spec.name, path, verge: spec.verge, natural, obstacles, puddles, hills: true };
}

interface CircuitJson {
  metadata: { country: string };
  samples: { p: [number, number, number]; w: number; wL: number; wR: number }[];
}

/** An F1 circuit's track data: tarmac, grass beside it and its barriers. Same car, circuit surfaces. */
export function buildCircuit(id: string, name: string, json: CircuitJson): StageData {
  const samples = json.samples;
  const path: PathPoint[] = [];
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    const steps = Math.max(1, Math.round(Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) / 2));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      path.push({
        x: a.p[0] + (b.p[0] - a.p[0]) * t, y: a.p[1] + (b.p[1] - a.p[1]) * t, z: a.p[2] + (b.p[2] - a.p[2]) * t,
        // 1 m of kerb counts as road
        halfWidth: a.w / 2 + 1, wallLeft: Math.max(a.wL, a.w / 2 + 1.2), wallRight: Math.max(a.wR, a.w / 2 + 1.2), surface: "asphalt",
      });
    }
  }
  const base = path.reduce((m, p) => Math.min(m, p.y), Infinity) - 0.5;
  return { id, name, path, verge: "grass", natural: () => base, obstacles: [], puddles: [], hills: false };
}
