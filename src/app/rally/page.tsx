import type { Metadata } from "next";
import { RallyGame } from "@/components/rally/RallyGame";

export const metadata: Metadata = { title: "Rally", alternates: { canonical: "/rally" } };

/** The rally car prototype, separate from the circuit simulator at /play (src/lib/rally) */
export default function RallyPage() {
  return (
    <main className="h-dvh w-screen overflow-hidden bg-lc-void">
      <h1 className="sr-only">Rally driving</h1>
      <RallyGame />
    </main>
  );
}
