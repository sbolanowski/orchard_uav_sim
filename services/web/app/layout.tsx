import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "CitrusGuard-Sim | Autonomous Orchard UAV Cockpit",
  description:
    "Phase 0 MuJoCo teleoperation cockpit, dual-camera 4-ArUco HUD, live telemetry charts, and deterministic episode replay.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-cockpit-bg text-slate-100 antialiased">{children}</body>
    </html>
  );
}
