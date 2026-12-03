import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Choose a vehicle", alternates: { canonical: "/select" } };

const MODES = [
  { name: "F1 Racing", note: "The circuit simulator: practice, races and multiplayer.", href: "/play" },
  { name: "Rally Racing", note: "Mountain and forest stages, and the same car on F1 circuits.", href: "/rally" },
  { name: "Go-Kart Racing", note: "125cc kart with centrifugal clutch — lightweight, low to the ground.", href: "/kart" },
  { name: "FPV Drone", note: "Opens the circuit simulator: start a practice session, then press V.", href: "/play" },
] satisfies { name: string; note: string; href: string | null }[];

export default function SelectPage() {
  return (
    <main className="flex min-h-dvh w-full flex-col items-center justify-center gap-8 bg-lc-void px-6 py-12 text-white">
      <h1 className="text-3xl font-bold">Choose your vehicle</h1>
      <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-2">
        {MODES.map((mode) => {
          const body = (
            <>
              <h2 className="text-xl font-bold">{mode.name}</h2>
              <p className="mt-2 text-sm opacity-70">{mode.note}</p>
            </>
          );
          return mode.href ? (
            <Link key={mode.name} href={mode.href} prefetch={false} className="rounded-xl border border-white/20 p-6 hover:border-lime-300 focus-visible:border-lime-300">{body}</Link>
          ) : (
            <div key={mode.name} className="rounded-xl border border-white/10 p-6 opacity-50">{body}</div>
          );
        })}
      </div>
    </main>
  );
}
