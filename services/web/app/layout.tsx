import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "CitrusGuard-Sim | Tactical Orchard UAV Cockpit",
  description:
    "Phase 0 MuJoCo teleoperation cockpit, fighter-jet HUD, Airbus-style PFD, vector ArUco detection, and deterministic replay.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-black text-emerald-300 antialiased">{children}</body>
    </html>
  );
}
