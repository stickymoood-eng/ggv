"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/*
 * GGV Home Screen — dark purple / cyan gaming aesthetic.
 *
 * Two large glass-panel mode cards (F1 Racing, FPV Drone) with neon accent borders, keyboard shortcuts,
 * and a subtle animated background grid. No sub-menus: the user picks a mode and goes straight to the game.
 *
 * The design follows the user's reference image: dark purple background, neon purple/cyan accent lines and glows,
 * semi-transparent panels, bold gaming typography, modern esports aesthetic.
 */

/* ─── Background animated grid ─── */
const GridBackground: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
    {/* Deep purple radial gradient base */}
    <div
      className="absolute inset-0"
      style={{
        background:
          "radial-gradient(ellipse 120% 80% at 50% 20%, rgba(90, 20, 180, 0.18) 0%, rgba(10, 8, 24, 0.95) 60%, #060412 100%)",
      }}
    />
    {/* Subtle perspective grid lines */}
    <svg className="absolute inset-0 h-full w-full opacity-[0.06]" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="grid-h" width="80" height="80" patternUnits="userSpaceOnUse">
          <path d="M 80 0 L 0 0 0 80" fill="none" stroke="rgba(155,48,255,0.6)" strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid-h)" />
    </svg>
    {/* Top glow streak */}
    <div
      className="absolute left-1/2 top-0 h-[2px] w-[60%] -translate-x-1/2"
      style={{
        background: "linear-gradient(90deg, transparent 0%, #9b30ff 30%, #00e5ff 70%, transparent 100%)",
        boxShadow: "0 0 40px 8px rgba(155,48,255,0.3), 0 0 80px 16px rgba(0,229,255,0.15)",
      }}
    />
    {/* Floating orbs — decorative */}
    <div
      className="absolute right-[10%] top-[15%] h-64 w-64 animate-pulse rounded-full"
      style={{
        background: "radial-gradient(circle, rgba(155,48,255,0.08) 0%, transparent 70%)",
        filter: "blur(60px)",
        animationDuration: "6s",
      }}
    />
    <div
      className="absolute bottom-[20%] left-[8%] h-48 w-48 animate-pulse rounded-full"
      style={{
        background: "radial-gradient(circle, rgba(0,229,255,0.06) 0%, transparent 70%)",
        filter: "blur(50px)",
        animationDuration: "8s",
        animationDelay: "2s",
      }}
    />
  </div>
);

/* ─── Neon border glow wrapper ─── */
const GlassCard: React.FC<{
  accent: "purple" | "cyan";
  focused?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ accent, focused, children, className = "" }) => {
  const colors = {
    purple: {
      border: focused ? "rgba(155, 48, 255, 0.7)" : "rgba(155, 48, 255, 0.3)",
      glow: focused
        ? "0 0 32px rgba(155, 48, 255, 0.5), 0 0 100px rgba(155, 48, 255, 0.15), inset 0 1px 0 rgba(155,48,255,0.2)"
        : "0 0 20px rgba(155, 48, 255, 0.2), inset 0 1px 0 rgba(155,48,255,0.1)",
      topLine: "linear-gradient(90deg, transparent, #9b30ff, #b366ff, #9b30ff, transparent)",
    },
    cyan: {
      border: focused ? "rgba(0, 229, 255, 0.7)" : "rgba(0, 229, 255, 0.3)",
      glow: focused
        ? "0 0 32px rgba(0, 229, 255, 0.5), 0 0 100px rgba(0, 229, 255, 0.15), inset 0 1px 0 rgba(0,229,255,0.2)"
        : "0 0 20px rgba(0, 229, 255, 0.2), inset 0 1px 0 rgba(0,229,255,0.1)",
      topLine: "linear-gradient(90deg, transparent, #00e5ff, #33ebff, #00e5ff, transparent)",
    },
  };
  const c = colors[accent];

  return (
    <div
      className={`group relative overflow-hidden rounded-2xl transition-all duration-300 ease-out ${className}`}
      style={{
        background: "rgba(10, 8, 24, 0.72)",
        backdropFilter: "blur(16px) saturate(1.4)",
        WebkitBackdropFilter: "blur(16px) saturate(1.4)",
        border: `1.5px solid ${c.border}`,
        boxShadow: c.glow,
      }}
    >
      {/* Top accent line */}
      <div
        className="absolute left-0 right-0 top-0 h-[1.5px]"
        style={{ background: c.topLine }}
      />
      {children}
    </div>
  );
};

/* ─── Keyboard shortcut badge ─── */
const KeyBadge: React.FC<{ label: string; accent: "purple" | "cyan" }> = ({ label, accent }) => (
  <kbd
    className={`inline-flex items-center justify-center rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tracking-wider transition-colors duration-200 ${
      accent === "purple"
        ? "border-lc-neon-purple/40 bg-lc-neon-purple/10 text-lc-neon-purple-hi"
        : "border-lc-neon-cyan/40 bg-lc-neon-cyan/10 text-lc-neon-cyan-hi"
    }`}
  >
    {label}
  </kbd>
);

/* ─── Mode icon (SVG) ─── */
const F1Icon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    {/* Simplified F1 car top-down silhouette */}
    <path
      d="M24 4 C22 4 20 6 19 10 L18 16 L14 18 L12 20 L12 28 L14 30 L18 32 L19 38 C20 42 22 44 24 44 C26 44 28 42 29 38 L30 32 L34 30 L36 28 L36 20 L34 18 L30 16 L29 10 C28 6 26 4 24 4Z"
      fill="currentColor"
      opacity="0.15"
    />
    <path
      d="M24 4 C22 4 20 6 19 10 L18 16 L14 18 L12 20 L12 28 L14 30 L18 32 L19 38 C20 42 22 44 24 44 C26 44 28 42 29 38 L30 32 L34 30 L36 28 L36 20 L34 18 L30 16 L29 10 C28 6 26 4 24 4Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      fill="none"
    />
    {/* Front wing */}
    <path d="M10 18 L14 18 M34 18 L38 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    {/* Rear wing */}
    <path d="M10 30 L14 30 M34 30 L38 30" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    {/* Wheels */}
    <rect x="10" y="17" width="3" height="6" rx="1" fill="currentColor" opacity="0.5" />
    <rect x="35" y="17" width="3" height="6" rx="1" fill="currentColor" opacity="0.5" />
    <rect x="10" y="27" width="3" height="6" rx="1" fill="currentColor" opacity="0.5" />
    <rect x="35" y="27" width="3" height="6" rx="1" fill="currentColor" opacity="0.5" />
  </svg>
);

const DroneIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    {/* Quadcopter top-down */}
    {/* Arms */}
    <line x1="24" y1="24" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="24" y1="24" x2="36" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="24" y1="24" x2="12" y2="36" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="24" y1="24" x2="36" y2="36" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    {/* Motors (prop discs) */}
    <circle cx="12" cy="12" r="6" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.08" />
    <circle cx="36" cy="12" r="6" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.08" />
    <circle cx="12" cy="36" r="6" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.08" />
    <circle cx="36" cy="36" r="6" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.08" />
    {/* Center body */}
    <rect x="20" y="20" width="8" height="8" rx="2" fill="currentColor" opacity="0.2" stroke="currentColor" strokeWidth="1.2" />
    {/* Camera dot */}
    <circle cx="24" cy="21" r="1.5" fill="currentColor" opacity="0.6" />
  </svg>
);

/* ─── Feature pill ─── */
const FeaturePill: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] font-medium tracking-wide text-white/50">
    {children}
  </span>
);

/* ─── Stat value ─── */
const Stat: React.FC<{ label: string; value: string; accent: "purple" | "cyan" }> = ({ label, value, accent }) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-white/30">{label}</span>
    <span
      className={`font-mono text-sm font-bold ${accent === "purple" ? "text-lc-neon-purple-hi" : "text-lc-neon-cyan-hi"}`}
    >
      {value}
    </span>
  </div>
);

/* ═══════════════════════════════════════════════════════════════════════════
 * HomeScreen – the main component
 * ═══════════════════════════════════════════════════════════════════════════ */
export function HomeScreen() {
  const router = useRouter();
  const [focusedMode, setFocusedMode] = useState<"f1" | "drone" | null>(null);
  const f1Ref = useRef<HTMLAnchorElement>(null);
  const droneRef = useRef<HTMLAnchorElement>(null);

  /* Keyboard navigation */
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "1" || key === "enter") {
        if (focusedMode === "drone") {
          e.preventDefault();
          router.push("/play?mode=drone");
        } else {
          e.preventDefault();
          router.push("/play");
        }
      }
      if (key === "v") {
        e.preventDefault();
        router.push("/play?mode=drone");
      }
      if (key === "arrowleft" || key === "arrowright" || key === "tab") {
        e.preventDefault();
        setFocusedMode((prev) => (prev === "drone" ? "f1" : "drone"));
      }
    },
    [focusedMode, router],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  /* Focus management */
  useEffect(() => {
    if (focusedMode === "f1") f1Ref.current?.focus();
    if (focusedMode === "drone") droneRef.current?.focus();
  }, [focusedMode]);

  return (
    <div className="relative flex min-h-dvh w-full flex-col" style={{ background: "#060412" }}>
      <GridBackground />

      {/* ─── Header bar ─── */}
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10 sm:py-6">
        <div className="flex items-center gap-3">
          {/* GGV wordmark */}
          <span
            className="font-[family-name:var(--font-chakra)] text-2xl font-bold italic tracking-wide sm:text-3xl"
            style={{
              background: "linear-gradient(135deg, #9b30ff 0%, #00e5ff 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}
          >
            GGV
          </span>
          <span className="hidden text-[11px] font-semibold uppercase tracking-[0.2em] text-white/25 sm:block">
            SIM&nbsp;RACING
          </span>
        </div>

        {/* Settings link */}
        <Link
          href="/browse"
          prefetch={false}
          className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-medium text-white/50 transition-all duration-200 hover:border-lc-neon-purple/40 hover:bg-white/[0.06] hover:text-white/80"
        >
          BROWSE CARS &amp; CIRCUITS →
        </Link>
      </header>

      {/* ─── Main content ─── */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center gap-8 px-4 pb-10 sm:px-6">
        {/* Title */}
        <div className="text-center">
          <h1
            className="font-[family-name:var(--font-chakra)] text-4xl font-bold italic tracking-tight sm:text-5xl lg:text-6xl"
            style={{ color: "#f5f7fa" }}
          >
            CHOOSE YOUR
            <br />
            <span
              style={{
                background: "linear-gradient(90deg, #9b30ff 0%, #00e5ff 50%, #9b30ff 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              MODE
            </span>
          </h1>
          <p className="mt-3 text-sm text-white/35 sm:text-base">
            Use arrow keys or click to select&ensp;·&ensp;Press Enter to launch
          </p>
        </div>

        {/* ─── Mode cards ─── */}
        <div className="grid w-full max-w-5xl gap-6 sm:grid-cols-2 sm:gap-8">
          {/* F1 Racing */}
          <Link href="/play" prefetch={false} ref={f1Ref} className="block outline-none" tabIndex={0}
            onFocus={() => setFocusedMode("f1")}
            onMouseEnter={() => setFocusedMode("f1")}
          >
            <GlassCard accent="purple" focused={focusedMode === "f1"} className="h-full cursor-pointer">
              <div className="flex flex-col gap-5 p-6 sm:p-8">
                {/* Top row: icon + shortcut */}
                <div className="flex items-start justify-between">
                  <F1Icon className="h-12 w-12 text-lc-neon-purple-hi sm:h-14 sm:w-14" />
                  <KeyBadge label="1" accent="purple" />
                </div>

                {/* Title */}
                <div>
                  <h2 className="font-[family-name:var(--font-chakra)] text-2xl font-bold italic tracking-tight text-white sm:text-3xl">
                    F1 RACING
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-white/50">
                    Full circuit simulator with practice, qualifying and races.
                    Push every corner at the limit across 15+ meticulously crafted tracks.
                  </p>
                </div>

                {/* Stats row */}
                <div className="flex gap-6 border-t border-white/[0.06] pt-4">
                  <Stat label="Cars" value="15+" accent="purple" />
                  <Stat label="Tracks" value="20+" accent="purple" />
                  <Stat label="Physics" value="500Hz" accent="purple" />
                </div>

                {/* Feature pills */}
                <div className="flex flex-wrap gap-2">
                  <FeaturePill>Multiplayer</FeaturePill>
                  <FeaturePill>Gamepad</FeaturePill>
                  <FeaturePill>Wheel Support</FeaturePill>
                </div>
              </div>
            </GlassCard>
          </Link>

          {/* FPV Drone */}
          <Link href="/play?mode=drone" prefetch={false} ref={droneRef} className="block outline-none" tabIndex={0}
            onFocus={() => setFocusedMode("drone")}
            onMouseEnter={() => setFocusedMode("drone")}
          >
            <GlassCard accent="cyan" focused={focusedMode === "drone"} className="h-full cursor-pointer">
              <div className="flex flex-col gap-5 p-6 sm:p-8">
                {/* Top row: icon + shortcut */}
                <div className="flex items-start justify-between">
                  <DroneIcon className="h-12 w-12 text-lc-neon-cyan-hi sm:h-14 sm:w-14" />
                  <KeyBadge label="V" accent="cyan" />
                </div>

                {/* Title */}
                <div>
                  <h2 className="font-[family-name:var(--font-chakra)] text-2xl font-bold italic tracking-tight text-white sm:text-3xl">
                    FPV DRONE
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-white/50">
                    Realistic quadcopter with rate-mode physics, Betaflight-style tuning,
                    and configurable controls. Fly freestyle or chase the F1 grid.
                  </p>
                </div>

                {/* Stats row */}
                <div className="flex gap-6 border-t border-white/[0.06] pt-4">
                  <Stat label="Physics" value="500Hz" accent="cyan" />
                  <Stat label="Axes" value="6-DOF" accent="cyan" />
                  <Stat label="Input" value="Radio" accent="cyan" />
                </div>

                {/* Feature pills */}
                <div className="flex flex-wrap gap-2">
                  <FeaturePill>Rate Mode</FeaturePill>
                  <FeaturePill>RC Radio</FeaturePill>
                  <FeaturePill>FPV Camera</FeaturePill>
                </div>
              </div>
            </GlassCard>
          </Link>
        </div>

        {/* ─── Bottom hint ─── */}
        <p className="mt-2 text-center text-xs text-white/20">
          All modes support gamepads&ensp;·&ensp;FPV mode also supports RC radios via USB&ensp;·&ensp;Press V in any mode to toggle drone
        </p>
      </main>

      {/* ─── Bottom accent line ─── */}
      <div
        className="relative z-10 h-[1px] w-full"
        style={{
          background: "linear-gradient(90deg, transparent 10%, rgba(155,48,255,0.3) 30%, rgba(0,229,255,0.3) 70%, transparent 90%)",
        }}
      />

      {/* Footer */}
      <footer className="relative z-10 flex items-center justify-between px-6 py-4 sm:px-10">
        <span className="text-[10px] text-white/15">Built on LibreCorsa · AGPL-3.0</span>
        <span className="text-[10px] text-white/15">Three.js · Next.js · WebRTC</span>
      </footer>
    </div>
  );
}
