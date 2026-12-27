"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { DigitalTwinCamPip } from "@/components/cameras/DigitalTwinCamPip";
import { enuQuaternionToThree, enuToThreeCoords } from "@/lib/avionics";
import { TRAIL_MAX_POINTS, VIEWPORT_DEFAULTS } from "@/lib/constants";
import type {
  CameraBundle,
  PublicConfig,
  TelemetryFrame,
  TreePlacementConfig,
} from "@/lib/contracts";

export type CameraMode = "orbit" | "follow" | "pad" | "top";

interface DroneViewport3DProps {
  telemetry: TelemetryFrame | null;
  config: PublicConfig | null;
  trail: TelemetryFrame[];
  cameras?: CameraBundle | null;
  expectedMarkerIds?: number[];
  showCameraPipControls?: boolean;
  className?: string;
}

/** Map World ENU coordinates (x=East, y=North, z=Up) to Three.js Y-Up scene coordinates. */
function enuToThree(x: number, y: number, z: number): THREE.Vector3 {
  const [tx, ty, tz] = enuToThreeCoords(x, y, z);
  return new THREE.Vector3(tx, ty, tz);
}

/** Organic multi-lobe citrus crown layout matching MuJoCo `world_builder.py`. */
const CANOPY_LOBES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0.0, 0.0, 0.22, 0.62, 0],
  [0.46, 0.14, 0.06, 0.50, 1],
  [-0.44, 0.20, 0.10, 0.52, 1],
  [0.16, -0.48, 0.08, 0.48, 0],
  [-0.22, -0.42, 0.24, 0.46, 1],
  [0.32, 0.36, 0.44, 0.44, 2],
  [-0.28, 0.32, 0.48, 0.42, 2],
  [0.04, -0.08, 0.64, 0.44, 2],
];

const BRANCH_ANGLES = [0.2, 2.3, 4.3] as const;

/** Build a realistic multi-layer Three.js citrus tree group with trunk, limbs, foliage, and lemons. */
function buildCitrusTreeMesh(
  tree: TreePlacementConfig,
  lemonRadiusM: number,
  materials: {
    soil: THREE.Material;
    barkDark: THREE.Material;
    bark: THREE.Material;
    canopies: THREE.Material[];
    lemon: THREE.Material;
  }
): THREE.Group {
  const group = new THREE.Group();
  const basePos = enuToThree(tree.x_m, tree.y_m, 0);
  group.position.copy(basePos);

  const th = tree.trunk_height_m;
  const tr = tree.trunk_radius_m;
  const cr = tree.canopy_radius_m;
  const rot = tree.rotation_rad;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  // Earthy mulch soil mound
  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(cr * 0.68, cr * 0.78, 0.04, 18),
    materials.soil
  );
  soil.position.y = 0.02;
  group.add(soil);

  // Root flare + tapered organic bark trunk
  const rootFlare = new THREE.Mesh(
    new THREE.CylinderGeometry(tr * 1.05, tr * 1.65, 0.24, 10),
    materials.barkDark
  );
  rootFlare.position.y = 0.12;
  group.add(rootFlare);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(tr * 0.76, tr * 1.12, th, 10),
    materials.bark
  );
  trunk.position.set(0.02 * cosR, th * 0.5 + 0.08, -0.02 * sinR);
  trunk.rotation.z = -0.04 * cosR;
  trunk.rotation.x = -0.04 * sinR;
  group.add(trunk);

  // Three angled wooden primary limbs
  const branchStartZ = th * 0.78;
  const branchLen = cr * 0.56;
  const branchGeom = new THREE.CylinderGeometry(tr * 0.34, tr * 0.56, branchLen, 8);
  BRANCH_ANGLES.forEach((baseAng) => {
    const ang = baseAng + rot;
    const limb = new THREE.Mesh(branchGeom, materials.bark);
    const tilt = 0.55;
    const midR = (branchLen * 0.5) * Math.sin(tilt);
    const midZ = branchStartZ + (branchLen * 0.5) * Math.cos(tilt);
    limb.position.copy(enuToThree(Math.cos(ang) * midR, Math.sin(ang) * midR, midZ));
    limb.lookAt(
      enuToThree(
        Math.cos(ang) * branchLen * Math.sin(tilt),
        Math.sin(ang) * branchLen * Math.sin(tilt),
        branchStartZ + branchLen * Math.cos(tilt)
      )
    );
    limb.rotateX(Math.PI / 2);
    group.add(limb);
  });

  // Multi-layered organic faceted foliage lobes (rich Mediterranean citrus greens)
  const canopyBaseZ = th + cr * 0.25;
  const leafGeom = new THREE.IcosahedronGeometry(1, 2);
  CANOPY_LOBES.forEach(([dxR, dyR, dzR, radR, shadeIdx]) => {
    const lx = (dxR * cosR - dyR * sinR) * cr;
    const ly = (dxR * sinR + dyR * cosR) * cr;
    const lz = canopyBaseZ + dzR * cr;
    const lr = radR * cr;
    const lobe = new THREE.Mesh(leafGeom, materials.canopies[shadeIdx]);
    lobe.position.copy(enuToThree(lx, ly, lz));
    lobe.scale.set(lr * 1.08, lr * 0.86, lr * 0.96);
    lobe.rotation.set(dxR * 1.3, rot + dzR, dyR * 1.2);
    group.add(lobe);
  });

  // Hanging bright-yellow citrus lemons around outer canopy
  if (tree.lemon_count > 0) {
    const lemonGeom = new THREE.SphereGeometry(lemonRadiusM, 12, 10);
    for (let i = 0; i < tree.lemon_count; i++) {
      const ang = rot + (2 * Math.PI * i) / tree.lemon_count + 0.4;
      const ringR = cr * 0.84;
      const lx = Math.cos(ang) * ringR;
      const ly = Math.sin(ang) * ringR;
      const lz = canopyBaseZ + cr * 0.22 + Math.sin(ang * 2) * cr * 0.24;
      const lemon = new THREE.Mesh(lemonGeom, materials.lemon);
      lemon.position.copy(enuToThree(lx, ly, lz));
      lemon.scale.set(1.0, 1.28, 1.0);
      group.add(lemon);
    }
  }

  return group;
}

/** Procedurally render a high-contrast 4-ArUco landing pad canvas texture for Three.js. */
function createPadCanvasTexture(
  padCfg: PublicConfig["landing_pad"] | undefined
): THREE.CanvasTexture {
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

      const cell = mSize / 6;
      ctx.fillStyle = "#f8fafc";
      for (let row = 1; row <= 4; row++) {
        for (let col = 1; col <= 4; col++) {
          if ((row * 3 + col * 5 + idx * 7) % 2 === 0) {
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

/** Full-height interactive Three.js 3D orchard arena with realistic citrus trees. */
export function DroneViewport3D({
  telemetry,
  config,
  trail,
  cameras = null,
  expectedMarkerIds = [0, 1, 2, 3],
  showCameraPipControls = false,
  className = "h-full",
}: DroneViewport3DProps) {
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
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#000000");
    scene.fog = new THREE.Fog("#000000", 22, 58);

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
    controls.target.set(0, 0.5, 0);

    // Rich outdoor orchard lighting
    const hemi = new THREE.HemisphereLight("#bae6fd", "#1e3a1e", 0.95);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight("#fffbeb", 1.35);
    sun.position.set(8, 16, 7);
    scene.add(sun);

    // Classic MuJoCo checkered slate-blue ground plane
    const checkerCanvas = document.createElement("canvas");
    checkerCanvas.width = 64;
    checkerCanvas.height = 64;
    const cCtx = checkerCanvas.getContext("2d");
    if (cCtx) {
      cCtx.fillStyle = "#334d66";
      cCtx.fillRect(0, 0, 64, 64);
      cCtx.fillStyle = "#1a2633";
      cCtx.fillRect(0, 0, 32, 32);
      cCtx.fillRect(32, 32, 32, 32);
    }
    const groundTex = new THREE.CanvasTexture(checkerCanvas);
    groundTex.wrapS = THREE.RepeatWrapping;
    groundTex.wrapT = THREE.RepeatWrapping;
    groundTex.repeat.set(VIEWPORT_DEFAULTS.groundDivisions / 2, VIEWPORT_DEFAULTS.groundDivisions / 2);
    groundTex.magFilter = THREE.NearestFilter;

    const turf = new THREE.Mesh(
      new THREE.PlaneGeometry(VIEWPORT_DEFAULTS.groundSizeM, VIEWPORT_DEFAULTS.groundSizeM),
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.92 })
    );
    turf.rotation.x = -Math.PI / 2;
    turf.position.y = -0.004;
    scene.add(turf);

    // 4-ArUco landing pad
    const padSize = config?.landing_pad.size_m ?? 1.2;
    const padThick = config?.landing_pad.thickness_m ?? 0.015;
    const padTex = createPadCanvasTexture(config?.landing_pad);
    const padMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.72 });
    const padMesh = new THREE.Mesh(new THREE.BoxGeometry(padSize, padThick, padSize), padMat);
    padMesh.position.set(0, padThick / 2, 0);
    scene.add(padMesh);

    // Geofence wireframe cube (flashes red on boundary clamp)
    let gfLineMat: THREE.LineBasicMaterial | null = null;
    const gf = config?.geofence;
    if (gf) {
      const gfW = gf.max_x_m - gf.min_x_m;
      const gfH = gf.max_z_m - gf.min_z_m;
      const gfD = gf.max_y_m - gf.min_y_m;
      const gfEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(gfW, gfH, gfD));
      gfLineMat = new THREE.LineBasicMaterial({
        color: "#38bdf8",
        transparent: true,
        opacity: 0.24,
      });
      const gfLines = new THREE.LineSegments(gfEdges, gfLineMat);
      gfLines.position.set(
        (gf.min_x_m + gf.max_x_m) / 2,
        (gf.min_z_m + gf.max_z_m) / 2,
        -(gf.min_y_m + gf.max_y_m) / 2
      );
      scene.add(gfLines);
    }

    // Realistic procedural citrus trees + collision highlight cylinders
    const trees = config?.orchard?.phase0_trees ?? [];
    const lemonRadiusM = config?.orchard?.lemon_radius_m ?? 0.055;
    const treeAlertMeshes = new Map<string, THREE.Mesh>();
    const treeAlertMat = new THREE.MeshBasicMaterial({
      color: "#ef4444",
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });
    const treeMaterials = {
      soil: new THREE.MeshStandardMaterial({ color: "#4a3321", roughness: 0.95 }),
      barkDark: new THREE.MeshStandardMaterial({ color: "#3f2818", roughness: 0.92 }),
      bark: new THREE.MeshStandardMaterial({ color: "#5c3d26", roughness: 0.88 }),
      canopies: [
        new THREE.MeshStandardMaterial({ color: "#15471a", roughness: 0.86, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: "#1f6824", roughness: 0.80, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: "#31852d", roughness: 0.74, flatShading: true }),
      ],
      lemon: new THREE.MeshStandardMaterial({
        color: "#fde047",
        emissive: "#854d0e",
        emissiveIntensity: 0.18,
        roughness: 0.38,
      }),
    };
    trees.forEach((treeCfg) => {
      scene.add(buildCitrusTreeMesh(treeCfg, lemonRadiusM, treeMaterials));
      const alertRadius = treeCfg.canopy_radius_m * 0.96;
      const alertHeight = treeCfg.trunk_height_m + treeCfg.canopy_radius_m * 1.28;
      const alertMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(alertRadius, alertRadius, alertHeight, 16, 1, true),
        treeAlertMat
      );
      alertMesh.position.copy(enuToThree(treeCfg.x_m, treeCfg.y_m, alertHeight * 0.5));
      alertMesh.visible = false;
      scene.add(alertMesh);
      treeAlertMeshes.set(treeCfg.tree_id, alertMesh);
    });

    // Articulated Quadrotor assembly
    const droneGroup = new THREE.Group();
    droneGroup.rotation.order = "YXZ";
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.08, 0.22),
      new THREE.MeshStandardMaterial({ color: "#1e293b", metalness: 0.45, roughness: 0.35 })
    );
    droneGroup.add(chassis);

    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 12, 12),
      new THREE.MeshStandardMaterial({
        color: "#facc15",
        emissive: "#ca8a04",
        emissiveIntensity: 0.6,
      })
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

    // Landing gear skids matching MuJoCo collider bottom
    [-0.13, 0.13].forEach((sz) => {
      const skid = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.018, 0.018), armMat);
      skid.position.set(0, -0.09, sz);
      droneGroup.add(skid);
      [-0.08, 0.08].forEach((sx) => {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.07, 0.014), armMat);
        strut.position.set(sx, -0.055, sz * 0.85);
        droneGroup.add(strut);
      });
    });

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

    // Trajectory trail ribbon
    const trailGeometry = new THREE.BufferGeometry();
    const trailPositions = new Float32Array(TRAIL_MAX_POINTS * 3);
    trailGeometry.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
    trailGeometry.setDrawRange(0, 0);
    const trailLine = new THREE.Line(
      trailGeometry,
      new THREE.LineBasicMaterial({ color: "#facc15", transparent: true, opacity: 0.9 })
    );
    scene.add(trailLine);

    // Vertical drop-line + ground footprint ring for instant 3D depth & pad alignment
    const dropLineGeometry = new THREE.BufferGeometry();
    dropLineGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([0, 0.15, 0, 0, 0.02, 0]), 3)
    );
    const dropLineMaterial = new THREE.LineDashedMaterial({
      color: "#6ee7b7",
      dashSize: 0.12,
      gapSize: 0.08,
      transparent: true,
      opacity: 0.8,
    });
    const dropLine = new THREE.Line(dropLineGeometry, dropLineMaterial);
    dropLine.computeLineDistances();
    scene.add(dropLine);

    const dropRingGeometry = new THREE.RingGeometry(0.18, 0.23, 32);
    const dropRingMaterial = new THREE.MeshBasicMaterial({
      color: "#6ee7b7",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    });
    const dropRing = new THREE.Mesh(dropRingGeometry, dropRingMaterial);
    dropRing.rotation.x = -Math.PI / 2;
    dropRing.position.set(0, 0.022, 0);
    scene.add(dropRing);

    const padCenterX = config?.landing_pad.center_m[0] ?? 0;
    const padCenterY = config?.landing_pad.center_m[1] ?? 0;
    const padTolRadius = config?.landing_pad.landing_tolerance_radius_m ?? 0.55;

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

        // Use singularity-free unit quaternion for silky 360° backflips & barrel rolls
        const hasQuat =
          latest.pose.qx !== 0 ||
          latest.pose.qy !== 0 ||
          latest.pose.qz !== 0 ||
          Math.abs(latest.pose.roll) + Math.abs(latest.pose.pitch) + Math.abs(latest.pose.yaw) <
            1e-4;
        if (hasQuat) {
          const [tx, ty, tz, tw] = enuQuaternionToThree(
            latest.pose.qw,
            latest.pose.qx,
            latest.pose.qy,
            latest.pose.qz
          );
          droneGroup.quaternion.set(tx, ty, tz, tw).normalize();
        } else {
          droneGroup.rotation.set(latest.pose.roll, latest.pose.yaw, -latest.pose.pitch);
        }

        if (latest.safety.motors_armed && !latest.safety.estop_active) {
          rotorMeshes.forEach((m) => {
            m.rotation.y += VIEWPORT_DEFAULTS.rotorSpinRadPerFrame;
          });
        }

        // Update vertical drop-line & ground footprint ring directly below UAV
        const dropAttr = dropLineGeometry.getAttribute("position") as THREE.BufferAttribute;
        const groundY = 0.022;
        dropAttr.setXYZ(0, pos.x, Math.max(groundY, pos.y - 0.09), pos.z);
        dropAttr.setXYZ(1, pos.x, groundY, pos.z);
        dropAttr.needsUpdate = true;
        dropLine.computeLineDistances();

        dropRing.position.set(pos.x, groundY, pos.z);
        const overPad =
          Math.hypot(latest.pose.x - padCenterX, latest.pose.y - padCenterY) <= padTolRadius;
        const dropColor = overPad ? "#6ee7b7" : "#facc15";
        dropLineMaterial.color.set(dropColor);
        dropRingMaterial.color.set(dropColor);
        const ringScale = 1 + Math.min(0.6, Math.max(0, latest.pose.z - 0.15) * 0.12);
        dropRing.scale.set(ringScale, ringScale, 1);

        // Highlight geofence wireframe & contacted tree cylinder in red
        if (gfLineMat) {
          if (latest.safety.geofence_clamped) {
            gfLineMat.color.set("#ef4444");
            gfLineMat.opacity = 0.78;
          } else {
            gfLineMat.color.set("#38bdf8");
            gfLineMat.opacity = 0.24;
          }
        }
        const collidedId = latest.safety.collided_obstacle;
        treeAlertMeshes.forEach((mesh, treeId) => {
          mesh.visible = collidedId === treeId;
        });

        if (cameraModeRef.current === "follow") {
          const desired = pos
            .clone()
            .add(new THREE.Vector3(...VIEWPORT_DEFAULTS.followOffset));
          camera.position.lerp(desired, 0.09);
          controls.target.lerp(pos, 0.14);
        } else if (cameraModeRef.current === "pad") {
          camera.position.lerp(new THREE.Vector3(...VIEWPORT_DEFAULTS.snapPadCameraPos), 0.08);
          controls.target.lerp(new THREE.Vector3(0, 0.15, 0), 0.12);
        } else if (cameraModeRef.current === "top") {
          camera.position.lerp(new THREE.Vector3(...VIEWPORT_DEFAULTS.topDownCameraPos), 0.08);
          controls.target.lerp(new THREE.Vector3(0, 0, 0), 0.12);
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
      groundTex.dispose();
      dropLineGeometry.dispose();
      dropLineMaterial.dispose();
      dropRingGeometry.dispose();
      dropRingMaterial.dispose();
      gfLineMat?.dispose();
      treeAlertMat.dispose();
      renderer.dispose();
    };
  }, [config]);

  const modes: ReadonlyArray<{ id: CameraMode; label: string }> = [
    { id: "orbit", label: "Free Orbit" },
    { id: "follow", label: "Follow Drone" },
    { id: "pad", label: "Snap to Pad" },
    { id: "top", label: "Top-Down" },
  ];

  return (
    <section
      className={`relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-300/25 bg-black ${className}`}
    >
      <div className="z-10 flex items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-3 py-1.5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            Digital Twin
          </h2>
          {telemetry && (
            <span className="flex items-center gap-1.5 text-[10.5px] font-bold">
              <span className="text-red-400">X {telemetry.pose.x.toFixed(2)}</span>
              <span className="text-emerald-400">Y {telemetry.pose.y.toFixed(2)}</span>
              <span className="text-sky-400">Z {telemetry.pose.z.toFixed(2)}</span>
              <span className="text-emerald-300/50">m</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setCameraMode(m.id)}
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                cameraMode === m.id
                  ? "border-emerald-300 bg-emerald-300 text-black"
                  : "border-emerald-300/25 bg-black text-emerald-300/80 hover:bg-emerald-300/15"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
        {(telemetry?.active_trick ||
          telemetry?.safety.collision_active ||
          telemetry?.safety.geofence_clamped) && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2">
            {telemetry.active_trick && (
              <span className="rounded bg-sky-400/95 px-2.5 py-0.5 text-[10px] font-extrabold tracking-widest text-black shadow">
                ACRO: {telemetry.active_trick.replace("_", " ")}
              </span>
            )}
            {telemetry.safety.collision_active && (
              <span className="rounded bg-red-600/90 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white shadow">
                COLLISION
                {telemetry.safety.collided_obstacle
                  ? `: ${telemetry.safety.collided_obstacle.toUpperCase()}`
                  : ""}
              </span>
            )}
            {telemetry.safety.geofence_clamped && (
              <span className="rounded bg-amber-500/90 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-black shadow">
                GEOFENCE CLAMP
              </span>
            )}
          </div>
        )}
        {showCameraPipControls && (
          <DigitalTwinCamPip cameras={cameras} expectedMarkerIds={expectedMarkerIds} />
        )}
      </div>
    </section>
  );
}
