/** Draws a rally location and the car. Repeated scenery is instanced in tiles so off-screen tiles are skipped. */
import * as THREE from "three";
import { RALLY_CAR, type RallyCar } from "./physics";
import { SURFACES } from "./surfaces";
import { hashNoise, type Obstacle, type StageWorld } from "./world";

const TILE = 128;

export interface Quality {
  /** Fraction of the scenery drawn */
  density: number;
}

function paint(colour: number): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color: colour });
}

/** One InstancedMesh per 128 m tile */
function instances(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[]): void {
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
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

const matrix = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));

function trees(group: THREE.Group, world: StageWorld, list: readonly Obstacle[]): void {
  const trunk = new THREE.CylinderGeometry(0.22, 0.32, 3, 6).translate(0, 1.5, 0);
  const cone = new THREE.ConeGeometry(2.1, 6.5, 7).translate(0, 5.6, 0);
  const ball = new THREE.IcosahedronGeometry(2.4, 0).scale(1, 0.85, 1).translate(0, 4.6, 0);
  const rock = new THREE.DodecahedronGeometry(1, 0).scale(1, 0.7, 1.15).translate(0, 0.35, 0);
  const palmTrunk = new THREE.CylinderGeometry(0.16, 0.26, 7, 6).translate(0, 3.5, 0);
  const fronds = new THREE.ConeGeometry(2.8, 1.4, 6, 1, true).translate(0, 7.2, 0);
  const at = (o: Obstacle) => matrix(o.x, world.height(o.x, o.z) - 0.1, o.z, hashNoise(o.x, o.z) * 6.28, o.scale, o.scale, o.scale);
  const of = (...kinds: Obstacle["kind"][]) => list.filter((o) => kinds.includes(o.kind)).map(at);
  instances(group, trunk, paint(0x5a4332), of("conifer", "broadleaf"));
  instances(group, cone, paint(0x2f5d3a), of("conifer"));
  instances(group, ball, paint(0x4c7c35), of("broadleaf"));
  instances(group, rock, paint(0x7c7a75), of("rock"));
  instances(group, palmTrunk, paint(0x8a6d4a), of("palm"));
  const frond = paint(0x3f8a3a);
  frond.side = THREE.DoubleSide;
  instances(group, fronds, frond, of("palm"));
}

/** The road as a ribbon over the ground, coloured by surface */
function road(world: StageWorld): THREE.Mesh {
  const path = world.stage.path;
  const n = path.length;
  const across = [-1, -0.82, -0.4, 0, 0.4, 0.82, 1];
  const positions: number[] = [];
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
      positions.push(x, (world.stage.hills ? world.height(x, z) : p.y) + 0.04, z);
      const kerb = !world.stage.hills && Math.abs(a) === 1;
      colour.setHex(kerb ? (Math.floor(i / 2) % 2 ? 0xc8372d : 0xeeeeee) : SURFACES[p.surface].colour);
      colour.multiplyScalar(0.88 + hashNoise(x / 3, z / 3) * 0.24 - (world.stage.hills && Math.abs(Math.abs(a) - 0.4) < 0.05 ? 0.14 : 0));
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
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
}

function terrain(world: StageWorld): THREE.Group {
  const group = new THREE.Group();
  const step = 2;
  const per = 48; // quads per tile side
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const colour = new THREE.Color();
  const verge = SURFACES[world.stage.verge].colour;
  const cols = Math.floor((world.cols - 1) / step);
  const rows = Math.floor((world.rows - 1) / step);
  for (let tr = 0; tr < rows; tr += per) {
    for (let tc = 0; tc < cols; tc += per) {
      const w = Math.min(per, cols - tc);
      const h = Math.min(per, rows - tr);
      const positions: number[] = [];
      const colours: number[] = [];
      const index: number[] = [];
      for (let r = 0; r <= h; r++) {
        for (let c = 0; c <= w; c++) {
          const x = world.minX + (tc + c) * step * world.cell;
          const z = world.minZ + (tr + r) * step * world.cell;
          positions.push(x, world.height(x, z) - 0.08, z);
          colour.setHex(verge).multiplyScalar(0.75 + hashNoise(x / 9, z / 9) * 0.35 + hashNoise(x / 2, z / 2) * 0.15);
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
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      group.add(new THREE.Mesh(geometry, material));
    }
  }
  return group;
}

export function buildStageScene(world: StageWorld, country: string, quality: Quality): THREE.Group {
  const { stage } = world;
  const group = new THREE.Group();
  const path = stage.path;
  const n = path.length;
  if (stage.hills) group.add(terrain(world));
  else {
    const base = stage.natural(0, 0);
    const plane = new THREE.PlaneGeometry(world.cols * world.cell + 800, world.rows * world.cell + 800).rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(plane, paint(country === "Saudi Arabia" ? 0xb89b68 : SURFACES.grass.colour));
    ground.position.set(world.minX + (world.cols * world.cell) / 2, base - 0.05, world.minZ + (world.rows * world.cell) / 2);
    group.add(ground);
  }
  group.add(road(world));

  const barriers: THREE.Matrix4[] = [];
  const stripes: THREE.Matrix4[] = [];
  for (let i = 0; i < n; i += 2) {
    const p = path[i];
    const q = path[(i + 2) % n];
    for (const side of [-1, 1]) {
      const wall = side > 0 ? p.wallRight : p.wallLeft;
      if (!Number.isFinite(wall)) continue;
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const x = p.x + (-(q.z - p.z) / len) * side * (wall + 0.25);
      const z = p.z + ((q.x - p.x) / len) * side * (wall + 0.25);
      // Leave out a barrier any part of which would stand on another piece of the road
      const onRoad = [-2.2, 0, 2.2].some((o) => {
        const bx = x + ((q.x - p.x) / len) * o;
        const bz = z + ((q.z - p.z) / len) * o;
        const near = world.indexAt(bx, bz);
        if (near < 0) return false;
        const at = world.project(bx, bz, near);
        return at.distance < at.point.halfWidth + 0.3;
      });
      if (onRoad) continue;
      const m = matrix(x, stage.hills ? world.height(x, z) : p.y, z, Math.atan2(q.x - p.x, q.z - p.z), 1, 1, len + 0.1);
      (i % 8 < 4 ? barriers : stripes).push(m);
    }
  }
  const block = new THREE.BoxGeometry(0.4, 0.95, 1).translate(0, 0.47, 0);
  instances(group, block, paint(0xb9bcc0), barriers);
  instances(group, block, paint(stage.hills ? 0xb9bcc0 : 0xc8372d), stripes);

  let scenery = stage.obstacles;
  if (!stage.hills) {
    // Circuits: trees behind the barriers (decoration only) and a grandstand on each side of the start
    const kind: Obstacle["kind"] = country === "Austria" ? "conifer" : country === "United Kingdom" ? "broadleaf" : "palm";
    scenery = [];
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
    const seats: THREE.Matrix4[][] = [[], [], []];
    const decks: THREE.Matrix4[] = [];
    const roofs: THREE.Matrix4[] = [];
    for (const side of [-1, 1]) {
      const p = path[12 % n];
      const q = path[13 % n];
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const rx = (-(q.z - p.z) / len) * side;
      const rz = ((q.x - p.x) / len) * side;
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      const off = (side > 0 ? p.wallRight : p.wallLeft) + 6;
      const clear = (d: number) => !path.some((o) => (o.x - p.x - rx * d) ** 2 + (o.z - p.z - rz * d) ** 2 < (o.halfWidth + 3) ** 2);
      if (!clear(off) || !clear(off + 8)) continue;
      for (let row = 0; row < 7; row++) {
        const d = off + row * 1.1;
        const y = p.y + 0.6 + row * 0.65;
        decks.push(matrix(p.x + rx * d, y / 2 + p.y / 2 - 0.3, p.z + rz * d, yaw, 1.1, y - p.y, 40));
        for (let s = -19; s <= 19; s += 1.4) {
          const along = [(q.x - p.x) / len, (q.z - p.z) / len];
          seats[Math.floor(hashNoise(s * 7, row * 13 + side) * 2.99)].push(matrix(p.x + rx * d + along[0] * s, y + 0.1, p.z + rz * d + along[1] * s, yaw, 1, 1, 1));
        }
      }
      roofs.push(matrix(p.x + rx * (off + 4), p.y + 8, p.z + rz * (off + 4), yaw, 9, 0.25, 41));
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    instances(group, unit, paint(0x8f949b), decks);
    instances(group, unit, paint(0xe8eaec), roofs);
    const person = new THREE.BoxGeometry(0.45, 0.6, 0.45).translate(0, 0.3, 0);
    [0xd8433b, 0x2f6fd0, 0xf0c030].forEach((c, i) => instances(group, person, paint(c), seats[i]));
  }
  trees(group, world, quality.density >= 1 ? scenery : scenery.filter((_, i) => (i * 0.618) % 1 < quality.density));

  const water = new THREE.MeshLambertMaterial({ color: SURFACES.water.colour, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const puddle of stage.puddles) {
    const geometry = new THREE.CircleGeometry(puddle.radius, 24).rotateX(-Math.PI / 2);
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) position.setY(i, world.height(puddle.x + position.getX(i), puddle.z + position.getZ(i)) + 0.07);
    const mesh = new THREE.Mesh(geometry, water);
    mesh.position.set(puddle.x, 0, puddle.z);
    group.add(mesh);
  }
  return group;
}

export interface CarModel {
  root: THREE.Group;
  update(car: RallyCar): void;
}

/** An original compact rally hatchback built from simple shapes */
export function buildCarModel(): CarModel {
  const root = new THREE.Group();
  const add = (w: number, h: number, d: number, colour: number, x: number, y: number, z: number, tilt = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(colour));
    mesh.position.set(x, y, z);
    mesh.rotation.x = tilt;
    root.add(mesh);
    return mesh;
  };
  add(1.74, 0.42, 3.9, 0x1f56b5, 0, 0.12, 0.05);
  add(1.6, 0.16, 1.15, 0x1f56b5, 0, 0.38, -1.35, 0.1);
  add(1.5, 0.46, 1.85, 0x141a22, 0, 0.55, 0.45);
  add(1.52, 0.08, 1.45, 0xf2f2f2, 0, 0.82, 0.55);
  add(0.34, 0.12, 0.45, 0x141a22, 0, 0.9, 0.2);
  add(0.3, 0.02, 3.92, 0xf5c518, 0, 0.34, 0.05);
  add(1.66, 0.06, 0.4, 0x141a22, 0, 0.9, 1.78, -0.12);
  for (const x of [-0.6, 0.6]) {
    add(0.06, 0.3, 0.1, 0x141a22, x, 0.73, 1.72);
    add(0.36, 0.12, 0.05, 0xfff3c4, x, 0.2, -1.91);
    add(0.32, 0.1, 0.05, 0xd0231c, x, 0.22, 2.01);
    add(0.34, 0.3, 0.03, 0xc8372d, x * 1.3, -0.2, 1.86);
  }
  const tyre = new THREE.CylinderGeometry(RALLY_CAR.wheelRadius, RALLY_CAR.wheelRadius, 0.24, 18).rotateZ(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(0.26, 0.4, 0.07);
  const wheels = Array.from({ length: 4 }, () => {
    const hub = new THREE.Group();
    const spin = new THREE.Group();
    spin.add(new THREE.Mesh(tyre, paint(0x15161a)));
    for (const turn of [0, Math.PI / 2]) {
      const bar = new THREE.Mesh(spoke, paint(0xd9dade));
      bar.rotation.x = turn;
      spin.add(bar);
    }
    hub.add(spin);
    root.add(hub);
    return { hub, spin };
  });
  return {
    root,
    update(car) {
      root.position.copy(car.position);
      root.quaternion.copy(car.quaternion);
      car.wheels.forEach((state, i) => {
        const { hub, spin } = wheels[i];
        hub.position.set(state.local.x, state.local.y - (RALLY_CAR.reach - state.compression - RALLY_CAR.wheelRadius), state.local.z);
        hub.rotation.y = state.front ? -car.steerAngle : 0;
        spin.rotation.x = -state.angle;
      });
    },
  };
}

/** Dust, mud and spray thrown from the wheels on loose ground */
export function buildSpray(): { points: THREE.Points; update(car: RallyCar, dt: number): void; dispose(): void } {
  const count = 700;
  const positions = new Float32Array(count * 3).fill(-1000);
  const colours = new Float32Array(count * 3);
  const velocity = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  // A soft round puff
  const size = 32;
  const alpha = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      alpha.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d * d))], (y * size + x) * 4);
    }
  }
  const puff = new THREE.DataTexture(alpha, size, size);
  puff.needsUpdate = true;
  const material = new THREE.PointsMaterial({ size: 0.55, map: puff, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false });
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
        const amount = Math.min(4, Math.floor(speed * 0.08 + w.sliding * 3));
        colour.setHex(w.surface === "asphalt" ? 0xcccccc : w.surface === "water" ? 0xbfd8ee : SURFACES[w.surface].colour);
        for (let i = 0; i < amount; i++) {
          const k = next++ % count;
          positions.set([w.position.x + Math.random() * 0.4 - 0.2, w.position.y - 0.2, w.position.z + Math.random() * 0.4 - 0.2], k * 3);
          velocity.set([car.velocity.x * 0.25 + Math.random() * 2 - 1, 1 + Math.random() * 2, car.velocity.z * 0.25 + Math.random() * 2 - 1], k * 3);
          colours.set([colour.r, colour.g, colour.b], k * 3);
          life[k] = 0.5 + Math.random() * 0.7;
        }
      }
      for (let k = 0; k < count; k++) {
        if (life[k] <= 0) continue;
        life[k] -= dt;
        velocity[k * 3 + 1] -= 2.5 * dt;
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
