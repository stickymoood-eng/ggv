import type { Metadata } from "next";
import Link from "next/link";
import { KeyNav } from "@/components/select/KeyNav";

export const metadata: Metadata = { title: "Choose a vehicle", alternates: { canonical: "/select" } };

interface Track {
  label: string;
  /** Query string appended to the href, e.g. "?stage=monaco" */
  query: string;
}

interface VehicleMode {
  name: string;
  key: string;
  note: string;
  href: string;
  accent: string;
  accentText: string;
  tracks?: Track[];
}

const MODES: VehicleMode[] = [
  {
    name: "F1 Racing",
    key: "1",
    note: "Full circuit simulator with practice, qualifying and races. Press V mid-drive for FPV drone.",
    href: "/play",
    accent: "border-lime-400",
    accentText: "text-lime-300",
  },
  {
    name: "Rally Racing",
    key: "2",
    note: "Mountain and forest stages on gravel, dirt and mud — plus the same car on tarmac circuits.",
    href: "/rally",
    accent: "border-amber-400",
    accentText: "text-amber-300",
    tracks: [
      { label: "Mountain Rally", query: "?stage=mountain" },
      { label: "Forest Rally", query: "?stage=forest" },
      { label: "Monaco (tarmac)", query: "?stage=monaco" },
      { label: "Red Bull Ring", query: "?stage=spielberg" },
      { label: "Jeddah", query: "?stage=jeddah" },
      { label: "RISE Motordrome", query: "?stage=rise" },
    ],
  },
  {
    name: "Go-Kart Racing",
    key: "3",
    note: "125cc kart with centrifugal clutch — lightweight, low to the ground, single gear to 12 000 rpm.",
    href: "/kart",
    accent: "border-orange-400",
    accentText: "text-orange-300",
    tracks: [
      { label: "Mountain Rally", query: "?stage=mountain" },
      { label: "Forest Rally", query: "?stage=forest" },
      { label: "Monaco (tarmac)", query: "?stage=monaco" },
      { label: "Red Bull Ring", query: "?stage=spielberg" },
      { label: "Jeddah", query: "?stage=jeddah" },
      { label: "RISE Motordrome", query: "?stage=rise" },
    ],
  },
  {
    name: "FPV Drone",
    key: "V",
    note: "Launches from any vehicle mode: press V during a drive to take off with the quad. Keyboard or radio.",
    href: "/play",
    accent: "border-cyan-400",
    accentText: "text-cyan-300",
  },
];

export default function SelectPage() {
  return (
    <main className="flex min-h-dvh w-full flex-col items-center gap-8 bg-lc-void px-4 py-10 text-white sm:px-6 sm:py-16">
      <KeyNav />
      <div className="text-center">
        <h1 className="text-3xl font-bold sm:text-4xl">Choose your vehicle</h1>
        <p className="mt-2 text-sm text-white/50">Press a number key to jump straight in</p>
      </div>

      <div className="grid w-full max-w-4xl gap-5 sm:grid-cols-2">
        {MODES.map((mode) => (
          <div key={mode.name} className={`group rounded-xl border-2 ${mode.accent} bg-white/[0.03] p-5 transition hover:bg-white/[0.07]`}>
            <Link href={mode.href} prefetch={false} className="block">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl font-bold">{mode.name}</h2>
                <kbd className={`shrink-0 rounded border border-white/20 px-2 py-0.5 text-xs font-mono ${mode.accentText}`}>{mode.key}</kbd>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-white/60">{mode.note}</p>
            </Link>

            {mode.tracks && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {mode.tracks.map((t) => (
                  <Link
                    key={t.query}
                    href={`${mode.href}${t.query}`}
                    prefetch={false}
                    className={`rounded-md bg-white/[0.06] px-2 py-1 text-xs text-white/70 transition hover:bg-white/15 hover:${mode.accentText}`}
                  >
                    {t.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="text-center text-xs text-white/30">All modes support gamepads · FPV mode also supports RC radios via USB</p>
    </main>
  );
}
