import type { Metadata } from "next";
import { KartGame } from "@/components/kart/KartGame";

export const metadata: Metadata = { title: "Go-Kart", alternates: { canonical: "/kart" } };

/** The go-kart prototype — lightweight 125cc kart with centrifugal clutch (src/lib/rally/kart-*) */
export default function KartPage() {
  return (
    <main className="h-dvh w-screen overflow-hidden bg-lc-void">
      <h1 className="sr-only">Go-kart racing</h1>
      <KartGame />
    </main>
  );
}
