"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/*
 * GGV Home Screen — NODRONE.in premium gaming UI
 *
 * Deep midnight-blue palette with electric purple/cyan accents.
 * Two large mode cards (F1 Racing, FPV Drone) with frosted glass panels,
 * keyboard shortcuts, and an ambient animated background.
 *
 * Completely redesigned: new gradients, new card treatment, new typography
 * hierarchy, cleaner layout, modern gaming aesthetic without excessive neon.
 */

/* ─── Ambient background ─── */
const AmbientBackground: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
    {/* Deep midnight base */}
    <div
      className="absolute inset-0"
      style={{
        background:
          "radial-gradient(ellipse 100% 70% at 50% 0%, rgba(168, 85, 247, 0.08) 0%, rgba(3, 7, 18, 0.98) 55%, #030712 100%)",
      }}
    />
    {/* Subtle dot grid */}
    <svg className="absolute inset-0 h-full w-full opacity-[0.03]" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="dot-grid" width="32" height="32" patternUnits="userSpaceOnUse">
          <circle cx="16" cy="16" r="0.8" fill="rgba(148, 163, 184, 0.5)" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#dot-grid)" />
    </svg>
    {/* Top edge glow — very subtle */}
    <div
      className="absolute left-1/2 top-0 h-[1px] w-[50%] -translate-x-1/2"
      style={{
        background: "linear-gradient(90deg, transparent 0%, rgba(168,85,247,0.4) 40%, rgba(34,211,238,0.4) 60%, transparent 100%)",
        boxShadow: "0 0 30px 6px rgba(168,85,247,0.15), 0 0 60px 12px rgba(34,211,238,0.08)",
      }}
    />
    {/* Soft ambient blobs */}
    <div
      className="absolute right-[15%] top-[10%] h-72 w-72 rounded-full"
      style={{
        background: "radial-gradient(circle, rgba(168,85,247,0.05) 0%, transparent 70%)",
        filter: "blur(80px)",
      }}
    />
    <div
      className="absolute bottom-[15%] left-[10%] h-56 w-56 rounded-full"
      style={{
        background: "radial-gradient(circle, rgba(34,211,238,0.04) 0%, transparent 70%)",
        filter: "blur(70px)",
      }}
    />
  </div>
);

/* ─── Glass card ─── */
const GlassCard: React.FC<{
  accent: "purple" | "cyan";
  focused?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ accent, focused, children, className = "" }) => {
  const isP = accent === "purple";
  const borderColor = focused
    ? isP ? "rgba(168, 85, 247, 0.5)" : "rgba(34, 211, 238, 0.5)"
    : isP ? "rgba(168, 85, 247, 0.15)" : "rgba(34, 211, 238, 0.15)";
  const glowShadow = focused
    ? isP
      ? "0 0 24px rgba(168,85,247,0.25), 0 8px 32px rgba(0,0,0,0.4)"
      : "0 0 24px rgba(34,211,238,0.25), 0 8px 32px rgba(0,0,0,0.4)"
    : "0 4px 24px rgba(0,0,0,0.3)";
  const topGrad = isP
    ? "linear-gradient(90deg, transparent, rgba(168,85,247,0.6), rgba(192,132,252,0.4), rgba(168,85,247,0.6), transparent)"
    : "linear-gradient(90deg, transparent, rgba(34,211,238,0.6), rgba(103,232,249,0.4), rgba(34,211,238,0.6), transparent)";

  return (
    <div
      className={`group relative overflow-hidden transition-all duration-300 ${className}`}
      style={{
        background: "rgba(10, 14, 26, 0.65)",
        backdropFilter: "blur(20px) saturate(1.3)",
        WebkitBackdropFilter: "blur(20px) saturate(1.3)",
        border: `1px solid ${borderColor}`,
        borderRadius: "16px",
        boxShadow: glowShadow,
      }}
    >
      {/* Top accent line */}
      <div
        className="absolute left-[10%] right-[10%] top-0 h-[1px]"
        style={{ background: topGrad, opacity: focused ? 1 : 0.6 }}
      />
      {children}
    </div>
  );
};

/* ─── Keyboard shortcut badge ─── */
const KeyBadge: React.FC<{ label: string; accent: "purple" | "cyan" }> = ({ label, accent }) => (
  <kbd
    className={`inline-flex items-center justify-center rounded-md border px-2 py-0.5 font-[family-name:var(--font-geist-mono)] text-[11px] font-semibold tracking-wider ${
      accent === "purple"
        ? "border-lc-neon-purple/30 bg-lc-neon-purple/8 text-lc-neon-purple-hi"
        : "border-lc-neon-cyan/30 bg-lc-neon-cyan/8 text-lc-neon-cyan-hi"
    }`}
  >
    {label}
  </kbd>
);

/* ─── Mode icons ─── */
const F1Icon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M24 4 C22 4 20 6 19 10 L18 16 L14 18 L12 20 L12 28 L14 30 L18 32 L19 38 C20 42 22 44 24 44 C26 44 28 42 29 38 L30 32 L34 30 L36 28 L36 20 L34 18 L30 16 L29 10 C28 6 26 4 24 4Z"
      fill="currentColor" opacity="0.1"
    />
    <path
      d="M24 4 C22 4 20 6 19 10 L18 16 L14 18 L12 20 L12 28 L14 30 L18 32 L19 38 C20 42 22 44 24 44 C26 44 28 42 29 38 L30 32 L34 30 L36 28 L36 20 L34 18 L30 16 L29 10 C28 6 26 4 24 4Z"
      stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" fill="none"
    />
    <path d="M10 18 L14 18 M34 18 L38 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M10 30 L14 30 M34 30 L38 30" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <rect x="10" y="17" width="3" height="6" rx="1" fill="currentColor" opacity="0.4" />
    <rect x="35" y="17" width="3" height="6" rx="1" fill="currentColor" opacity="0.4" />
    <rect x="10" y="27" width="3" height="6" rx="1" fill="currentColor" opacity="0.4" />
    <rect x="35" y="27" width="3" height="6" rx="1" fill="currentColor" opacity="0.4" />
  </svg>
);

const DroneIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    <line x1="24" y1="24" x2="12" y2="12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="24" y1="24" x2="36" y2="12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="24" y1="24" x2="12" y2="36" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="24" y1="24" x2="36" y2="36" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="12" cy="12" r="6" stroke="currentColor" strokeWidth="1" fill="currentColor" fillOpacity="0.06" />
    <circle cx="36" cy="12" r="6" stroke="currentColor" strokeWidth="1" fill="currentColor" fillOpacity="0.06" />
    <circle cx="12" cy="36" r="6" stroke="currentColor" strokeWidth="1" fill="currentColor" fillOpacity="0.06" />
    <circle cx="36" cy="36" r="6" stroke="currentColor" strokeWidth="1" fill="currentColor" fillOpacity="0.06" />
    <rect x="20" y="20" width="8" height="8" rx="2" fill="currentColor" opacity="0.15" stroke="currentColor" strokeWidth="1" />
    <circle cx="24" cy="21" r="1.2" fill="currentColor" opacity="0.5" />
  </svg>
);

/* ─── Feature tag ─── */
const FeatureTag: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="inline-flex items-center rounded-md border border-lc-line/60 bg-lc-titanium/50 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-lc-slate">
    {children}
  </span>
);

/* ─── Stat ─── */
const Stat: React.FC<{ label: string; value: string; accent: "purple" | "cyan" }> = ({ label, value, accent }) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-lc-dim">{label}</span>
    <span
      className={`font-[family-name:var(--font-geist-mono)] text-sm font-bold ${
        accent === "purple" ? "text-lc-neon-purple-hi" : "text-lc-neon-cyan-hi"
      }`}
    >
      {value}
    </span>
  </div>
);

/* ═══════════════════════════════════════════════════════════════════
 * HomeScreen — main export
 * ═══════════════════════════════════════════════════════════════════ */
export function HomeScreen() {
  const router = useRouter();
  const [focusedMode, setFocusedMode] = useState<"f1" | "drone" | null>(null);
  const f1Ref = useRef<HTMLAnchorElement>(null);
  const droneRef = useRef<HTMLAnchorElement>(null);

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

  useEffect(() => {
    if (focusedMode === "f1") f1Ref.current?.focus();
    if (focusedMode === "drone") droneRef.current?.focus();
  }, [focusedMode]);

  return (
    <div className="relative flex min-h-dvh w-full flex-col bg-lc-void">
      <AmbientBackground />

      {/* Header */}
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10 sm:py-6">
        <div className="flex items-center gap-3">
          <span
            className="font-[family-name:var(--font-chakra)] text-2xl font-bold tracking-wide sm:text-3xl"
            style={{
              background: "linear-gradient(135deg, #a855f7 0%, #22d3ee 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}
          >
            GGV
          </span>
          <span className="hidden text-[11px] font-semibold uppercase tracking-[0.2em] text-lc-dim sm:block">
            SIM&nbsp;RACING
          </span>
        </div>

        <Link
          href="/browse"
          prefetch={false}
          className="rounded-lg border border-lc-line bg-lc-carbon px-4 py-2 text-xs font-medium text-lc-slate transition-all duration-200 hover:border-lc-neon-purple/30 hover:text-lc-fog"
        >
          Browse Cars &amp; Circuits
        </Link>
      </header>

      {/* Main content */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center gap-8 px-4 pb-12 sm:px-6">
        {/* Headline */}
        <div className="text-center">
          <h1 className="font-[family-name:var(--font-chakra)] text-4xl font-bold tracking-tight text-lc-chalk sm:text-5xl lg:text-6xl">
            CHOOSE YOUR{" "}
            <span
              style={{
                background: "linear-gradient(90deg, #a855f7, #22d3ee)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              MODE
            </span>
          </h1>
          <p className="mt-3 text-sm text-lc-dim sm:text-base">
            Arrow keys to select&ensp;·&ensp;Enter to launch
          </p>
        </div>

        {/* Mode cards */}
        <div className="grid w-full max-w-4xl gap-6 sm:grid-cols-2 sm:gap-8">
          {/* F1 Racing */}
          <Link href="/play" prefetch={false} ref={f1Ref} className="block outline-none" tabIndex={0}
            onFocus={() => setFocusedMode("f1")}
            onMouseEnter={() => setFocusedMode("f1")}
          >
            <GlassCard accent="purple" focused={focusedMode === "f1"} className="h-full cursor-pointer">
              <div className="flex flex-col gap-5 p-6 sm:p-8">
                <div className="flex items-start justify-between">
                  <F1Icon className="h-11 w-11 text-lc-neon-purple-hi sm:h-13 sm:w-13" />
                  <KeyBadge label="1" accent="purple" />
                </div>
                <div>
                  <h2 className="font-[family-name:var(--font-chakra)] text-2xl font-bold tracking-tight text-lc-chalk sm:text-3xl">
                    F1 RACING
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-lc-slate">
                    Full circuit simulator with practice, qualifying and races.
                    Push every corner at the limit across 15+ tracks.
                  </p>
                </div>
                <div className="flex gap-6 border-t border-lc-line/50 pt-4">
                  <Stat label="Cars" value="15+" accent="purple" />
                  <Stat label="Tracks" value="20+" accent="purple" />
                  <Stat label="Physics" value="500Hz" accent="purple" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <FeatureTag>Multiplayer</FeatureTag>
                  <FeatureTag>Gamepad</FeatureTag>
                  <FeatureTag>Wheel</FeatureTag>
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
                <div className="flex items-start justify-between">
                  <DroneIcon className="h-11 w-11 text-lc-neon-cyan-hi sm:h-13 sm:w-13" />
                  <KeyBadge label="V" accent="cyan" />
                </div>
                <div>
                  <h2 className="font-[family-name:var(--font-chakra)] text-2xl font-bold tracking-tight text-lc-chalk sm:text-3xl">
                    FPV DRONE
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-lc-slate">
                    Realistic quadcopter with rate-mode physics, Betaflight-style tuning,
                    and configurable controls.
                  </p>
                </div>
                <div className="flex gap-6 border-t border-lc-line/50 pt-4">
                  <Stat label="Physics" value="500Hz" accent="cyan" />
                  <Stat label="Axes" value="6-DOF" accent="cyan" />
                  <Stat label="Input" value="Radio" accent="cyan" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <FeatureTag>Rate Mode</FeatureTag>
                  <FeatureTag>RC Radio</FeatureTag>
                  <FeatureTag>FPV Cam</FeatureTag>
                </div>
              </div>
            </GlassCard>
          </Link>
        </div>

        {/* Bottom hint */}
        <p className="mt-2 text-center text-xs text-lc-dim">
          All modes support gamepads&ensp;·&ensp;FPV supports RC radios via USB&ensp;·&ensp;Press V to toggle drone
        </p>
      </main>

      {/* Bottom accent line */}
      <div
        className="relative z-10 h-[1px] w-full"
        style={{
          background: "linear-gradient(90deg, transparent 15%, rgba(168,85,247,0.2) 35%, rgba(34,211,238,0.2) 65%, transparent 85%)",
        }}
      />

      {/* Footer */}
      <footer className="relative z-10 flex items-center justify-between px-6 py-4 sm:px-10">
        <span className="text-[10px] text-lc-dim/60">Built on LibreCorsa · AGPL-3.0</span>
        <span className="text-[10px] text-lc-dim/60">Three.js · Next.js · WebRTC</span>
      </footer>
    </div>
  );
}
