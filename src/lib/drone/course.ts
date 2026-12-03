/** A short gate course laid out ahead of where the drone takes off, with its collision test */
import * as THREE from "three";

const GATE_W = 3;
const GATE_H = 2.2;
const BAR = 0.18;

export class DroneCourse {
  readonly group = new THREE.Group();
  private readonly boxes: { inverse: THREE.Matrix4; half: THREE.Vector3 }[] = [];
  private readonly gates: { inverse: THREE.Matrix4; wasAhead: boolean }[] = [];
  private readonly local = new THREE.Vector3();
  private readonly material = new THREE.MeshBasicMaterial({ color: 0xffb000 });
  next = 0;
  passed = 0;

  /** `at(distance, side)`: the ground point that far ahead of the start and that far to the right */
  build(at: (ahead: number, side: number) => THREE.Vector3, headingRad: number): void {
    this.dispose();
    const layout: [number, number, number][] = [
      [14, 0, 0],
      [30, 2.5, 0],
      [46, -2.5, 1.2],
      [62, 0, 0],
      [80, 3, 2],
    ];
    for (const [ahead, side, lift] of layout) {
      const gate = new THREE.Group();
      gate.position.copy(at(ahead, side));
      gate.rotation.y = headingRad;
      const bar = (w: number, h: number, x: number, y: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, BAR), this.material);
        mesh.position.set(x, y, 0);
        gate.add(mesh);
        mesh.updateWorldMatrix(true, false);
      };
      const top = lift + GATE_H;
      bar(BAR, top, -GATE_W / 2, top / 2);
      bar(BAR, top, GATE_W / 2, top / 2);
      bar(GATE_W + BAR, BAR, 0, top);
      if (lift > 0) bar(GATE_W, BAR, 0, lift);
      this.group.add(gate);
      gate.updateWorldMatrix(true, true);
      for (const child of gate.children as THREE.Mesh<THREE.BoxGeometry>[]) {
        const { width, height, depth } = child.geometry.parameters;
        this.boxes.push({ inverse: child.matrixWorld.clone().invert(), half: new THREE.Vector3(width / 2, height / 2, depth / 2) });
      }
      const opening = new THREE.Object3D();
      opening.position.set(0, lift + GATE_H / 2, 0);
      gate.add(opening);
      opening.updateWorldMatrix(true, false);
      this.gates.push({ inverse: opening.matrixWorld.clone().invert(), wasAhead: false });
    }
    this.next = 0;
    this.passed = 0;
  }

  hits(p: THREE.Vector3, radius: number): boolean {
    return this.boxes.some(({ inverse, half }) => {
      const l = this.local.copy(p).applyMatrix4(inverse);
      return Math.abs(l.x) < half.x + radius && Math.abs(l.y) < half.y + radius && Math.abs(l.z) < half.z + radius;
    });
  }

  /** Counts the next gate when the drone crosses its opening */
  track(p: THREE.Vector3): void {
    const gate = this.gates[this.next];
    if (!gate) return;
    const l = this.local.copy(p).applyMatrix4(gate.inverse);
    const inOpening = Math.abs(l.x) < GATE_W / 2 && Math.abs(l.y) < GATE_H / 2;
    if (gate.wasAhead && l.z <= 0 && inOpening) {
      this.passed++;
      this.next = (this.next + 1) % this.gates.length;
    }
    gate.wasAhead = l.z > 0 && l.z < 6;
  }

  get count(): number {
    return this.gates.length;
  }

  dispose(): void {
    for (const gate of this.group.children) for (const m of gate.children) (m as THREE.Mesh).geometry?.dispose();
    this.group.clear();
    this.boxes.length = 0;
    this.gates.length = 0;
  }
}
