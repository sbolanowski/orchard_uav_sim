import type { Metadata } from "next";
import { Orbitron } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const orbitron = Orbitron({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-orbitron",
  display: "swap",
});

export const metadata: Metadata = {
  title: "orchard_uav_sim | Tactical UAV Cockpit",
  description:
    "Phase 0 MuJoCo teleoperation cockpit, fighter-jet HUD, Airbus-style PFD, digital twin, vector ArUco detection, and deterministic replay.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={orbitron.variable}>
      <body className="min-h-screen bg-black font-sans text-emerald-300 antialiased">
        {children}
      </body>
    </html>
  );
}
