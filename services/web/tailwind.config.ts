import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        cockpit: {
          bg: "#090d16",
          panel: "#111827",
          border: "#1f2937",
          accent: "#38bdf8",
          citrus: "#facc15",
          safe: "#22c55e",
          danger: "#ef4444",
        },
      },
    },
  },
  plugins: [],
};

export default config;
