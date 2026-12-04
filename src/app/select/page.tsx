import type { Metadata } from "next";
import { HomeScreen } from "@/components/select/HomeScreen";

export const metadata: Metadata = { title: "Choose your mode", alternates: { canonical: "/select" } };

/**
 * The game's landing page — a dark purple / cyan gaming-themed mode selector.
 * Two prominent cards (F1 Racing, FPV Drone) with keyboard shortcuts, neon accents
 * and glass-panel design. No sub-menus: pick a mode and go.
 */
export default function SelectPage() {
  return <HomeScreen />;
}
