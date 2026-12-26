import Link from "next/link";

/** Phase 4 Training & Simulation Studio preview route styled in black & emerald-300. */
export default function TrainingStudioPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 bg-black p-6 text-emerald-300">
      <header className="flex items-center justify-between rounded-xl border border-emerald-300/25 bg-cockpit-panel px-5 py-4">
        <div>
          <h1 className="font-mono text-lg font-bold tracking-wide text-emerald-300">
            TRAINING &amp; SIMULATION STUDIO
          </h1>
          <p className="font-mono text-xs text-emerald-300/60">
            Scheduled for Phase 4 — MLflow Tracking, ONNX Policy Export &amp; Side-by-Side Checkpoint
            Comparison
          </p>
        </div>
        <Link
          href="/"
          className="rounded-lg bg-emerald-300 px-3 py-1.5 font-mono text-xs font-bold text-black hover:bg-emerald-200"
        >
          ← Back to Cockpit
        </Link>
      </header>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-emerald-300/25 bg-cockpit-panel p-4">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
            1. Experiment Launcher
          </h2>
          <p className="mt-2 font-mono text-xs text-emerald-300/70">
            Launch seeded PPO hover/orbit, ArUco precision landing, and lemon detector runs directly
            from YAML presets in <code>configs/training/</code>.
          </p>
        </div>
        <div className="rounded-xl border border-emerald-300/25 bg-cockpit-panel p-4">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
            2. MLflow Dashboard
          </h2>
          <p className="mt-2 font-mono text-xs text-emerald-300/70">
            Inspect reward curves, landing error (cm), lemon count MAE, and promote runs as Baseline
            or Active Candidate.
          </p>
        </div>
        <div className="rounded-xl border border-emerald-300/25 bg-cockpit-panel p-4">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
            3. Progression Lab
          </h2>
          <p className="mt-2 font-mono text-xs text-emerald-300/70">
            Compare 2–3 checkpoints (e.g., Epoch 10 vs. Epoch 50 vs. PID Baseline) on identical
            orchard seeds side-by-side in 3D.
          </p>
        </div>
      </section>
    </div>
  );
}
