/**
 * FPV drone physics (src/lib/drone/physics.ts): rates, hover, motor lag, which way each stick turns the quad,
 * acro versus angle mode, drag-limited speed, ground effect and crashes. Flat ground at height 0.
 *
 *   npx tsx scripts/verify/verify-drone.ts
 */
import * as THREE from "three";
import { actualRateDegS, DEFAULT_RATES, DRONE_DT, DRONE_PRESETS, DronePhysics, type DroneSticks, type DroneWorld } from "../../src/lib/drone/physics";

let failed = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed++;
}

const flat: DroneWorld = { groundAt: () => 0 };
const sticks = (s: Partial<DroneSticks> = {}): DroneSticks => ({ throttle: 0, roll: 0, pitch: 0, yaw: 0, ...s });
function fly(d: DronePhysics, seconds: number, s: DroneSticks, world = flat): void {
  for (let i = 0; i < Math.round(seconds / DRONE_DT); i++) d.step(s, world);
}
function airborne(id: keyof typeof DRONE_PRESETS = "freestyle5", height = 50): DronePhysics {
  const d = new DronePhysics(DRONE_PRESETS[id]);
  d.reset(0, 0, 0);
  d.position.y = height;
  d.onGround = false;
  d.armed = true;
  return d;
}
const axis = (d: DronePhysics, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(d.quaternion);

check("full stick gives the max rate", Math.abs(actualRateDegS(1, DEFAULT_RATES) - 670) < 1e-6);
check("rates are odd about centre", actualRateDegS(-0.5, DEFAULT_RATES) === -actualRateDegS(0.5, DEFAULT_RATES));

for (const id of Object.keys(DRONE_PRESETS) as (keyof typeof DRONE_PRESETS)[]) {
  const p = DRONE_PRESETS[id];
  const hover = ((p.massKg * 9.81) / (4 * p.maxThrustPerMotorN)) ** (1 / 1.35);
  const d = airborne(id);
  fly(d, 3, sticks({ throttle: hover }));
  check(`${id}: hover throttle holds height`, Math.abs(d.velocity.y) < 0.5, `throttle ${hover.toFixed(2)}, vy ${d.velocity.y.toFixed(2)}`);

  const r = airborne(id);
  fly(r, 0.15, sticks({ throttle: hover, roll: 0.5 }));
  const want = actualRateDegS(0.5, DEFAULT_RATES);
  const got = (-r.omega.z * 180) / Math.PI;
  check(`${id}: roll rate follows the stick`, Math.abs(got - want) < want * 0.15, `${got.toFixed(0)} of ${want.toFixed(0)} deg/s`);
}

{
  const d = airborne();
  d.step(sticks({ throttle: 1 }), flat);
  const first = d.motors[0];
  fly(d, 0.2, sticks({ throttle: 1 }));
  check("motors spool with lag", first < 0.2 && d.motors[0] > 0.95, `${first.toFixed(2)} then ${d.motors[0].toFixed(2)}`);
}
{
  const roll = airborne();
  fly(roll, 0.2, sticks({ throttle: 0.4, roll: 0.3 }));
  check("roll right drops the right side", axis(roll, 1, 0, 0).y < -0.1);
  const pitch = airborne();
  fly(pitch, 0.2, sticks({ throttle: 0.4, pitch: 0.3 }));
  check("pitch forward drops the nose", axis(pitch, 0, 0, -1).y < -0.1);
  const yaw = airborne();
  fly(yaw, 0.2, sticks({ throttle: 0.4, yaw: 0.3 }));
  check("yaw right turns the nose right", axis(yaw, 0, 0, -1).x > 0.1);
  fly(pitch, 1, sticks({ throttle: 0.4 }));
  check("tilted nose down it flies forward", pitch.velocity.z < -1);
}
{
  const acro = airborne();
  fly(acro, 0.3, sticks({ throttle: 0.4, roll: 0.3 }));
  fly(acro, 1, sticks({ throttle: 0.4 }));
  check("acro holds the bank with the stick centred", axis(acro, 1, 0, 0).y < -0.2);
  const angle = airborne();
  angle.angleMode = true;
  fly(angle, 0.5, sticks({ throttle: 0.4, roll: 0.8 }));
  fly(angle, 1, sticks({ throttle: 0.4 }));
  check("angle mode levels itself", Math.abs(axis(angle, 1, 0, 0).y) < 0.05);
}
{
  const d = airborne("freestyle5", 2000);
  d.angleMode = true;
  fly(d, 8, sticks({ throttle: 0.55, pitch: 1 }));
  const speed = Math.hypot(d.velocity.x, d.velocity.z) * 3.6;
  check("drag limits level speed", speed > 60 && speed < 200, `${speed.toFixed(0)} km/h`);
}
{
  const low = airborne("freestyle5", 0.05);
  const high = airborne("freestyle5", 20);
  fly(low, 0.05, sticks({ throttle: 0.25 }));
  fly(high, 0.05, sticks({ throttle: 0.25 }));
  check("ground effect adds lift near the ground", low.velocity.y > high.velocity.y);
}
{
  const drop = airborne("freestyle5", 10);
  drop.armed = false;
  fly(drop, 3, sticks());
  check("a long fall is a crash", drop.crashed);
  const rest = new DronePhysics();
  rest.reset(0, 0, 0);
  rest.armed = true;
  fly(rest, 2, sticks());
  check("armed at zero throttle it stays put", !rest.crashed && rest.position.y < 0.1 && rest.velocity.length() < 0.05);
  fly(rest, 1, sticks({ throttle: 0.5 }));
  check("throttle takes off", rest.position.y > 1 && !rest.crashed, `${rest.position.y.toFixed(1)} m`);
  const wall = airborne();
  wall.velocity.set(0, 0, -10);
  fly(wall, 0.5, sticks({ throttle: 0.3 }), { groundAt: () => 0, hitsObstacle: (p) => p.z < -2 });
  check("hitting an obstacle at speed is a crash", wall.crashed);
}

console.log(failed ? `\n${failed} drone check(s) failed` : "\nAll drone checks passed");
process.exit(failed ? 1 : 0);
