import type { Metadata } from "next";
import { HomeScreen } from "@/components/select/HomeScreen";

export const metadata: Metadata = {
  title: "GGV — SIM Racing",
  alternates: { canonical: "/" },
};

/**
 * The game's main landing page — a dark purple / cyan gaming-themed mode selector.
 * Two prominent cards (F1 Racing, FPV Drone) with keyboard shortcuts, neon accents
 * and glass-panel design. No sub-menus: pick a mode and go.
 *
 * The original car/circuit browser lives at /browse.
 */
export default function HomePage() {
  return <HomeScreen />;
}
