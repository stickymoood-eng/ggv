/** Surfaces the rally car knows. The numbers are estimates chosen for feel, not measured tyre data. */
export type SurfaceId = "asphalt" | "gravel" | "dirt" | "mud" | "grass" | "sand" | "water";

export interface Surface {
  name: string;
  /** Peak friction coefficient */
  mu: number;
  /** Slip ratio and slip angle (rad) at the peak: loose ground peaks late */
  slipPeak: number;
  anglePeak: number;
  /** Shape of the curve past the peak: near 1 stays flat (forgiving slides), higher drops off */
  shape: number;
  /** Rolling resistance coefficient */
  rolling: number;
  /** Bump height (m) */
  roughness: number;
  colour: number;
}

export const SURFACES: Record<SurfaceId, Surface> = {
  asphalt: { name: "Asphalt", mu: 1.15, slipPeak: 0.09, anglePeak: 0.12, shape: 1.45, rolling: 0.014, roughness: 0.001, colour: 0x3c3f44 },
  gravel: { name: "Gravel", mu: 0.74, slipPeak: 0.2, anglePeak: 0.24, shape: 1.15, rolling: 0.03, roughness: 0.012, colour: 0x9a8e7a },
  dirt: { name: "Dirt", mu: 0.8, slipPeak: 0.16, anglePeak: 0.2, shape: 1.2, rolling: 0.035, roughness: 0.01, colour: 0x8a6440 },
  mud: { name: "Mud", mu: 0.46, slipPeak: 0.3, anglePeak: 0.31, shape: 1.08, rolling: 0.12, roughness: 0.018, colour: 0x4a3524 },
  grass: { name: "Grass", mu: 0.52, slipPeak: 0.14, anglePeak: 0.18, shape: 1.3, rolling: 0.065, roughness: 0.014, colour: 0x4f7a3a },
  sand: { name: "Sand", mu: 0.56, slipPeak: 0.28, anglePeak: 0.28, shape: 1.08, rolling: 0.15, roughness: 0.012, colour: 0xc9ad74 },
  water: { name: "Water", mu: 0.36, slipPeak: 0.22, anglePeak: 0.24, shape: 1.15, rolling: 0.2, roughness: 0.006, colour: 0x3f5f78 },
};
