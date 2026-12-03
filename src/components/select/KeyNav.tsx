"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Maps keyboard keys to routes for the vehicle select screen. */
const KEY_MAP: Record<string, string> = {
  "1": "/play",
  "2": "/rally",
  "3": "/kart",
  v: "/play",   // FPV drone launches from F1 mode (V toggles once in-game)
};

export function KeyNav() {
  const router = useRouter();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const route = KEY_MAP[e.key.toLowerCase()];
      if (route) {
        e.preventDefault();
        router.push(route);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return null; // no visible UI — just the keyboard listener
}
