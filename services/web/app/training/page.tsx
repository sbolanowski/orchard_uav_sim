import Link from "next/link";

/** Phase 4 Training & Simulation Studio preview route establishing App Router navigation. */
export default function TrainingStudioPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between rounded-xl border border-cockpit-border bg-cockpit-panel px-5 py-4">
        <div>
          <h1 className="text-lg font-bold text-white">Training &amp; Simulation Studio</h1>
          <p className="text-xs text-slate-400">
            Scheduled for Phase 4 — MLflow Tracking, ONNX Policy Export &amp; Side-by-Side Checkpoint
            Comparison
          </p>
        </div>
        <Link
          href="/"
          className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
        >
          ← Back to Phase 0 Cockpit
        </Link>
      </header>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-cockpit-border bg-cockpit-panel p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
            1. Experiment Launcher
          </h2>
          <p className="mt-2 text-xs text-slate-400">
            Launch seeded PPO hover/orbit, ArUco precision landing, and lemon detector runs directly
            from YAML presets in <code>configs/training/</code>.
          </p>
        </div>
        <div className="rounded-xl border border-cockpit-border bg-cockpit-panel p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            2. MLflow Dashboard
          </h2>
          <p className="mt-2 text-xs text-slate-400">
            Inspect reward curves, landing error (cm), lemon count MAE, and promote runs as Baseline
            or Active Candidate.
          </p>
        </div>
        <div className="rounded-xl border border-cockpit-border bg-cockpit-panel p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            3. Progression Lab
          </h2>
          <p className="mt-2 text-xs text-slate-400">
            Compare 2–3 checkpoints (e.g., Epoch 10 vs. Epoch 50 vs. PID Baseline) on identical
            orchard seeds side-by-side in 3D.
          </p>
        </div>
      </section>
    </div>
  );
}
