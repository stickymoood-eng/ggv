/** The go-kart game loop: kart physics, PBR rendering, kart audio */
import * as THREE from "three";
import { withBasePath } from "@/lib/base-path";
import { DroneMode } from "@/lib/drone/mode";
import { KartAudio } from "./kart-audio";
import { Autopilot } from "./autopilot";
import { KART, KartCar } from "./kart-physics";
import type { RallyInput } from "./physics";
import { buildKartModel, buildSpray, buildStageScene, setupLighting, updateShadowCamera, QUALITY_HIGH } from "./render-pbr";
import { buildCircuit, buildStage, LOCATIONS, type LocationId } from "./stages";
import { SURFACES } from "./surfaces";
import { StageWorld } from "./world";

export interface KartHud {
  kmh: number;
  rpm: number;
  surface: string;
  lapS: number;
  lastS: number | null;
  bestS: number | null;
  autopilot: boolean;
  fps: number;
}

export async function startKart(canvas: HTMLCanvasElement, id: LocationId, onHud: (hud: KartHud) => void, signal: AbortSignal): Promise<() => void> {
  const location = LOCATIONS.find((l) => l.id === id) ?? LOCATIONS[0];
  let country = "";
  let stage;
  if ("track" in location) {
    const response = await fetch(withBasePath(`/tracks/${location.track}/track_data.json`), { signal });
    if (!response.ok) throw new Error(`could not load ${location.name} (${response.status})`);
    const json = await response.json();
    country = json.metadata.country;
    stage = buildCircuit(location.id, location.name, json);
  } else stage = buildStage(location.id);
  if (signal.aborted) return () => {};
  const world = new StageWorld(stage);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 1200); // slightly wider FOV for kart — closer to ground

  const lighting = setupLighting(renderer, scene, id, QUALITY_HIGH);

  scene.add(buildStageScene(world, country, QUALITY_HIGH));
  const model = buildKartModel();
  scene.add(model.root);
  const spray = buildSpray();
  scene.add(spray.points);

  // The kart uses the same RallyCar interface for the spray/model update
  // but KartCar has the same shape (position, quaternion, velocity, wheels, etc.)
  const car = new KartCar();
  const audio = new KartAudio();
  const keys = new Set<string>();
  let autopilot: Autopilot | null = null;
  let view = 0;
  let steer = 0;
  let lapS = 0;
  let lastS: number | null = null;
  let bestS: number | null = null;
  let progress = 0;
  let lastIndex = 0;
  const n = stage.path.length;

  const reset = (index: number) => {
    const at = world.startAt(index);
    car.reset(at.x, at.y, at.z, at.heading);
    lastIndex = index;
    steer = 0;
  };
  reset(0);
  const cameraPosition = car.position.clone().add(new THREE.Vector3(0, 1.5, 4).applyQuaternion(car.quaternion));

  // FPV drone mode (V key): flies the quad while the kart is parked
  const droneMode = new DroneMode({
    scene,
    camera,
    carPose: () => ({ position: car.position, quaternion: car.quaternion }),
    groundAt: (x, _z, _probeY) => world.height(x, _z),
    driving: () => true,
    refusal: () => null,
  });

  const handled = new Set(["KeyW", "KeyS", "KeyA", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyC", "KeyR", "KeyT"]);
  const onKeyDown = (e: KeyboardEvent) => {
    audio.start();
    if (droneMode.active && e.code !== "KeyV") return;
    if (!handled.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === "KeyC") view = (view + 1) % 3;
    if (e.code === "KeyR") reset(Math.max(0, world.indexAt(car.position.x, car.position.z)));
    if (e.code === "KeyT") autopilot = autopilot ? null : new Autopilot(world);
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  const onPointer = () => audio.start();
  const onVisibility = () => (document.hidden ? audio.suspend() : undefined);
  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  window.addEventListener("pointerdown", onPointer);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", onVisibility);
  resize();

  const readInput = (dt: number): RallyInput => {
    if (autopilot) return autopilot.drive(car as any);
    const held = (...codes: string[]) => codes.some((c) => keys.has(c));
    const target = (held("KeyD", "ArrowRight") ? 1 : 0) - (held("KeyA", "ArrowLeft") ? 1 : 0);
    // Kart steering is more direct than rally
    const lock = 1 / (1 + car.velocity.length() / 25);
    const rate = (target === 0 ? 8 : 4) * dt;
    steer += Math.max(-rate, Math.min(rate, target * lock - steer));
    const input: RallyInput = { throttle: held("KeyW", "ArrowUp") ? 1 : 0, brake: held("KeyS", "ArrowDown") ? 1 : 0, steer, handbrake: held("Space") };
    const pad = navigator.getGamepads?.().find((p) => p?.mapping === "standard");
    if (pad) {
      const axis = Math.abs(pad.axes[0]) > 0.08 ? pad.axes[0] : 0;
      if (axis) input.steer = axis * Math.abs(axis) * 0.5 + axis * 0.5;
      input.throttle = Math.max(input.throttle, pad.buttons[7]?.value ?? 0);
      input.brake = Math.max(input.brake, pad.buttons[6]?.value ?? 0);
      input.handbrake ||= !!pad.buttons[0]?.pressed;
    }
    return input;
  };

  let previous = performance.now();
  let hudAt = 0;
  let fps = 60;
  renderer.setAnimationLoop((now) => {
    const elapsed = Math.max(0, (now - previous) / 1000);
    previous = now;
    const dt = Math.min(0.05, elapsed);
    if (dt <= 0) return;

    // While the quad flies, the kart is parked
    if (droneMode.active) {
      const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p);
      droneMode.frame(dt, pads, false, 0.8);
      audio.update(car, 0);
      updateShadowCamera(lighting.sun, droneMode.physics.position);
      renderer.render(scene, camera);
      return;
    }

    car.update(dt, readInput(dt), world);
    if (car.position.y < world.height(car.position.x, car.position.z) - 8) reset(lastIndex);

    lapS += dt;
    const index = world.indexAt(car.position.x, car.position.z);
    if (index >= 0) {
      const delta = ((index - lastIndex + n * 1.5) % n) - n / 2;
      if (Math.abs(delta) < 40) {
        progress += delta;
        lastIndex = index;
        if (progress >= n) {
          lastS = lapS;
          bestS = bestS === null ? lapS : Math.min(bestS, lapS);
          lapS = 0;
          progress -= n;
        }
      }
    }

    // KartCar has the same shape as RallyCar for model/spray update
    model.update(car as any);
    spray.update(car as any, dt);
    audio.update(car, 0.8);
    updateShadowCamera(lighting.sun, car.position);

    const forward = car.forward();
    forward.y = 0;
    forward.normalize();
    if (view === 2) {
      // Cockpit: lower, further forward for kart
      camera.position.set(0, 0.42, -0.1).applyQuaternion(car.quaternion).add(car.position);
      camera.quaternion.copy(car.quaternion);
    } else {
      // Chase cam: closer and lower for kart
      const wanted = car.position.clone().addScaledVector(forward, view === 0 ? -3.8 : -7);
      wanted.y += view === 0 ? 1.2 : 3.5;
      cameraPosition.lerp(wanted, 1 - Math.exp(-dt * 9));
      cameraPosition.y = Math.max(cameraPosition.y, world.height(cameraPosition.x, cameraPosition.z) + 0.4);
      camera.position.copy(cameraPosition);
      camera.lookAt(car.position.x, car.position.y + 0.3, car.position.z);
    }
    renderer.render(scene, camera);

    fps += (1 / Math.max(elapsed, 1e-3) - fps) * 0.05;
    if (now - hudAt > 80) {
      hudAt = now;
      onHud({
        kmh: Math.round(car.velocity.length() * 3.6),
        rpm: car.rpm,
        surface: car.wheels.find((w) => w.contact)?.surface ? SURFACES[car.wheels.find((w) => w.contact)!.surface].name : "Airborne",
        lapS, lastS, bestS, autopilot: !!autopilot, fps: Math.round(fps),
      });
    }
  });

  return () => {
    renderer.setAnimationLoop(null);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("pointerdown", onPointer);
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", onVisibility);
    droneMode.dispose();
    audio.dispose();
    spray.dispose();
    lighting.dispose();
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material].flat()) m?.dispose();
    });
    renderer.dispose();
  };
}
