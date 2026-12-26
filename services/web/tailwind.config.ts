import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-orbitron)", "ui-monospace", "monospace"],
        mono: ["var(--font-orbitron)", "ui-monospace", "monospace"],
      },
      colors: {
        cockpit: {
          bg: "#000000",
          panel: "#050908",
          surface: "#0a110f",
          border: "rgba(110, 231, 183, 0.22)",
          accent: "#6ee7b7",
          citrus: "#fde047",
          safe: "#6ee7b7",
          warn: "#f59e0b",
          danger: "#ef4444",
        },
      },
    },
  },
  plugins: [],
};

export default config;
