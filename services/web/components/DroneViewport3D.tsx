"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { TRAIL_MAX_POINTS, VIEWPORT_DEFAULTS } from "@/lib/constants";
import type { PublicConfig, TelemetryFrame } from "@/lib/contracts";

export type CameraMode = "orbit" | "follow" | "pad";

interface DroneViewport3DProps {
  telemetry: TelemetryFrame | null;
  config: PublicConfig | null;
  trail: TelemetryFrame[];
}

/** Map World ENU coordinates (x=East, y=North, z=Up) to Three.js Y-Up scene coordinates. */
function enuToThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

/** Procedurally render a high-contrast 4-ArUco landing pad canvas texture for Three.js. */
function createPadCanvasTexture(padCfg: PublicConfig["landing_pad"] | undefined): THREE.CanvasTexture {
  const size = VIEWPORT_DEFAULTS.padTexturePx;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, 0, size, size);

    const border = Math.max(6, Math.round(size * 0.03));
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = border;
    ctx.strokeRect(border / 2, border / 2, size - border, size - border);

    const cx = size / 2;
    const cy = size / 2;
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.08, cy);
    ctx.lineTo(cx + size * 0.08, cy);
    ctx.moveTo(cx, cy - size * 0.08);
    ctx.lineTo(cx, cy + size * 0.08);
    ctx.stroke();

    const offsetRatio = padCfg?.marker_offset_ratio ?? 0.3;
    const sizeRatio = padCfg?.marker_size_ratio ?? 0.22;
    const markerIds = padCfg?.aruco_marker_ids ?? [0, 1, 2, 3];
    const signs: ReadonlyArray<readonly [number, number]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    const mSize = Math.round(size * sizeRatio);

    signs.forEach(([sx, sy], idx) => {
      const mx = Math.round(cx + sx * size * offsetRatio - mSize / 2);
      const my = Math.round(cy + sy * size * offsetRatio - mSize / 2);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(mx, my, mSize, mSize);

      // Stylized 4x4 fiducial grid + ID label
      const cell = mSize / 6;
      ctx.fillStyle = "#f8fafc";
      for (let row = 1; row <= 4; row++) {
        for (let col = 1; col <= 4; col++) {
          if (((row * 3 + col * 5 + idx * 7) % 2) === 0) {
            ctx.fillRect(mx + col * cell, my + row * cell, cell, cell);
          }
        }
      }
      ctx.fillStyle = "#22c55e";
      ctx.font = "bold 18px monospace";
      ctx.fillText(`#${markerIds[idx] ?? idx}`, mx + 6, my + mSize - 8);
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Interactive Three.js 3D cockpit viewport with Orbit, Follow Drone, and Snap-to-Pad modes. */
export function DroneViewport3D({ telemetry, config, trail }: DroneViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>("orbit");
  const cameraModeRef = useRef<CameraMode>("orbit");
  const telemetryRef = useRef<TelemetryFrame | null>(null);
  const trailRef = useRef<TelemetryFrame[]>([]);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  useEffect(() => {
    telemetryRef.current = telemetry;
  }, [telemetry]);

  useEffect(() => {
    trailRef.current = trail;
  }, [trail]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b1220");
    scene.fog = new THREE.Fog("#0b1220", 16, 48);

    const camera = new THREE.PerspectiveCamera(
      VIEWPORT_DEFAULTS.fovDeg,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      VIEWPORT_DEFAULTS.nearPlaneM,
      VIEWPORT_DEFAULTS.farPlaneM
    );
    camera.position.set(...VIEWPORT_DEFAULTS.initialCameraPos);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.35, 0);

    // Lighting
    const ambient = new THREE.AmbientLight("#dbeafe", 0.9);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight("#fffbeb", 1.15);
    sun.position.set(6, 14, 6);
    scene.add(sun);

    // Ground plane & grid
    const grid = new THREE.GridHelper(
      VIEWPORT_DEFAULTS.groundSizeM,
      VIEWPORT_DEFAULTS.groundDivisions,
      "#334155",
      "#1e293b"
    );
    scene.add(grid);

    // 4-ArUco landing pad
    const padSize = config?.landing_pad.size_m ?? 1.2;
    const padThick = config?.landing_pad.thickness_m ?? 0.015;
    const padTex = createPadCanvasTexture(config?.landing_pad);
    const padMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.7 });
    const padMesh = new THREE.Mesh(new THREE.BoxGeometry(padSize, padThick, padSize), padMat);
    padMesh.position.set(0, padThick / 2, 0);
    scene.add(padMesh);

    // Geofence wireframe box (driven by backend config)
    const gf = config?.geofence;
    if (gf) {
      const gfW = gf.max_x_m - gf.min_x_m;
      const gfH = gf.max_z_m - gf.min_z_m;
      const gfD = gf.max_y_m - gf.min_y_m;
      const gfGeom = new THREE.BoxGeometry(gfW, gfH, gfD);
      const gfEdges = new THREE.EdgesGeometry(gfGeom);
      const gfLines = new THREE.LineSegments(
        gfEdges,
        new THREE.LineBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0.28 })
      );
      gfLines.position.set(
        (gf.min_x_m + gf.max_x_m) / 2,
        (gf.min_z_m + gf.max_z_m) / 2,
        -(gf.min_y_m + gf.max_y_m) / 2
      );
      scene.add(gfLines);

      // Perimeter reference bollards matching MuJoCo world_builder
      const postX = gf.max_x_m * 0.62;
      const postY = gf.max_y_m * 0.62;
      const postCoords: ReadonlyArray<readonly [number, number]> = [
        [postX, postY],
        [-postX, postY],
        [postX, -postY],
        [-postX, -postY],
      ];
      const stemMat = new THREE.MeshStandardMaterial({ color: "#d97706" });
      const capMat = new THREE.MeshStandardMaterial({ color: "#16a34a" });
      postCoords.forEach(([px, py]) => {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 12), stemMat);
        stem.position.copy(enuToThree(px, py, 0.7));
        scene.add(stem);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), capMat);
        cap.position.copy(enuToThree(px, py, 1.58));
        scene.add(cap);
      });
    }

    // Quadrotor assembly (Body FLU mapped to Three.js: +X fwd, +Y up, -Z left)
    const droneGroup = new THREE.Group();
    droneGroup.rotation.order = "YXZ";
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.08, 0.22),
      new THREE.MeshStandardMaterial({ color: "#1e293b", metalness: 0.4, roughness: 0.4 })
    );
    droneGroup.add(chassis);

    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 12, 12),
      new THREE.MeshStandardMaterial({ color: "#facc15", emissive: "#ca8a04", emissiveIntensity: 0.5 })
    );
    nose.position.set(0.13, 0.01, 0);
    droneGroup.add(nose);

    const armMat = new THREE.MeshStandardMaterial({ color: "#475569" });
    const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.02, 0.028), armMat);
    arm1.rotation.y = Math.PI / 4;
    droneGroup.add(arm1);
    const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.02, 0.028), armMat);
    arm2.rotation.y = -Math.PI / 4;
    droneGroup.add(arm2);

    const rotorMeshes: THREE.Mesh[] = [];
    const rotorSpecs: ReadonlyArray<readonly [number, number, string]> = [
      [0.155, -0.155, "#38bdf8"],
      [0.155, 0.155, "#38bdf8"],
      [-0.155, -0.155, "#f87171"],
      [-0.155, 0.155, "#f87171"],
    ];
    rotorSpecs.forEach(([rx, rz, color]) => {
      const rotor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.014, 16),
        new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.8 })
      );
      rotor.position.set(rx, 0.045, rz);
      droneGroup.add(rotor);
      rotorMeshes.push(rotor);
    });
    scene.add(droneGroup);

    // Trajectory trail line
    const trailGeometry = new THREE.BufferGeometry();
    const trailPositions = new Float32Array(TRAIL_MAX_POINTS * 3);
    trailGeometry.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
    trailGeometry.setDrawRange(0, 0);
    const trailLine = new THREE.Line(
      trailGeometry,
      new THREE.LineBasicMaterial({ color: "#facc15", transparent: true, opacity: 0.85 })
    );
    scene.add(trailLine);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let animId = 0;
    const animate = () => {
      animId = window.requestAnimationFrame(animate);
      const latest = telemetryRef.current;

      if (latest) {
        const pos = enuToThree(latest.pose.x, latest.pose.y, latest.pose.z);
        droneGroup.position.copy(pos);
        droneGroup.rotation.set(latest.pose.roll, latest.pose.yaw, -latest.pose.pitch);

        if (!latest.safety.estop_active) {
          rotorMeshes.forEach((m) => {
            m.rotation.y += VIEWPORT_DEFAULTS.rotorSpinRadPerFrame;
          });
        }

        if (cameraModeRef.current === "follow") {
          const desired = pos
            .clone()
            .add(new THREE.Vector3(...VIEWPORT_DEFAULTS.followOffset));
          camera.position.lerp(desired, 0.08);
          controls.target.lerp(pos, 0.12);
        } else if (cameraModeRef.current === "pad") {
          camera.position.lerp(
            new THREE.Vector3(...VIEWPORT_DEFAULTS.snapPadCameraPos),
            0.08
          );
          controls.target.lerp(new THREE.Vector3(0, 0.15, 0), 0.12);
        }
      }

      const history = trailRef.current;
      const count = Math.min(history.length, TRAIL_MAX_POINTS);
      const startIdx = Math.max(0, history.length - count);
      const attr = trailGeometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        const pt = history[startIdx + i];
        const v = enuToThree(pt.pose.x, pt.pose.y, pt.pose.z);
        attr.setXYZ(i, v.x, v.y, v.z);
      }
      attr.needsUpdate = true;
      trailGeometry.setDrawRange(0, count);

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      controls.dispose();
      padTex.dispose();
      renderer.dispose();
    };
  }, [config]);

  const modes: ReadonlyArray<{ id: CameraMode; label: string }> = [
    { id: "orbit", label: "Free Orbit" },
    { id: "follow", label: "Follow Drone" },
    { id: "pad", label: "Snap to Pad" },
  ];

  return (
    <section className="relative flex h-[430px] flex-col overflow-hidden rounded-xl border border-cockpit-border bg-cockpit-panel">
      <div className="z-10 flex items-center justify-between border-b border-cockpit-border bg-slate-900/90 px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            3D Arena Viewport
          </h2>
          {telemetry && (
            <span className="font-mono text-[11px] text-sky-300">
              ENU ({telemetry.pose.x.toFixed(2)}, {telemetry.pose.y.toFixed(2)},{" "}
              {telemetry.pose.z.toFixed(2)}) m
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setCameraMode(m.id)}
              className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                cameraMode === m.id
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div ref={containerRef} className="relative flex-1 cursor-grab active:cursor-grabbing" />
    </section>
  );
}
