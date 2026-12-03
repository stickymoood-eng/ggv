/**
 * Drone mode inside a drive: V switches between the car and the quad. While it is on, the car is neither stepped nor
 * drawn by the camera rig; this class flies the quad and places the game's camera. Free practice only.
 */
import * as THREE from "three";
import { DroneAudio } from "./audio";
import { DroneCourse } from "./course";
import { KeyboardSticks, loadRadioMap, padSticks, RadioCalibration, saveRadioMap, type DronePad, type RadioMap } from "./input";
import { DronePhysics, DRONE_PRESETS, type DronePresetId, type DroneSticks, type DroneWorld } from "./physics";

/** Upward tilt of the FPV camera */
const CAMERA_TILT_RAD = (25 * Math.PI) / 180;
const FPV_FOV = 100;

export interface DroneHost {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The car's pose: the quad takes off beside it, facing the same way (the car's nose is +Z) */
  carPose(): { position: THREE.Vector3; quaternion: THREE.Quaternion };
  groundAt(x: number, z: number, probeY: number): number | null;
  /** True while a drive is on screen; V is left alone in menus */
  driving(): boolean;
  /** Why drone mode cannot fly now, or null */
  refusal(): string | null;
}

export class DroneMode {
  active = false;
  readonly physics = new DronePhysics();
  private presetId: DronePresetId = "freestyle5";
  private chase = false;
  private readonly keys = new KeyboardSticks();
  private readonly audio = new DroneAudio();
  private readonly course = new DroneCourse();
  private radioMap: RadioMap = loadRadioMap();
  private calibration: RadioCalibration | null = null;
  private radioSeen = false;
  private osd: HTMLDivElement | null = null;
  private message = "";
  private messageS = 0;
  private savedFov = 60;
  private savedNear = 0.12;
  private readonly spawn = new THREE.Vector3();
  private heading = 0;
  private readonly world: DroneWorld;
  private readonly tmp = new THREE.Vector3();
  private readonly tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), CAMERA_TILT_RAD);
  private body: THREE.Group | null = null;

  constructor(private readonly host: DroneHost) {
    this.world = {
      groundAt: (x, z, y) => host.groundAt(x, z, y),
      hitsObstacle: (p, r) => this.course.hits(p, r),
    };
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("blur", this.onBlur);
  }

  toggle(): void {
    if (this.active) this.exit();
    else this.enter();
  }

  private enter(): void {
    const why = this.host.refusal();
    if (why) {
      this.toast(why);
      return;
    }
    const car = this.host.carPose();
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion).setY(0).normalize();
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    this.heading = Math.atan2(-forward.x, -forward.z);
    const place = (ahead: number, side: number) => {
      const p = car.position.clone().addScaledVector(forward, ahead).addScaledVector(right, side);
      p.y = this.host.groundAt(p.x, p.z, car.position.y + 20) ?? car.position.y;
      return p;
    };
    this.spawn.copy(place(4, 0));
    this.course.build(place, this.heading);
    this.host.scene.add(this.course.group);
    this.body = buildQuad();
    this.host.scene.add(this.body);
    this.active = true;
    // The keyboard starts self-levelled; a radio flies acro (frame() switches when it first sees one)
    this.physics.angleMode = true;
    this.radioSeen = false;
    this.savedFov = this.host.camera.fov;
    this.savedNear = this.host.camera.near;
    this.keys.reset();
    this.respawn();
    this.audio.start();
    this.showOsd();
  }

  exit(): void {
    if (!this.active) return;
    this.active = false;
    this.calibration = null;
    this.host.scene.remove(this.course.group);
    this.course.dispose();
    if (this.body) {
      this.host.scene.remove(this.body);
      this.body.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.body = null;
    }
    this.host.camera.fov = this.savedFov;
    this.host.camera.near = this.savedNear;
    this.host.camera.updateProjectionMatrix();
    this.audio.stop();
    this.keys.reset();
    delete document.documentElement.dataset.droneMode;
    this.osd?.remove();
    this.osd = null;
  }

  private respawn(): void {
    this.physics.reset(this.spawn.x, this.spawn.y, this.spawn.z, this.heading);
    this.keys.reset();
    this.course.next = 0;
    this.course.passed = 0;
  }

  /** One frame while the drive is running; `frozen` (pause menu) holds the quad still and silent */
  frame(dtS: number, pads: readonly (DronePad | null)[], frozen: boolean, volume: number): void {
    const pad = pads.find((p): p is DronePad => !!p && p.axes.length >= 4) ?? null;
    const isRadio = !!pad && pad.mapping !== "standard";
    if (isRadio && !this.radioSeen) {
      // A radio flies acro; the keyboard starts self-levelled
      this.radioSeen = true;
      this.physics.angleMode = false;
    }
    let sticks: DroneSticks = this.keys.read(frozen ? 0 : dtS);
    const fromPad = pad ? padSticks(pad, this.radioMap) : null;
    const keyboardBusy = this.keys.held.size > 0 || sticks.throttle > 0;
    if (fromPad && (isRadio || !keyboardBusy)) sticks = fromPad;

    if (this.calibration) {
      if (pad) this.calibration.feed(pad.axes, dtS * 1000);
      if (this.calibration.result) {
        this.radioMap = this.calibration.result;
        saveRadioMap(this.radioMap);
        this.calibration = null;
        this.toast("Radio calibrated");
      }
    } else if (!frozen) {
      const d = this.physics;
      // Arming needs the throttle down, as on a real quad
      if (!d.armed && !d.crashed && sticks.throttle < 0.05) d.armed = true;
      d.update(dtS, sticks, this.world);
      this.course.track(d.position);
      if (d.position.y < this.spawn.y - 80) this.respawn();
    }

    this.placeCamera();
    const d = this.physics;
    this.audio.update(d.motors, d.preset.maxRpm, d.velocity.length(), frozen || this.calibration ? 0 : volume);
    this.messageS = Math.max(0, this.messageS - dtS);
    this.drawOsd(sticks, frozen, pad);
  }

  private placeCamera(): void {
    const { camera } = this.host;
    const d = this.physics;
    if (this.body) {
      this.body.position.copy(d.position);
      this.body.quaternion.copy(d.quaternion);
      this.body.scale.setScalar(d.preset.armM / 0.078);
      this.body.visible = this.chase;
    }
    if (this.chase) {
      this.tmp.set(0, 0, 1).applyQuaternion(d.quaternion).setY(0).normalize();
      camera.position.copy(d.position).addScaledVector(this.tmp, 2.2);
      camera.position.y += 0.8;
      camera.up.set(0, 1, 0);
      camera.lookAt(d.position);
    } else {
      camera.position.copy(d.position).add(this.tmp.set(0, 0.03, -0.04).applyQuaternion(d.quaternion));
      camera.quaternion.copy(d.quaternion).multiply(this.tilt);
    }
    if (camera.fov !== FPV_FOV || camera.near !== 0.05) {
      camera.fov = FPV_FOV;
      camera.near = 0.05;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "KeyV") {
      if (!this.host.driving()) return;
      e.stopImmediatePropagation();
      if (!e.repeat) this.toggle();
      return;
    }
    if (!this.active || e.code === "Escape") return;
    // Everything else belongs to the drone while it flies, so the parked car's keys do nothing
    e.stopImmediatePropagation();
    e.preventDefault();
    this.keys.held.add(e.code);
    this.audio.start();
    if (e.repeat) return;
    if (e.code === "KeyR") this.respawn();
    else if (e.code === "KeyC") this.chase = !this.chase;
    else if (e.code === "Digit1") this.setPreset("freestyle5");
    else if (e.code === "Digit2") this.setPreset("cinewhoop35");
    else if (e.code === "Digit3") this.physics.angleMode = !this.physics.angleMode;
    else if (e.code === "Digit0") {
      this.calibration = this.calibration ? null : new RadioCalibration();
      this.physics.armed = false;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.held.delete(e.code);
  };

  private readonly onBlur = () => this.keys.held.clear();

  private setPreset(id: DronePresetId): void {
    this.presetId = id;
    this.physics.preset = DRONE_PRESETS[id];
    this.respawn();
  }

  private toast(text: string): void {
    this.message = text;
    this.messageS = 2.5;
    if (!this.active) {
      const el = document.createElement("div");
      el.textContent = text;
      el.style.cssText = "position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:60;padding:8px 14px;border-radius:8px;background:#000c;color:#fff;font:14px system-ui";
      document.body.appendChild(el);
      window.setTimeout(() => el.remove(), 2500);
    }
  }

  private showOsd(): void {
    document.documentElement.dataset.droneMode = "on";
    const el = document.createElement("div");
    el.id = "drone-osd";
    el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:20;color:#fff;font:600 14px ui-monospace,monospace;text-shadow:0 1px 3px #000;white-space:pre;display:flex;flex-direction:column;justify-content:space-between;align-items:center;padding:16px;text-align:center";
    el.append(document.createElement("div"), document.createElement("div"), document.createElement("div"));
    document.body.appendChild(el);
    this.osd = el;
  }

  private drawOsd(s: DroneSticks, frozen: boolean, pad: DronePad | null): void {
    if (!this.osd) return;
    this.osd.style.display = frozen ? "none" : "flex";
    const d = this.physics;
    const [top, middle, bottom] = this.osd.children as unknown as HTMLDivElement[];
    top.textContent = `${DRONE_PRESETS[this.presetId].name}  |  ${d.angleMode ? "ANGLE" : "ACRO"}  |  GATES ${this.course.passed}`;
    middle.textContent = this.calibration
      ? pad
        ? `RADIO CALIBRATION\n${this.calibration.prompt}`
        : "RADIO CALIBRATION\nNo radio found: plug it in and move a stick"
      : d.crashed
        ? "CRASHED - press R"
        : !d.armed
          ? "Lower the throttle to arm"
          : this.messageS > 0
            ? this.message
            : "+";
    const alt = d.position.y - this.spawn.y;
    bottom.textContent =
      `${(d.velocity.length() * 3.6).toFixed(0)} km/h   ALT ${alt.toFixed(1)} m   THR ${(s.throttle * 100).toFixed(0)}%\n` +
      "W/S throttle  A/D yaw  Arrows pitch/roll  Space cut\n" +
      "V car  R reset  C view  1/2 drone  3 acro/angle  0 calibrate radio";
  }

  dispose(): void {
    this.exit();
    this.audio.dispose();
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.onBlur);
  }
}

/** A plain quad for the chase view */
function buildQuad(): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
  const prop = new THREE.MeshBasicMaterial({ color: 0x33ddff, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.12), dark));
  for (const x of [-0.078, 0.078])
    for (const z of [-0.078, 0.078]) {
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10), dark);
      motor.position.set(x, 0.01, z);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.064, 20), prop);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(x, 0.025, z);
      g.add(motor, disc);
    }
  return g;
}
