"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { startKart, type KartHud } from "@/lib/rally/kart-game";
import { LOCATIONS, type LocationId } from "@/lib/rally/stages";

const time = (s: number | null) => (s === null ? "-:--.--" : `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`);

export function KartGame() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [location, setLocation] = useState<LocationId | null>(null);
  const [hud, setHud] = useState<KartHud | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("stage");
    setLocation(LOCATIONS.find((l) => l.id === wanted)?.id ?? "mountain");
  }, []);

  useEffect(() => {
    if (!location || !canvas.current) return;
    const abort = new AbortController();
    let stop: (() => void) | undefined;
    setHud(null);
    setError(null);
    const timer = window.setTimeout(() => {
      startKart(canvas.current!, location, setHud, abort.signal)
        .then((dispose) => (abort.signal.aborted ? dispose() : (stop = dispose)))
        .catch((e: unknown) => !abort.signal.aborted && setError(e instanceof Error ? e.message : String(e)));
    }, 30);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
      stop?.();
    };
  }, [location]);

  const choose = (id: LocationId) => {
    setLocation(id);
    window.history.replaceState(null, "", `?stage=${id}`);
  };

  return (
    <div className="relative h-full w-full select-none font-mono text-white">
      <canvas ref={canvas} className="block h-full w-full" />
      <div className="absolute left-3 top-3 flex max-w-[70%] flex-wrap gap-2 text-sm">
        <Link href="/select" className="rounded bg-black/70 px-3 py-1.5">Vehicles</Link>
        {LOCATIONS.map((l) => (
          <button key={l.id} type="button" title={l.note} onClick={(e) => { e.currentTarget.blur(); choose(l.id); }} className={`rounded px-3 py-1.5 ${l.id === location ? "bg-orange-400 text-black" : "bg-black/70"}`}>
            {l.name}
          </button>
        ))}
      </div>
      {!hud && <p className="absolute inset-0 flex items-center justify-center text-lg">{error ?? "Building the track…"}</p>}
      {hud && (
        <>
          <div className="absolute right-3 top-3 rounded bg-black/70 px-3 py-2 text-right text-sm" data-kart-lap>
            <div className="text-xl">{time(hud.lapS)}</div>
            <div>Last {time(hud.lastS)}</div>
            <div>Best {time(hud.bestS)}</div>
            <div className="opacity-60">{hud.fps} fps</div>
          </div>
          <div className="absolute bottom-3 right-3 rounded bg-black/70 px-4 py-2 text-right" data-kart-speed>
            <div className="text-4xl font-bold">{hud.kmh}<span className="text-base"> km/h</span></div>
            <div>{Math.round(hud.rpm / 100) * 100} rpm</div>
            <div className="mt-1 h-1.5 w-40 bg-white/20"><div className="h-full bg-orange-400" style={{ width: `${Math.min(100, (hud.rpm / 12000) * 100)}%` }} /></div>
            <div className="mt-1 text-orange-400">{hud.surface}</div>
          </div>
          <div className="absolute bottom-3 left-3 rounded bg-black/70 px-3 py-2 text-xs leading-5">
            <div>W/S throttle · A/D steer</div>
            <div>C camera · R reset · T autopilot{hud.autopilot ? " (ON)" : ""} · V drone</div>
          </div>
        </>
      )}
    </div>
  );
}
