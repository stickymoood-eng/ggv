/** Drives the rally car round a location: used by the tests, the demo key, and later for the drone to follow */
import * as THREE from "three";
import type { RallyCar, RallyInput } from "./physics";
import { SURFACES } from "./surfaces";
import type { StageWorld } from "./world";

export class Autopilot {
  private index = 0;
  constructor(private readonly world: StageWorld, private readonly pace = 0.7) {}

  drive(car: RallyCar): RallyInput {
    const path = this.world.stage.path;
    const n = path.length;
    // Nearest point ahead of the last one (a global search after a reset)
    let best = Infinity;
    let at = this.index;
    for (let o = -10; o <= 30; o++) {
      const i = (this.index + o + n) % n;
      const d = (path[i].x - car.position.x) ** 2 + (path[i].z - car.position.z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    if (best > 900) {
      for (let i = 0; i < n; i++) {
        const d = (path[i].x - car.position.x) ** 2 + (path[i].z - car.position.z) ** 2;
        if (d < best) {
          best = d;
          at = i;
        }
      }
    }
    this.index = at;
    const speed = car.velocity.length();
    const ahead = path[(at + Math.round((4 + speed * 0.45) / 2)) % n];
    const local = new THREE.Vector3(ahead.x - car.position.x, 0, ahead.z - car.position.z).applyQuaternion(car.quaternion.clone().invert());
    const angle = Math.atan2(local.x, -local.z);
    const curvature = (2 * Math.sin(angle)) / Math.max(1, Math.hypot(local.x, local.z));
    const steer = Math.max(-1, Math.min(1, Math.atan(curvature * 2.55) / 0.55 + angle * 0.35));

    // Slowest speed allowed by the corners ahead, given what the surface can brake and corner at
    let limit = 55;
    for (let o = 0; o < 60; o += 2) {
      const a = path[(at + o) % n];
      const b = path[(at + o + 5) % n];
      const c = path[(at + o + 10) % n];
      const turn = Math.abs(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z));
      const wrapped = Math.min(turn, Math.PI * 2 - turn);
      const k = wrapped / Math.max(2, Math.hypot(c.x - a.x, c.z - a.z) / 2);
      const mu = SURFACES[a.surface].mu * this.pace;
      const corner = Math.sqrt((mu * 9.81) / Math.max(k, 0.002));
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * mu * 9.81 * 0.8 * o * 2));
    }
    limit = Math.max(6, limit);
    const forward = car.forwardSpeed();
    return {
      throttle: forward < limit ? Math.min(1, (limit - forward) / 3 + 0.15) * (1 - Math.min(0.6, Math.abs(angle))) : 0,
      brake: forward > limit + 1.5 ? Math.min(1, (forward - limit) / 6) : 0,
      steer,
      handbrake: false,
    };
  }
}
