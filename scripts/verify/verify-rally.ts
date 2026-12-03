/** Rally car physics (src/lib/rally): rest, surfaces, handbrake, jumps, barriers, and a driven lap of every location */
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { Autopilot } from "../../src/lib/rally/autopilot";
import { RallyCar, type RallyInput, type RallyWorld } from "../../src/lib/rally/physics";
import { buildCircuit, buildStage, LOCATIONS } from "../../src/lib/rally/stages";
import type { SurfaceId } from "../../src/lib/rally/surfaces";
import { StageWorld } from "../../src/lib/rally/world";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
};

const plane = (surface: SurfaceId, height: (x: number, z: number) => number = () => 0): RallyWorld => ({
  ground: (x, z, out) => {
    out.y = height(x, z);
    out.normal.set(height(x - 0.5, z) - height(x + 0.5, z), 1, height(x, z - 0.5) - height(x, z + 0.5)).normalize();
    out.surface = surface;
    return out;
  },
  collide: () => null,
});
const input = (o: Partial<RallyInput> = {}): RallyInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...o });
const fresh = (world: RallyWorld, seconds = 1.5) => {
  const car = new RallyCar();
  car.reset(0, 0, 0, 0);
  car.update(seconds, input(), world);
  return car;
};
const run = (car: RallyCar, world: RallyWorld, seconds: number, i: RallyInput) => car.update(seconds, i, world);
const upright = (car: RallyCar) => new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion).y;

{
  const world = plane("asphalt");
  const car = fresh(world, 3);
  const load = car.wheels.reduce((s, w) => s + w.load, 0);
  check("rests still on its wheels", car.velocity.length() < 0.05 && upright(car) > 0.999, `speed ${car.velocity.length().toFixed(3)}`);
  check("the four loads carry the weight", Math.abs(load - 1260 * 9.81) < 400, `${load.toFixed(0)} N`);
}

const surfaces: SurfaceId[] = ["asphalt", "gravel", "mud"];
const to100: number[] = [];
const braking: number[] = [];
const cornering: number[] = [];
for (const s of surfaces) {
  const world = plane(s);
  const car = fresh(world);
  let t = 0;
  while (car.forwardSpeed() < 100 / 3.6 && t < 40) {
    run(car, world, 0.05, input({ throttle: 1 }));
    t += 0.05;
  }
  to100.push(t);
  const from = car.position.clone();
  let b = 0;
  while (car.forwardSpeed() > 0.5 && b < 20) {
    run(car, world, 0.05, input({ brake: 0.8 }));
    b += 0.05;
  }
  braking.push(car.position.distanceTo(from));
  const turn = fresh(world);
  let peak = 0;
  for (let i = 0; i < 160; i++) {
    run(turn, world, 0.05, input({ throttle: turn.forwardSpeed() < 18 ? 0.6 : 0.1, steer: 0.45 }));
    if (i > 100) peak = Math.max(peak, Math.abs(turn.omega.y) * turn.velocity.length());
  }
  cornering.push(peak / 9.81);
  console.log(`     ${s}: 0-100 km/h ${t.toFixed(1)} s, braking ${braking.at(-1)!.toFixed(0)} m, cornering ${cornering.at(-1)!.toFixed(2)} g`);
}
check("asphalt accelerates, then gravel, then mud", to100[0] < to100[1] && to100[1] < to100[2]);
check("0-100 on asphalt is rally-car quick", to100[0] > 3 && to100[0] < 6.5, `${to100[0].toFixed(1)} s`);
check("braking distance grows as grip falls", braking[0] < braking[1] && braking[1] < braking[2]);
check("cornering force falls with grip", cornering[0] > cornering[1] && cornering[1] > cornering[2]);

{
  const world = plane("gravel");
  const yaw = (handbrake: boolean) => {
    const car = fresh(world);
    run(car, world, 3.5, input({ throttle: 1 }));
    let turned = 0;
    for (let i = 0; i < 30; i++) {
      run(car, world, 0.05, input({ steer: 0.7, handbrake }));
      turned += Math.abs(car.omega.y) * 0.05;
    }
    return turned;
  };
  const [plain, pulled] = [yaw(false), yaw(true)];
  check("the handbrake swings the tail round", pulled > plain * 1.15, `${plain.toFixed(2)} rad without, ${pulled.toFixed(2)} with`);
}

{
  const ramp = plane("gravel", (_x, z) => (z < -40 && z > -52 ? (-40 - z) * 0.12 : 0));
  const car = fresh(ramp);
  let air = 0;
  let worst = 1;
  for (let i = 0; i < 240; i++) {
    run(car, ramp, 0.025, input({ throttle: 0.8 }));
    if (car.wheels.every((w) => !w.contact)) air += 0.025;
    worst = Math.min(worst, upright(car));
  }
  check("jumps off a ramp and lands on its wheels", air > 0.25 && upright(car) > 0.97 && worst > 0.7, `${air.toFixed(2)} s in the air`);
}

for (const location of LOCATIONS) {
  const stage = "track" in location
    ? buildCircuit(location.id, location.name, JSON.parse(readFileSync(`public/tracks/${location.track}/track_data.json`, "utf8")))
    : buildStage(location.id);
  const world = new StageWorld(stage);
  const car = new RallyCar();
  const start = world.startAt(0);
  car.reset(start.x, start.y, start.z, start.heading);
  const pilot = new Autopilot(world, 0.6);
  const n = stage.path.length;
  let last = 0;
  let progress = 0;
  let t = 0;
  let off = 0;
  let minUp = 1;
  while (progress < n && t < 600) {
    car.update(1 / 60, pilot.drive(car), world);
    t += 1 / 60;
    const i = world.indexAt(car.position.x, car.position.z);
    if (i < 0) {
      off += 1 / 60;
      continue;
    }
    const delta = ((i - last + n * 1.5) % n) - n / 2;
    if (Math.abs(delta) < 40) {
      progress += delta;
      last = i;
    }
    minUp = Math.min(minUp, upright(car));
  }
  check(`${location.name}: the autopilot completes a lap upright`, progress >= n && minUp > 0.5 && off < 3, `${(stage.path.reduce((s, p, i) => s + Math.hypot(stage.path[(i + 1) % n].x - p.x, stage.path[(i + 1) % n].z - p.z), 0) / 1000).toFixed(2)} km in ${t.toFixed(0)} s, ${((100 * progress) / n).toFixed(0)}%`);
}

{
  const world = new StageWorld(buildCircuit("monaco", "Monaco", JSON.parse(readFileSync("public/tracks/outline_monaco/track_data.json", "utf8"))));
  const car = new RallyCar();
  const start = world.startAt(5);
  car.reset(start.x, start.y, start.z, start.heading);
  let furthest = 0;
  for (let i = 0; i < 160; i++) {
    car.update(0.025, input({ throttle: 1, steer: 0.4 }), world);
    const at = world.project(car.position.x, car.position.z, Math.max(0, world.indexAt(car.position.x, car.position.z)));
    furthest = Math.max(furthest, Math.abs(at.lateral) - Math.max(at.point.wallLeft, at.point.wallRight));
  }
  check("a barrier keeps the car in", furthest < 0.1, `${furthest.toFixed(2)} m past`);
}

console.log(failures ? `\n${failures} rally check(s) failed` : "\nAll rally checks passed");
process.exit(failures ? 1 : 0);
