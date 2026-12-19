import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

// Pre-allocated scratch math helpers (zero per-frame GC inside animation loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

function createSignTexture(title, subtitle, accentHex, bgHex = "#0c1412") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle metallic bevel frame
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "700 44px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title, canvas.width / 2, subtitle ? 64 : 80);

  if (subtitle) {
    ctx.fillStyle = accentHex;
    ctx.font = "600 24px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText(subtitle, canvas.width / 2, 114);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoadNetworkTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");

  // Base dark brushed concrete stone slab
  ctx.fillStyle = "#171c1b";
  ctx.fillRect(0, 0, 1024, 1024);

  // Paver grid lines on sidewalks
  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();
  }

  // UV mapping helper: world (-5..+5) maps to (0..1024)
  const toPx = (v) => ((v + 5) / 10) * 1024;
  const fillWorldRect = (x0, z0, x1, z1, fill, stroke = null) => {
    const px = toPx(x0);
    const pz = toPx(z0);
    const pw = toPx(x1) - px;
    const ph = toPx(z1) - pz;
    ctx.fillStyle = fill;
    ctx.fillRect(px, pz, pw, ph);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.strokeRect(px, pz, pw, ph);
    }
  };

  // Raised sidewalk curbing
  fillWorldRect(-4.65, -4.65, -1.25, 4.65, "#232928", "rgba(255,255,255,0.12)");
  fillWorldRect(1.05, 0.72, 4.65, 4.65, "#202625", "rgba(255,255,255,0.10)");
  fillWorldRect(1.05, -4.65, 4.65, -1.32, "#1c2121", "rgba(255,255,255,0.09)");

  // Main North-South Avenue Asphalt (-1.25 .. 1.05)
  fillWorldRect(-1.25, -5.0, 1.05, 5.0, "#101417");
  // East-West Cross Avenue (-1.32 .. 0.72, x = 1.05 .. 5.0)
  fillWorldRect(1.05, -1.32, 5.0, 0.72, "#0f1316");
  // Side Quiet Shortcut Spur along x = 2.8 .. 3.55, z = 0.72 .. 5.0
  fillWorldRect(2.75, 0.72, 3.62, 5.0, "#0d1013");

  // Asphalt micro-aggregate grain for photorealism
  for (let i = 0; i < 4200; i++) {
    const gx = (Math.sin(i * 12.9898) * 0.5 + 0.5) * 1024;
    const gy = (Math.cos(i * 78.233) * 0.5 + 0.5) * 1024;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.22)";
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Subtle dashed center lane dividers
  ctx.strokeStyle = "rgba(250, 204, 21, 0.42)";
  ctx.lineWidth = 4;
  ctx.setLineDash([22, 22]);
  ctx.beginPath();
  ctx.moveTo(toPx(-0.1), toPx(-4.9));
  ctx.lineTo(toPx(-0.1), toPx(-1.75));
  ctx.moveTo(toPx(-0.1), toPx(1.15));
  ctx.lineTo(toPx(-0.1), toPx(4.9));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(toPx(1.55), toPx(-0.3));
  ctx.lineTo(toPx(4.9), toPx(-0.3));
  ctx.stroke();
  ctx.setLineDash([]);

  // Zebra Crosswalks around intersection
  ctx.fillStyle = "rgba(226, 232, 240, 0.58)";
  for (let i = 0; i < 6; i++) {
    const x = -1.02 + i * 0.34;
    fillWorldRect(x, 0.84, x + 0.17, 1.38, "rgba(226, 232, 240, 0.56)");
    fillWorldRect(x, -1.9, x + 0.17, -1.36, "rgba(226, 232, 240, 0.52)");
  }
  for (let i = 0; i < 5; i++) {
    const z = -1.12 + i * 0.38;
    fillWorldRect(1.16, z, 1.66, z + 0.18, "rgba(226, 232, 240, 0.48)");
  }

  // Curb highlights
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 3;
  ctx.strokeRect(toPx(-1.25), 0, toPx(1.05) - toPx(-1.25), 1024);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeatmapTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 512, 512);

  const addBlob = (wx, wz, radPx, c0, c1) => {
    const px = ((wx + 5) / 10) * 512;
    const py = ((wz + 5) / 10) * 512;
    const g = ctx.createRadialGradient(px, py, 4, px, py, radPx);
    g.addColorStop(0, c0);
    g.addColorStop(0.45, c1);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, radPx, 0, Math.PI * 2);
    ctx.fill();
  };

  // Busy cafe sidewalk, crosswalk, food truck plaza & metro apron
  addBlob(-1.35, 0.35, 86, "rgba(239, 68, 68, 0.92)", "rgba(245, 158, 11, 0.52)");
  addBlob(-0.8, 1.15, 72, "rgba(245, 158, 11, 0.85)", "rgba(197, 243, 106, 0.45)");
  addBlob(1.35, 1.25, 78, "rgba(239, 68, 68, 0.86)", "rgba(249, 115, 22, 0.48)");
  addBlob(-1.25, 2.35, 62, "rgba(197, 243, 106, 0.72)", "rgba(34, 197, 94, 0.34)");
  addBlob(-1.3, -3.1, 64, "rgba(245, 158, 11, 0.75)", "rgba(197, 243, 106, 0.35)");
  addBlob(0.15, 0.95, 52, "rgba(249, 115, 22, 0.65)", "rgba(197, 243, 106, 0.28)");

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWindowGridTexture(rows, cols, litProb, warmHex, coolHex, seedOffset = 0) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0b0f12";
  ctx.fillRect(0, 0, 256, 256);

  const padX = 20;
  const padY = 22;
  const cellW = (256 - padX * 2) / cols;
  const cellH = (256 - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const h = Math.abs(Math.sin((r * 7 + c * 13 + seedOffset) * 19.37));
      const x = padX + c * cellW + 6;
      const y = padY + r * cellH + 8;
      const w = cellW - 12;
      const hh = cellH - 14;

      if (h < litProb) {
        const g = ctx.createLinearGradient(x, y, x, y + hh);
        g.addColorStop(0, warmHex);
        g.addColorStop(1, "#b45309");
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = coolHex;
      }
      ctx.fillRect(x, y, w, hh);

      // Window mullions
      ctx.strokeStyle = "#11161a";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, hh);
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w / 2, y + hh);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLightConeTexture(rgbStr) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, `rgba(${rgbStr}, 0.62)`);
  g.addColorStop(0.35, `rgba(${rgbStr}, 0.25)`);
  g.addColorStop(1, `rgba(${rgbStr}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialGlowTexture(innerRgba, midRgba) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.42, midRgba);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAwningTexture(stripeA, stripeB) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const count = 8;
  const sw = 256 / count;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
    ctx.fillRect(i * sw, 0, sw + 1, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSonarRingTexture(hexRgba) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);

  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.74, "rgba(0,0,0,0)");
  g.addColorStop(0.88, hexRgba);
  g.addColorStop(0.95, "rgba(197, 243, 106, 0.85)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBadgeSymbolTexture(kind) {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 192, 192);

  // Dark glowing backing circle
  const g = ctx.createRadialGradient(96, 96, 20, 96, 96, 90);
  g.addColorStop(0, "#10b981");
  g.addColorStop(0.66, "#065f46");
  g.addColorStop(1, "rgba(6, 95, 70, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(96, 96, 90, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#062c22";
  ctx.strokeStyle = "#6ee7b7";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(96, 96, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#ecfdf5";
  if (kind === "shield") {
    ctx.beginPath();
    ctx.moveTo(96, 52);
    ctx.lineTo(130, 66);
    ctx.quadraticCurveTo(130, 114, 96, 138);
    ctx.quadraticCurveTo(62, 114, 62, 66);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#059669";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(81, 95);
    ctx.lineTo(92, 106);
    ctx.lineTo(114, 82);
    ctx.stroke();
  } else if (kind === "cross") {
    ctx.fillStyle = "#34d399";
    ctx.fillRect(86, 60, 20, 72);
    ctx.fillRect(60, 86, 72, 20);
  } else {
    // Guardian Bell /Beacon
    ctx.beginPath();
    ctx.arc(96, 86, 24, Math.PI, 0);
    ctx.lineTo(126, 116);
    ctx.lineTo(66, 116);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(96, 126, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Composite 3D Vehicle builders (7+ distinct parts)
function buildAutoRickshaw(materials) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.64), materials.autoGreen);
  body.position.set(0, 0.2, 0);
  body.castShadow = true;
  g.add(body);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.52), materials.autoYellow);
  hood.position.set(0, 0.44, -0.04);
  hood.castShadow = true;
  g.add(hood);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.56), materials.autoYellow);
  roof.position.set(0, 0.58, -0.04);
  g.add(roof);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.04), materials.darkGlass);
  windshield.position.set(0, 0.42, 0.24);
  windshield.rotation.x = -0.22;
  g.add(windshield);

  const tireGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.06, 12);
  const wheelCoords = [
    [-0.19, 0.09, -0.2],
    [0.19, 0.09, -0.2],
    [0, 0.09, 0.25],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const w = new THREE.Mesh(tireGeo, materials.tireRubber);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, wy, wz);
    g.add(w);
  }

  const hl = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), materials.headlightMat);
  hl.position.set(0, 0.24, 0.33);
  g.add(hl);

  const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.95), materials.headlightBeamMat);
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0.03, 0.78);
  g.add(beam);

  return g;
}

function buildSedan(materials) {
  const g = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 1.12), materials.carMetallic);
  chassis.position.set(0, 0.19, 0);
  chassis.castShadow = true;
  g.add(chassis);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.22, 0.6), materials.darkGlass);
  cabin.position.set(0, 0.38, -0.05);
  cabin.castShadow = true;
  g.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.48), materials.carMetallic);
  roof.position.set(0, 0.49, -0.06);
  g.add(roof);

  const tireGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12);
  for (const [wx, wz] of [
    [-0.28, 0.34],
    [0.28, 0.34],
    [-0.28, -0.34],
    [0.28, -0.34],
  ]) {
    const w = new THREE.Mesh(tireGeo, materials.tireRubber);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.1, wz);
    g.add(w);
  }

  for (const sx of [-0.18, 0.18]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.04), materials.headlightMat);
    hl.position.set(sx, 0.22, 0.56);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.04), materials.taillightMat);
    tl.position.set(sx, 0.22, -0.56);
    g.add(tl);
  }

  const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 1.3), materials.headlightBeamMat);
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0.03, 1.2);
  g.add(beam);

  return g;
}

function buildFoodTruck(materials, awningTex) {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.72, 1.48), materials.creamVan);
  hull.position.set(0, 0.48, 0);
  hull.castShadow = true;
  g.add(hull);

  const lowerTrim = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 1.5), materials.terracotta);
  lowerTrim.position.set(0, 0.22, 0);
  g.add(lowerTrim);

  // Glowing open service counter window on -X side facing sidewalk
  const windowGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.34), materials.warmGlowPanel);
  windowGlow.rotation.y = -Math.PI / 2;
  windowGlow.position.set(-0.39, 0.52, -0.1);
  g.add(windowGlow);

  // Striped market awning above hatch
  const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.75 });
  const awning = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 0.85), awningMat);
  awning.position.set(-0.56, 0.74, -0.1);
  awning.rotation.z = 0.28;
  awning.castShadow = true;
  g.add(awning);

  const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.04), materials.darkGlass);
  cabGlass.position.set(0, 0.56, 0.74);
  g.add(cabGlass);

  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.7), materials.warmSignBox);
  sign.position.set(0, 0.94, 0);
  g.add(sign);

  const tireGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12);
  for (const [wx, wz] of [
    [-0.38, 0.45],
    [0.38, 0.45],
    [-0.38, -0.45],
    [0.38, -0.45],
  ]) {
    const w = new THREE.Mesh(tireGeo, materials.tireRubber);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.12, wz);
    g.add(w);
  }
  return g;
}

function buildPedestrian(colorHex, materials) {
  const g = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.7 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.21, 0.09), coatMat);
  torso.position.y = 0.27;
  torso.castShadow = true;
  g.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 10), materials.skinMat);
  head.position.y = 0.43;
  head.castShadow = true;
  g.add(head);

  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.16, 0.055), materials.trouserMat);
  legL.position.set(-0.032, 0.09, 0);
  g.add(legL);

  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.16, 0.055), materials.trouserMat);
  legR.position.set(0.032, 0.09, 0);
  g.add(legR);

  g.userData.legL = legL;
  g.userData.legR = legR;
  return g;
}

export function HeroDiorama3D({
  modelIndex = 0,
  subStep = 2,
  focusCorridor = "active",
  resetOrbitTick = 0,
  onOrbitChange,
}) {
  const mountRef = useRef(null);
  const [webglUnsupported, setWebglUnsupported] = useState(false);

  const stateRef = useRef({
    modelIndex,
    subStep,
    focusCorridor,
    pointerX: 0,
    pointerY: 0,
    dragYaw: 0,
    dragPitch: 0,
    isDragging: false,
    hasOrbited: false,
  });
  useEffect(() => {
    stateRef.current.modelIndex = modelIndex;
    stateRef.current.subStep = subStep;
    stateRef.current.focusCorridor = focusCorridor;
  }, [modelIndex, subStep, focusCorridor]);

  useEffect(() => {
    if (resetOrbitTick > 0) {
      stateRef.current.dragYaw = 0;
      stateRef.current.dragPitch = 0;
      stateRef.current.hasOrbited = false;
      onOrbitChange?.(false);
    }
  }, [resetOrbitTick, onOrbitChange]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return undefined;

    // 1. Software-WebGL probe & capability guard
    let isSoftwareGl = false;
    let webglAvailable = true;
    try {
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2") || probe.getContext("webgl");
      if (!gl) {
        webglAvailable = false;
      } else {
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || "");
        isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    } catch {
      webglAvailable = false;
    }

    if (!webglAvailable) {
      setWebglUnsupported(true);
      return undefined;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = Math.max(300, container.clientWidth || 720);
    let height = Math.max(280, container.clientHeight || 520);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = "hh-webgl-canvas";
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const onContextLost = (e) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070a08, 0.016);

    // Studio environment reflections (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(27, width / height, 0.5, 90);
    camera.position.set(13.6, 11.4, 13.8);
    camera.lookAt(0, 0.85, 0);

    // 2. Three-Point Architectural Studio Lighting Rig (warm/cool contrast)
    const hemiLight = new THREE.HemisphereLight(0x88b4d8, 0x161b18, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe9c2, 1.35);
    keyLight.position.set(-9, 16, 10);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    keyLight.shadow.camera.left = -7.2;
    keyLight.shadow.camera.right = 7.2;
    keyLight.shadow.camera.top = 7.2;
    keyLight.shadow.camera.bottom = -7.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.75);
    rimLight.position.set(11, 8, -11);
    scene.add(rimLight);

    const streetWarmFill = new THREE.PointLight(0xf59e0b, 1.8, 12, 1.6);
    streetWarmFill.position.set(-1.1, 2.6, 0.4);
    scene.add(streetWarmFill);

    // 3. Procedural Materials & High-Anisotropy Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables = [];
    const trackTex = (t) => {
      t.anisotropy = maxAniso;
      disposables.push(t);
      return t;
    };

    const roadTex = trackTex(createRoadNetworkTexture());
    const heatmapTex = trackTex(createHeatmapTexture());
    const winWarm1 = trackTex(createWindowGridTexture(3, 3, 0.62, "#fde68a", "#17212b", 1));
    const winWarm2 = trackTex(createWindowGridTexture(2, 3, 0.7, "#fed7aa", "#161e26", 5));
    const winDark = trackTex(createWindowGridTexture(3, 4, 0.28, "#bae6fd", "#131a22", 11));
    const coneTexWarm = trackTex(createLightConeTexture("254, 240, 138"));
    const poolTexWarm = trackTex(createRadialGlowTexture("rgba(253, 224, 71, 0.55)", "rgba(251, 191, 36, 0.16)"));
    const poolTexEmerald = trackTex(createRadialGlowTexture("rgba(52, 211, 153, 0.52)", "rgba(16, 185, 129, 0.14)"));
    const awningCafeTex = trackTex(createAwningTexture("#9a3412", "#f59e0b"));
    const awningMarketTex = trackTex(createAwningTexture("#b91c1c", "#fef3c7"));
    const sonarEmeraldTex = trackTex(createSonarRingTexture("rgba(16, 185, 129, 0.75)"));
    const badgeShieldTex = trackTex(createBadgeSymbolTexture("shield"));
    const badgeCrossTex = trackTex(createBadgeSymbolTexture("cross"));
    const badgeBellTex = trackTex(createBadgeSymbolTexture("bell"));

    const signPharmacyTex = trackTex(createSignTexture("24h PHARMACY", "MEDICAL · OPEN", "#2dd4bf", "#072624"));
    const signCafeTex = trackTex(createSignTexture("ACTIVE CAFE", "PATIO · 11:30 PM", "#fbbf24", "#241307"));
    const signMetroTex = trackTex(createSignTexture("METRO GATE 2", "STAFFED TRANSIT", "#67e8f9", "#0a1c28"));
    const signHavenTex = trackTex(createSignTexture("24/7 SAFE HUB", "POLICE · GUARDIAN", "#4ade80", "#082016"));

    const sharedMats = {
      darkConcrete: new THREE.MeshStandardMaterial({ color: 0x20262b, roughness: 0.78, metalness: 0.12 }),
      slateWall: new THREE.MeshStandardMaterial({ color: 0x1b2126, roughness: 0.72, metalness: 0.18 }),
      parapetTrim: new THREE.MeshStandardMaterial({ color: 0x333c44, roughness: 0.52, metalness: 0.42 }),
      rooftopMetal: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.36, metalness: 0.72 }),
      darkGlass: new THREE.MeshPhysicalMaterial({ color: 0x0b1520, roughness: 0.12, metalness: 0.15, clearcoat: 1.0 }),
      shutterSteel: new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.38, metalness: 0.78 }),
      autoGreen: new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.42, metalness: 0.25 }),
      autoYellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.36, metalness: 0.15 }),
      carMetallic: new THREE.MeshPhysicalMaterial({ color: 0x94a3b8, roughness: 0.24, metalness: 0.85, clearcoat: 0.9 }),
      creamVan: new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.48, metalness: 0.12 }),
      terracotta: new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.65, metalness: 0.08 }),
      tireRubber: new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9, metalness: 0.05 }),
      skinMat: new THREE.MeshStandardMaterial({ color: 0xd6a57c, roughness: 0.7 }),
      trouserMat: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }),
      headlightMat: new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 2.2 }),
      taillightMat: new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 }),
      headlightBeamMat: new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      warmGlowPanel: new THREE.MeshStandardMaterial({
        color: 0xfde68a,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.4,
        roughness: 0.3,
      }),
      warmSignBox: new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfbbf24,
        emissiveIntensity: 1.35,
      }),
    };

    const diorama = new THREE.Group();
    scene.add(diorama);

    // 4. Frosted Obsidian Glass Pedestal Base + Grounding Shadow
    const glassDeckMat = new THREE.MeshPhysicalMaterial({
      color: 0x121916,
      roughness: 0.18,
      metalness: 0.25,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.92,
    });
    const pedestalRimMat = new THREE.MeshStandardMaterial({
      color: 0x1f2a26,
      roughness: 0.32,
      metalness: 0.72,
    });
    const slabBase = new THREE.Mesh(new THREE.BoxGeometry(10.55, 0.34, 10.55), pedestalRimMat);
    slabBase.position.y = -0.18;
    slabBase.receiveShadow = true;
    diorama.add(slabBase);

    const glassRim = new THREE.Mesh(new THREE.BoxGeometry(10.68, 0.1, 10.68), glassDeckMat);
    glassRim.position.y = -0.05;
    diorama.add(glassRim);

    const glowEdgeMat = new THREE.MeshBasicMaterial({
      color: 0xc5f36a,
      transparent: true,
      opacity: 0.65,
    });
    const glowEdgeFrame = new THREE.Mesh(new THREE.BoxGeometry(10.72, 0.035, 10.72), glowEdgeMat);
    glowEdgeFrame.position.y = -0.02;
    diorama.add(glowEdgeFrame);

    // Road + Sidewalk surface deck (offset cleanly above slab to prevent Z-fighting)
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.68,
      metalness: 0.12,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 10.0), roadMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0.02;
    groundMesh.receiveShadow = true;
    diorama.add(groundMesh);

    // Off-slab laser corridor extensions (leading out cleanly from the active corridor)
    const offBeamMat = new THREE.MeshBasicMaterial({
      color: 0xc5f36a,
      transparent: true,
      opacity: 0.75,
    });
    const beamSouth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 3.2), offBeamMat);
    beamSouth.position.set(-0.1, 0.04, 6.5);
    diorama.add(beamSouth);
    const beamEast = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.03, 0.08), offBeamMat);
    beamEast.position.set(6.5, 0.04, -0.3);
    diorama.add(beamEast);

    // 5. Primary Corridor Route Ribbons (Active Corridor vs Quiet Shortcut)
    const activeRoutePts = [
      new THREE.Vector3(-0.1, 0.045, 4.95),
      new THREE.Vector3(-0.1, 0.045, -0.3),
      new THREE.Vector3(4.95, 0.045, -0.3),
    ];
    const activeRouteCurve = new THREE.CatmullRomCurve3(activeRoutePts, false, "catmullrom", 0.06);
    const activeRouteGeo = new THREE.TubeGeometry(activeRouteCurve, 44, 0.072, 8, false);
    const activeRouteMat = new THREE.MeshStandardMaterial({
      color: 0xc5f36a,
      emissive: 0xa3e635,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });
    const activeRouteMesh = new THREE.Mesh(activeRouteGeo, activeRouteMat);
    diorama.add(activeRouteMesh);

    // Secondary branch up toward Metro Station Gate
    const metroBranchPts = [
      new THREE.Vector3(-0.1, 0.042, -0.3),
      new THREE.Vector3(-0.1, 0.042, -4.85),
    ];
    const metroBranchGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(metroBranchPts), 16, 0.048, 8, false);
    const metroBranchMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x14b8a6,
      emissiveIntensity: 1.15,
    });
    diorama.add(new THREE.Mesh(metroBranchGeo, metroBranchMat));

    // Quiet / Unlit Shortcut Route
    const shortcutPts = [
      new THREE.Vector3(0.4, 0.04, 0.15),
      new THREE.Vector3(3.18, 0.04, 0.15),
      new THREE.Vector3(3.18, 0.04, 4.85),
    ];
    const shortcutGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(shortcutPts, false, "catmullrom", 0.08),
      28,
      0.04,
      8,
      false,
    );
    const shortcutMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      emissive: 0x475569,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.72,
    });
    const shortcutMesh = new THREE.Mesh(shortcutGeo, shortcutMat);
    diorama.add(shortcutMesh);

    // 6. Composite Multi-Part Architectural Buildings
    const addRooftopGear = (bx, by, bz, w, d) => {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.12, d + 0.1), sharedMats.parapetTrim);
      parapet.position.set(bx, by + 0.06, bz);
      parapet.castShadow = true;
      diorama.add(parapet);

      const hvac = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.24, d * 0.32), sharedMats.rooftopMetal);
      hvac.position.set(bx - w * 0.2, by + 0.22, bz - d * 0.16);
      hvac.castShadow = true;
      diorama.add(hvac);

      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 12), sharedMats.parapetTrim);
      tank.position.set(bx + w * 0.22, by + 0.23, bz + d * 0.18);
      diorama.add(tank);
    };

    // --- BLDG 1 (Front-Left): 24h Pharmacy + Model 4 24/7 Haven Extension ---
    const b1H = 2.75;
    const b1MatWin = new THREE.MeshStandardMaterial({
      map: winWarm1,
      emissiveMap: winWarm1,
      emissive: 0xfef08a,
      emissiveIntensity: 0.85,
      roughness: 0.45,
    });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.4, b1H, 2.35), [
      b1MatWin,
      b1MatWin,
      sharedMats.parapetTrim,
      sharedMats.slateWall,
      b1MatWin,
      b1MatWin,
    ]);
    b1.position.set(-2.9, b1H / 2 + 0.02, 2.85);
    b1.castShadow = true;
    b1.receiveShadow = true;
    diorama.add(b1);
    addRooftopGear(-2.9, b1H + 0.02, 2.85, 2.4, 2.35);

    const pharmacyGlassMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x0d9488,
      emissiveIntensity: 1.45,
      roughness: 0.18,
    });
    const pharmacyStorefront = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.82, 1.85), pharmacyGlassMat);
    pharmacyStorefront.position.set(-1.68, 0.46, 2.85);
    diorama.add(pharmacyStorefront);

    const pharmacySignMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.44, 1.45),
      new THREE.MeshBasicMaterial({ map: signPharmacyTex }),
    );
    pharmacySignMesh.position.set(-1.62, 1.08, 2.85);
    diorama.add(pharmacySignMesh);

    const pharmacyFloorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.8),
      new THREE.MeshBasicMaterial({ map: poolTexEmerald, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    pharmacyFloorGlow.rotation.x = -Math.PI / 2;
    pharmacyFloorGlow.position.set(-1.15, 0.032, 2.85);
    diorama.add(pharmacyFloorGlow);

    // --- BLDG 2 (Mid-Left): Active Cafe + Bistro Tables ---
    const b2H = 2.25;
    const b2MatWin = new THREE.MeshStandardMaterial({
      map: winWarm2,
      emissiveMap: winWarm2,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.95,
      roughness: 0.42,
    });
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(2.35, b2H, 1.85), [
      b2MatWin,
      b2MatWin,
      sharedMats.parapetTrim,
      sharedMats.slateWall,
      b2MatWin,
      b2MatWin,
    ]);
    b2.position.set(-2.92, b2H / 2 + 0.02, 0.45);
    b2.castShadow = true;
    b2.receiveShadow = true;
    diorama.add(b2);
    addRooftopGear(-2.92, b2H + 0.02, 0.45, 2.35, 1.85);

    const cafeGlassMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xd97706,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const cafeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.76, 1.56), cafeGlassMat);
    cafeGlass.position.set(-1.72, 0.42, 0.45);
    diorama.add(cafeGlass);

    const cafeAwning = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.06, 1.66),
      new THREE.MeshStandardMaterial({ map: awningCafeTex, roughness: 0.72 }),
    );
    cafeAwning.position.set(-1.46, 0.94, 0.45);
    cafeAwning.rotation.z = -0.26;
    cafeAwning.castShadow = true;
    diorama.add(cafeAwning);

    const cafeSignMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.38, 1.24),
      new THREE.MeshBasicMaterial({ map: signCafeTex }),
    );
    cafeSignMesh.position.set(-1.66, 1.22, 0.45);
    diorama.add(cafeSignMesh);

    // Bistro cafe patio tables & warm stools outside Active Cafe
    for (const tz of [-0.08, 0.82]) {
      const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 12), sharedMats.terracotta);
      tableTop.position.set(-1.42, 0.26, tz);
      diorama.add(tableTop);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 0.24, 8), sharedMats.rooftopMetal);
      leg.position.set(-1.42, 0.14, tz);
      diorama.add(leg);
    }

    // --- BLDG 3 (Mid-Back Left): Dynamic Rolling-Shutter Retail Block ---
    const b3H = 2.45;
    const b3WinMat = new THREE.MeshStandardMaterial({
      map: winDark,
      emissiveMap: winDark,
      emissive: 0xfde047,
      emissiveIntensity: 0.55,
      roughness: 0.5,
    });
    const b3 = new THREE.Mesh(new THREE.BoxGeometry(2.35, b3H, 1.65), [
      b3WinMat,
      b3WinMat,
      sharedMats.parapetTrim,
      sharedMats.slateWall,
      b3WinMat,
      b3WinMat,
    ]);
    b3.position.set(-2.92, b3H / 2 + 0.02, -1.52);
    b3.castShadow = true;
    b3.receiveShadow = true;
    diorama.add(b3);
    addRooftopGear(-2.92, b3H + 0.02, -1.52, 2.35, 1.65);

    const retailInteriorMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.2,
    });
    const retailWindow = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 1.28), retailInteriorMat);
    retailWindow.position.set(-1.74, 0.42, -1.52);
    diorama.add(retailWindow);

    // Animated Metallic Corrugated Rolling Shutter (scales/slides down smoothly after 9:30 PM!)
    const shutterGroup = new THREE.Group();
    shutterGroup.position.set(-1.69, 0.78, -1.52);
    const shutterSheet = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.74, 1.32), sharedMats.shutterSteel);
    shutterSheet.position.y = -0.37;
    shutterGroup.add(shutterSheet);
    for (let r = 0; r < 5; r++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.028, 1.32), sharedMats.parapetTrim);
      rib.position.y = -0.12 - r * 0.14;
      shutterGroup.add(rib);
    }
    diorama.add(shutterGroup);

    // --- BLDG 4 (Back-Left): Metro Station Gate / Arched Canopy ---
    const b4H = 3.25;
    const b4 = new THREE.Mesh(new THREE.BoxGeometry(2.5, b4H, 1.95), [
      b3WinMat,
      b3WinMat,
      sharedMats.parapetTrim,
      sharedMats.slateWall,
      b3WinMat,
      b3WinMat,
    ]);
    b4.position.set(-2.85, b4H / 2 + 0.02, -3.55);
    b4.castShadow = true;
    b4.receiveShadow = true;
    diorama.add(b4);
    addRooftopGear(-2.85, b4H + 0.02, -3.55, 2.5, 1.95);

    // Arched Steel & Glass Metro Canopy (signature architectural element in Concept 1 & 4)
    const metroCanopyGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.72, 16, 1, false, 0, Math.PI);
    const metroCanopyMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.42,
      roughness: 0.14,
      metalness: 0.25,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const metroCanopy = new THREE.Mesh(metroCanopyGeo, metroCanopyMat);
    metroCanopy.rotation.z = Math.PI / 2;
    metroCanopy.rotation.y = Math.PI / 2;
    metroCanopy.position.set(-1.32, 1.06, -3.55);
    diorama.add(metroCanopy);

    // 3 glowing turnstile pillars inside Metro entrance
    const turnstileMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x10b981,
      emissiveIntensity: 1.6,
    });
    for (let g = 0; g < 3; g++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.18), turnstileMat);
      post.position.set(-1.55, 0.34, -3.95 + g * 0.4);
      diorama.add(post);
    }

    const metroSignMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.42, 1.48),
      new THREE.MeshBasicMaterial({ map: signMetroTex }),
    );
    metroSignMesh.position.set(-1.26, 1.42, -3.55);
    diorama.add(metroSignMesh);

    // --- BLDG 5 (Front-Right Mixed Use Corner by Quiet Shortcut) ---
    const b5H = 2.35;
    const b5WinMat = new THREE.MeshStandardMaterial({
      map: winWarm1,
      emissiveMap: winWarm1,
      emissive: 0xfde68a,
      emissiveIntensity: 0.55,
      roughness: 0.55,
    });
    const b5 = new THREE.Mesh(new THREE.BoxGeometry(1.52, b5H, 2.75), [
      b5WinMat,
      b5WinMat,
      sharedMats.parapetTrim,
      sharedMats.slateWall,
      b5WinMat,
      b5WinMat,
    ]);
    b5.position.set(1.94, b5H / 2 + 0.02, 2.55);
    b5.castShadow = true;
    b5.receiveShadow = true;
    diorama.add(b5);
    addRooftopGear(1.94, b5H + 0.02, 2.55, 1.52, 2.75);

    // Balconies facing front-right corridor and east shortcut
    for (let r = 0; r < 2; r++) {
      const balc = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.34), sharedMats.parapetTrim);
      balc.position.set(1.94, 1.08 + r * 0.68, 4.02);
      diorama.add(balc);
    }

    // --- BLDG 6 (Back-Right Quiet Corner Block / Guardian Hub in Model 4) ---
    const b6H = 2.65;
    const b6WinMat = new THREE.MeshStandardMaterial({
      map: winDark,
      emissiveMap: winDark,
      emissive: 0x93c5fd,
      emissiveIntensity: 0.48,
      roughness: 0.52,
    });
    const b6 = new THREE.Mesh(new THREE.BoxGeometry(2.65, b6H, 2.35), [
      b6WinMat,
      b6WinMat,
      sharedMats.parapetTrim,
      sharedMats.slateWall,
      b6WinMat,
      b6WinMat,
    ]);
    b6.position.set(2.75, b6H / 2 + 0.02, -2.75);
    b6.castShadow = true;
    b6.receiveShadow = true;
    diorama.add(b6);
    addRooftopGear(2.75, b6H + 0.02, -2.75, 2.65, 2.35);

    const havenSignMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.42, 0.12),
      new THREE.MeshBasicMaterial({ map: signHavenTex }),
    );
    havenSignMesh.position.set(2.45, 1.24, -1.52);
    diorama.add(havenSignMesh);

    // 7. Streetlamps + Volumetric Light Cones + Ground Light Pools (Hero of Model 2!)
    const lampCoords = [
      { x: -1.16, z: 3.9, dirX: 1, tier: "main" },
      { x: -1.16, z: 1.55, dirX: 1, tier: "main" },
      { x: -1.16, z: -0.65, dirX: 1, tier: "main" },
      { x: -1.16, z: -2.45, dirX: 1, tier: "main" },
      { x: -1.16, z: -4.25, dirX: 1, tier: "main" },
      { x: 1.12, z: 3.4, dirX: -1, tier: "main" },
      { x: 1.12, z: 0.85, dirX: -1, tier: "main" },
      { x: 1.12, z: -1.55, dirX: -1, tier: "sec" },
      { x: 2.35, z: -1.35, dirX: 0, tier: "sec" },
      { x: 3.85, z: -1.35, dirX: 0, tier: "sec" },
      { x: 2.86, z: 1.85, dirX: 1, tier: "sec" },
      { x: 2.86, z: 3.85, dirX: 1, tier: "sec" },
    ];
    const lampNodes = [];
    for (const lp of lampCoords) {
      const pole = new THREE.Group();
      pole.position.set(lp.x, 0.02, lp.z);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 1.65, 8), sharedMats.rooftopMetal);
      post.position.y = 0.825;
      pole.add(post);

      const armShift = lp.dirX * 0.28;
      const armZ = lp.dirX === 0 ? 0.28 : 0;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.05, Math.abs(armShift)), 0.04, Math.max(0.05, armZ)), sharedMats.rooftopMetal);
      arm.position.set(armShift * 0.5, 1.65, armZ * 0.5);
      pole.add(arm);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfbbf24,
        emissiveIntensity: 2.0,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), bulbMat);
      bulb.position.set(armShift, 1.61, armZ);
      pole.add(bulb);

      const coneMat = new THREE.MeshBasicMaterial({
        map: coneTexWarm,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.85, 1.6, 16, 1, true), coneMat);
      cone.position.set(armShift, 0.81, armZ);
      pole.add(cone);

      const poolMat = new THREE.MeshBasicMaterial({
        map: poolTexWarm,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(armShift, 0.015, armZ);
      pole.add(pool);

      diorama.add(pole);
      lampNodes.push({ tier: lp.tier, bulbMat, coneMat, poolMat });
    }

    // Traffic signal at main intersection
    const tlGroup = new THREE.Group();
    tlGroup.position.set(1.08, 0.02, -1.36);
    const tlPost = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.4, 8), sharedMats.rooftopMetal);
    tlPost.position.y = 0.7;
    tlGroup.add(tlPost);
    const tlHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.14), sharedMats.darkConcrete);
    tlHead.position.y = 1.42;
    tlGroup.add(tlHead);
    const tlGlowMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const tlBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), tlGlowMat);
    tlBulb.position.set(-0.06, 1.42, 0.06);
    tlGroup.add(tlBulb);
    diorama.add(tlGroup);

    // 8. Model 3 Layer: Overhead Catenary Festoon String Lights, Striped Market Awning, Food Truck & Thermal Heatmap
    const crowdLayer = new THREE.Group();
    diorama.add(crowdLayer);

    // Thermal Crowd-Pulse Ground Heatmap Overlay
    const heatmapMat = new THREE.MeshBasicMaterial({
      map: heatmapTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const heatmapPlane = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 10.0), heatmapMat);
    heatmapPlane.rotation.x = -Math.PI / 2;
    heatmapPlane.position.y = 0.036;
    crowdLayer.add(heatmapPlane);

    // Striped Festive Market Stalls on +X sidewalk opposite Active Cafe
    const marketTentGroup = new THREE.Group();
    for (let m = 0; m < 2; m++) {
      const mz = 1.65 + m * 1.35;
      const stallBase = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.36, 0.95), sharedMats.terracotta);
      stallBase.position.set(1.25, 0.2, mz);
      marketTentGroup.add(stallBase);
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.06, 1.05),
        new THREE.MeshStandardMaterial({ map: awningMarketTex, roughness: 0.7 }),
      );
      canopy.position.set(1.22, 0.96, mz);
      canopy.rotation.z = 0.22;
      marketTentGroup.add(canopy);
    }
    const foodTruck = buildFoodTruck(sharedMats, awningMarketTex);
    foodTruck.position.set(0.56, 0.02, 2.25);
    marketTentGroup.add(foodTruck);
    crowdLayer.add(marketTentGroup);

    // Catenary overhead string-light strands criss-crossing the evening corridor
    const festoonGroup = new THREE.Group();
    const stringBulbMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0 });
    const stringCordMat = new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0 });
    const spanEndpoints = [
      [new THREE.Vector3(-1.7, 1.95, 2.1), new THREE.Vector3(1.2, 1.85, 2.5)],
      [new THREE.Vector3(-1.7, 1.95, 0.7), new THREE.Vector3(1.2, 1.85, 1.15)],
      [new THREE.Vector3(-1.7, 2.0, -0.5), new THREE.Vector3(1.2, 1.88, 0.7)],
    ];
    for (const [pA, pB] of spanEndpoints) {
      const mid = _v1.addVectors(pA, pB).multiplyScalar(0.5);
      mid.y -= 0.32;
      const curve = new THREE.QuadraticBezierCurve3(pA.clone(), mid.clone(), pB.clone());
      const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.014, 6, false), stringCordMat);
      festoonGroup.add(cord);
      for (let b = 1; b <= 6; b++) {
        const pt = curve.getPoint(b / 7);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), stringBulbMat);
        bulb.position.copy(pt);
        bulb.position.y -= 0.04;
        festoonGroup.add(bulb);
      }
    }
    crowdLayer.add(festoonGroup);

    // 9. Model 4 Layer: Safe Haven Network — 24/7 Police/Guardian Booth, Ground Sonar Ripples & Floating Badges
    const havenLayer = new THREE.Group();
    diorama.add(havenLayer);

    // Corner Police & Citizen Aid Kiosk (matching Concept 4's blue/white kiosk on foreground plaza)
    const kiosk = new THREE.Group();
    kiosk.position.set(1.36, 0.02, 1.08);
    const kioskBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.56, 0.52),
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.38, metalness: 0.45 }),
    );
    kioskBase.position.y = 0.28;
    kiosk.add(kioskBase);
    const kioskRoof = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.09, 0.62),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.9 }),
    );
    kioskRoof.position.y = 0.6;
    kiosk.add(kioskRoof);
    havenLayer.add(kiosk);

    // Expanding concentric emerald sonar rings at 4 verified haven locations
    const havenNodes = [
      { x: -1.45, z: -3.55, tex: badgeShieldTex, badgeY: 2.35 }, // Metro Gate 2
      { x: -1.55, z: 2.85, tex: badgeCrossTex, badgeY: 2.1 },   // 24h Pharmacy Hub
      { x: 1.36, z: 1.08, tex: badgeBellTex, badgeY: 1.55 },    // Police Aid Post
      { x: 2.45, z: -1.65, tex: badgeShieldTex, badgeY: 2.45 }, // Community Guardian Hub
    ];
    const sonarRings = [];
    const havenSprites = [];
    for (let i = 0; i < havenNodes.length; i++) {
      const hn = havenNodes[i];
      for (let wave = 0; wave < 2; wave++) {
        const sMat = new THREE.MeshBasicMaterial({
          map: sonarEmeraldTex,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const sRing = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sMat);
        sRing.rotation.x = -Math.PI / 2;
        sRing.position.set(hn.x, 0.048, hn.z);
        havenLayer.add(sRing);
        sonarRings.push({ mesh: sRing, mat: sMat, phase: (i * 0.25 + wave * 0.5) % 1 });
      }

      const spMat = new THREE.SpriteMaterial({
        map: hn.tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spMat);
      sprite.position.set(hn.x, hn.badgeY, hn.z);
      sprite.scale.set(0.86, 0.86, 0.86);
      havenLayer.add(sprite);
      havenSprites.push({ sprite, mat: spMat, baseY: hn.badgeY, phase: i * 1.4 });
    }

    // 10. Living Moving Traffic (Auto-Rickshaws + Sedans) & Multi-Walker Pedestrian Swarm
    const auto1 = buildAutoRickshaw(sharedMats);
    const auto2 = buildAutoRickshaw(sharedMats);
    const auto3 = buildAutoRickshaw(sharedMats);
    const sedan1 = buildSedan(sharedMats);
    const sedan2 = buildSedan(sharedMats);
    diorama.add(auto1, auto2, auto3, sedan1, sedan2);

    const walkerPalette = [0xe2e8f0, 0x38bdf8, 0xfbbf24, 0x4ade80, 0xf87171, 0xc084fc, 0xfb923c, 0xa7f3d0];
    const walkerActors = [];
    const totalWalkers = 52;
    for (let i = 0; i < totalWalkers; i++) {
      const ped = buildPedestrian(walkerPalette[i % walkerPalette.length], sharedMats);
      const isCore = i < 12;
      // 0: West main boulevard sidewalk, 1: East market sidewalk, 2: Crosswalks, 3: East cross-street sidewalk, 4: Mingling patrons
      const zone = i % 5;
      let baseX = -1.42;
      let baseZ = 0;
      if (zone === 0) {
        baseX = -1.48 + (i % 3) * 0.11;
        baseZ = -3.8 + (i / totalWalkers) * 7.6;
      } else if (zone === 1) {
        baseX = 1.14 + (i % 3) * 0.11;
        baseZ = -3.6 + (i / totalWalkers) * 7.4;
      } else if (zone === 2) {
        baseX = -0.9 + (i % 4) * 0.3;
        baseZ = i % 2 === 0 ? -1.45 + ((i % 3) - 1) * 0.12 : 1.05 + ((i % 3) - 1) * 0.12;
      } else if (zone === 3) {
        baseX = 1.2 + (i % 5) * 0.65;
        baseZ = i % 2 === 0 ? -1.36 : 0.78;
      } else {
        // Stationary / gently mingling crowd near Active Cafe, Food Truck & Metro Gate
        const cluster = i % 3;
        if (cluster === 0) {
          baseX = -1.52 + ((i * 7) % 3) * 0.14;
          baseZ = 0.05 + ((i * 3) % 5) * 0.22;
        } else if (cluster === 1) {
          baseX = 1.06 + ((i * 5) % 3) * 0.13;
          baseZ = 1.7 + ((i * 3) % 6) * 0.26;
        } else {
          baseX = -1.46 + ((i * 3) % 2) * 0.16;
          baseZ = -3.85 + ((i * 7) % 4) * 0.24;
        }
      }
      ped.position.set(baseX, 0.02, baseZ);
      diorama.add(ped);
      walkerActors.push({
        mesh: ped,
        isCore,
        zone,
        baseX,
        baseZ,
        // Gentle evening walking pace (~0.24–0.48 units/sec across 7.4-unit sidewalk)
        cycleRate: 0.032 + (i % 7) * 0.0055,
        crossFreq: 0.22 + (i % 4) * 0.04,
        dir: i % 2 === 0 ? 1 : -1,
        phase: (i * 0.37) % (Math.PI * 2),
        normPhase: (i * 0.193) % 1,
      });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 11. Continuous Damped State Targets & Camera Presets per Model
    const cameraPresets = [
      { yaw: 0.72, pitch: 0.58, dist: 21.8, tx: -0.1, ty: 0.9, tz: 0.1 },   // 01 Time-Shift
      { yaw: 0.94, pitch: 0.54, dist: 21.2, tx: 0.1, ty: 0.85, tz: -0.15 }, // 02 Illumination
      { yaw: 0.56, pitch: 0.52, dist: 19.8, tx: -0.2, ty: 0.82, tz: 0.55 }, // 03 Crowd-Pulse
      { yaw: 0.82, pitch: 0.62, dist: 22.0, tx: 0.0, ty: 0.9, tz: -0.2 },   // 04 Safe Havens
    ];

    const animState = {
      yaw: cameraPresets[0].yaw,
      pitch: cameraPresets[0].pitch,
      dist: cameraPresets[0].dist,
      tx: cameraPresets[0].tx,
      ty: cameraPresets[0].ty,
      tz: cameraPresets[0].tz,
      w0: 1,
      w1: 0,
      w2: 0,
      w3: 0,
      sub: stateRef.current.subStep,
      tiltX: 0,
      tiltY: 0,
    };

    let lastDragX = 0;
    let lastDragY = 0;
    let activePointerId = null;

    const handlePointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      stateRef.current.isDragging = true;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      activePointerId = e.pointerId;
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
    };

    const handlePointerMove = (e) => {
      if (stateRef.current.isDragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        stateRef.current.dragYaw -= dx * 0.0095;
        const curPreset = cameraPresets[Math.max(0, Math.min(3, stateRef.current.modelIndex))];
        const minPitchDelta = 0.16 - curPreset.pitch;
        const maxPitchDelta = 1.18 - curPreset.pitch;
        stateRef.current.dragPitch = Math.max(
          minPitchDelta,
          Math.min(maxPitchDelta, stateRef.current.dragPitch + dy * 0.0065),
        );
        if (!stateRef.current.hasOrbited && (Math.abs(stateRef.current.dragYaw) > 0.04 || Math.abs(stateRef.current.dragPitch) > 0.04)) {
          stateRef.current.hasOrbited = true;
          onOrbitChange?.(true);
        }
        return;
      }
      if (reducedMotion || stateRef.current.hasOrbited) return;
      const box = container.getBoundingClientRect();
      if (!box.width || !box.height) return;
      stateRef.current.pointerX = ((e.clientX - box.left) / box.width - 0.5) * 2;
      stateRef.current.pointerY = ((e.clientY - box.top) / box.height - 0.5) * 2;
    };

    const endDrag = (e) => {
      if (stateRef.current.isDragging) {
        stateRef.current.isDragging = false;
        if (activePointerId !== null) {
          try {
            if (container.hasPointerCapture?.(activePointerId)) {
              container.releasePointerCapture(activePointerId);
            }
          } catch {
            // Ignore release errors
          }
          activePointerId = null;
        }
      }
    };

    const handlePointerLeave = () => {
      stateRef.current.pointerX = 0;
      stateRef.current.pointerY = 0;
    };

    const handleDoubleClick = () => {
      stateRef.current.dragYaw = 0;
      stateRef.current.dragPitch = 0;
      stateRef.current.hasOrbited = false;
      onOrbitChange?.(false);
    };

    container.addEventListener("pointerdown", handlePointerDown);
    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerup", endDrag);
    container.addEventListener("pointercancel", endDrag);
    container.addEventListener("pointerleave", handlePointerLeave);
    container.addEventListener("dblclick", handleDoubleClick);

    const resizeObserver = new ResizeObserver(() => {
      width = Math.max(300, container.clientWidth || 720);
      height = Math.max(280, container.clientHeight || 520);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(container);

    // 12. Paced Animation Loop (60fps GPU / afterDraw Software-WebGL)
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    const startTime = lastTime;

    function afterDraw(cb) {
      const gl = renderer.getContext();
      if (!gl || typeof gl.fenceSync !== "function") {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepAndRender(now) {
      if (disposed) return;
      const dt = Math.min(0.06, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      const curIdx = Math.max(0, Math.min(3, stateRef.current.modelIndex));
      const preset = cameraPresets[curIdx];
      const dampK = reducedMotion ? 20 : 4.2;

      const hoverK = stateRef.current.hasOrbited || stateRef.current.isDragging ? 0 : 1;
      animState.tiltX = THREE.MathUtils.damp(animState.tiltX, stateRef.current.pointerX * 0.06 * hoverK, 5.5, dt);
      animState.tiltY = THREE.MathUtils.damp(animState.tiltY, stateRef.current.pointerY * 0.04 * hoverK, 5.5, dt);

      const targetYaw = preset.yaw + stateRef.current.dragYaw + animState.tiltX;
      const targetPitch = Math.max(0.16, Math.min(1.18, preset.pitch + stateRef.current.dragPitch + animState.tiltY));
      const orbitK = stateRef.current.isDragging ? 14 : dampK;

      animState.yaw = THREE.MathUtils.damp(animState.yaw, targetYaw, orbitK, dt);
      animState.pitch = THREE.MathUtils.damp(animState.pitch, targetPitch, orbitK, dt);
      animState.dist = THREE.MathUtils.damp(animState.dist, preset.dist, dampK, dt);
      animState.tx = THREE.MathUtils.damp(animState.tx, preset.tx, dampK, dt);
      animState.ty = THREE.MathUtils.damp(animState.ty, preset.ty, dampK, dt);
      animState.tz = THREE.MathUtils.damp(animState.tz, preset.tz, dampK, dt);

      animState.w0 = THREE.MathUtils.damp(animState.w0, curIdx === 0 ? 1 : 0, dampK, dt);
      animState.w1 = THREE.MathUtils.damp(animState.w1, curIdx === 1 ? 1 : 0, dampK, dt);
      animState.w2 = THREE.MathUtils.damp(animState.w2, curIdx === 2 ? 1 : 0, dampK, dt);
      animState.w3 = THREE.MathUtils.damp(animState.w3, curIdx === 3 ? 1 : 0, dampK, dt);
      animState.sub = THREE.MathUtils.damp(animState.sub, stateRef.current.subStep, 5.2, dt);

      // Gentle camera hover breathing + spherical position
      const floatOff = reducedMotion || stateRef.current.isDragging ? 0 : Math.sin(elapsed * 0.9) * 0.06;
      const horzR = animState.dist * Math.cos(animState.pitch);
      camera.position.set(
        animState.tx + horzR * Math.sin(animState.yaw),
        animState.ty + animState.dist * Math.sin(animState.pitch) + floatOff,
        animState.tz + horzR * Math.cos(animState.yaw),
      );
      camera.lookAt(animState.tx, animState.ty, animState.tz);

      // Atmospheric lighting color shifts across the 4 models
      // Model 1: warm evening, Model 2: cool lux sapphire, Model 3: golden market, Model 4: emerald safety
      _c1.setHex(0x88b4d8);
      if (animState.w2 > 0.2) _c1.lerp(_c2.setHex(0xfbbf24), animState.w2 * 0.35);
      if (animState.w3 > 0.2) _c1.lerp(_c2.setHex(0x34d399), animState.w3 * 0.45);
      hemiLight.color.copy(_c1);

      const luxFactor = animState.w1 > 0.35 ? 0.32 + Math.min(1, animState.sub / 2) * 0.82 : 0.72;
      const crowdFactor = 0.28 + Math.min(1, animState.sub / 2) * 0.72;

      // Pedestal edge glow hue
      _c1.setHex(0xc5f36a);
      if (animState.w1 > 0.2) _c1.lerp(_c2.setHex(0x86efac), animState.w1);
      if (animState.w2 > 0.2) _c1.lerp(_c2.setHex(0xfacc15), animState.w2 * 0.65);
      if (animState.w3 > 0.2) _c1.lerp(_c2.setHex(0x10b981), animState.w3);
      glowEdgeMat.color.copy(_c1);
      offBeamMat.color.copy(_c1);

      // Rolling Shutter animation in Model 1 (6:00 PM open -> 10:15/11:45 PM shut)
      const timeRatio = Math.max(0, Math.min(1, animState.sub / 3));
      const shutterDrop = curIdx === 0 ? Math.max(0.08, Math.min(1, (animState.sub - 0.9) * 0.95)) : 0.65;
      shutterGroup.scale.y = shutterDrop;
      retailInteriorMat.emissiveIntensity = Math.max(0.15, (1 - shutterDrop) * 1.45);
      b5WinMat.emissiveIntensity = 0.7 - animState.w0 * timeRatio * 0.42;

      // Active corridor vs Shortcut emphasis
      const isShortcut = stateRef.current.focusCorridor === "shortcut";
      activeRouteMat.emissiveIntensity = isShortcut ? 0.45 : 1.55 + Math.sin(elapsed * 2.5) * 0.25;
      shortcutMat.color.setHex(isShortcut ? 0xf59e0b : 0x64748b);
      shortcutMat.emissive.setHex(isShortcut ? 0xd97706 : 0x334155);
      shortcutMat.emissiveIntensity = isShortcut ? 1.15 : 0.35;

      // Lamp volumetric cones (dramatic surge during Model 2 Illumination!)
      for (let i = 0; i < lampNodes.length; i++) {
        const ln = lampNodes[i];
        const isLit = ln.tier === "main" ? luxFactor : luxFactor * (animState.w1 > 0.4 ? (animState.sub >= 1.5 ? 1 : 0.25) : 0.7);
        const boost = 1 + animState.w1 * 0.95;
        ln.bulbMat.emissiveIntensity = 1.6 * isLit * boost;
        ln.coneMat.opacity = (0.14 + animState.w1 * 0.36) * isLit;
        ln.poolMat.opacity = (0.28 + animState.w1 * 0.44) * isLit;
      }

      // Crowd-Pulse Layer (Overhead string lights + Food truck + Market Stalls + Heatmap)
      const wCrowd = animState.w2;
      crowdLayer.visible = wCrowd > 0.015;
      if (crowdLayer.visible) {
        marketTentGroup.position.y = (1 - wCrowd) * -0.95;
        marketTentGroup.scale.setScalar(0.35 + wCrowd * 0.65);
        heatmapMat.opacity = wCrowd * crowdFactor * 0.94;
        stringBulbMat.opacity = wCrowd * crowdFactor;
        stringCordMat.opacity = wCrowd * 0.75;
      }

      // Safe Haven Layer (Corner Kiosk + Ground Sonar Rings + Floating Verified Badges)
      const wHaven = animState.w3;
      havenLayer.visible = wHaven > 0.015;
      if (havenLayer.visible) {
        kiosk.position.y = 0.02 - (1 - wHaven) * 0.7;
        kiosk.scale.setScalar(0.35 + wHaven * 0.65);
        for (const sr of sonarRings) {
          const p = ((elapsed * 0.42 + sr.phase) % 1);
          const sc = 0.6 + p * 3.1;
          sr.mesh.scale.set(sc, sc, 1);
          sr.mat.opacity = wHaven * (1 - p) * 0.82;
        }
        for (const sp of havenSprites) {
          sp.mat.opacity = wHaven * 0.96;
          sp.sprite.position.y = sp.baseY + (1 - wHaven) * -0.5 + Math.sin(elapsed * 2.1 + sp.phase) * 0.09;
        }
      }

      // Traffic Signal Toggle
      tlGlowMat.color.setHex(Math.sin(elapsed * 1.1) > 0 ? 0x4ade80 : 0xef4444);

      // Animated Vehicles gliding smoothly along corridors
      const flow = reducedMotion ? 0.35 : elapsed * 0.085;
      const tA1 = (flow % 1);
      auto1.position.set(-0.55, 0.02, 4.3 - tA1 * 8.6);
      auto1.rotation.y = Math.PI;

      const tA2 = ((flow + 0.42) % 1);
      auto2.position.set(0.35, 0.02, -4.3 + tA2 * 8.6);
      auto2.rotation.y = 0;

      const tA3 = ((flow + 0.18) % 1);
      auto3.position.set(0.35 + tA3 * 4.2, 0.02, -0.68);
      auto3.rotation.y = Math.PI / 2;

      const tS1 = ((flow + 0.65) % 1);
      sedan1.position.set(0.35, 0.02, -4.2 + tS1 * 8.4);
      sedan1.rotation.y = 0;
      sedan1.visible = animState.w1 > 0.15 || animState.w0 > 0.25 || animState.w3 > 0.25;

      const tS2 = ((flow + 0.78) % 1);
      sedan2.position.set(4.5 - tS2 * 4.2, 0.02, 0.15);
      sedan2.rotation.y = -Math.PI / 2;
      sedan2.visible = animState.w1 > 0.15 || animState.w3 > 0.25;

      // Pedestrians strolling at a calm evening pace (intense density during Crowd-Pulse)
      const visibleRatio = wCrowd > 0.08 ? 0.32 + wCrowd * crowdFactor * 0.68 : 0.28;
      const maxVisible = Math.max(12, Math.round(walkerActors.length * visibleRatio));
      for (let i = 0; i < walkerActors.length; i++) {
        const wa = walkerActors[i];
        const show = wa.isCore || i < maxVisible;
        wa.mesh.visible = show;
        if (!show) continue;
        if (!reducedMotion) {
          if (wa.zone === 2) {
            // Gentle crosswalk crossing
            const crossAngle = elapsed * wa.crossFreq + wa.phase;
            wa.mesh.position.x = -0.95 + (Math.sin(crossAngle) * 0.5 + 0.5) * 1.9;
            wa.mesh.rotation.y = Math.cos(crossAngle) >= 0 ? Math.PI / 2 : -Math.PI / 2;
            const stride = Math.sin(elapsed * 3.4 + wa.phase) * 0.28;
            wa.mesh.userData.legL.rotation.x = stride;
            wa.mesh.userData.legR.rotation.x = -stride;
          } else if (wa.zone === 3) {
            // East cross-street sidewalk stroll
            const xSpan = 3.15;
            const prog = (elapsed * wa.cycleRate + wa.normPhase) % 1;
            wa.mesh.position.x = wa.dir > 0 ? 1.2 + prog * xSpan : 4.35 - prog * xSpan;
            wa.mesh.rotation.y = wa.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
            const stride = Math.sin(elapsed * 3.4 + wa.phase) * 0.28;
            wa.mesh.userData.legL.rotation.x = stride;
            wa.mesh.userData.legR.rotation.x = -stride;
          } else if (wa.zone === 4) {
            // Calm mingling/queued diners & commuters near cafe, food truck & metro gate
            wa.mesh.position.x = wa.baseX + Math.sin(elapsed * 0.35 + wa.phase) * 0.08;
            wa.mesh.position.z = wa.baseZ + Math.cos(elapsed * 0.3 + wa.phase) * 0.1;
            wa.mesh.rotation.y = Math.sin(elapsed * 0.4 + wa.phase) * 0.65;
            const gentleStep = Math.sin(elapsed * 1.8 + wa.phase) * 0.08;
            wa.mesh.userData.legL.rotation.x = gentleStep;
            wa.mesh.userData.legR.rotation.x = -gentleStep;
          } else {
            // North-South main sidewalks at realistic unhurried evening stroll
            const zSpan = 7.4;
            const prog = (elapsed * wa.cycleRate + wa.normPhase) % 1;
            wa.mesh.position.z = wa.dir > 0 ? -3.7 + prog * zSpan : 3.7 - prog * zSpan;
            wa.mesh.rotation.y = wa.dir > 0 ? 0 : Math.PI;
            const stride = Math.sin(elapsed * 3.4 + wa.phase) * 0.28;
            wa.mesh.userData.legL.rotation.x = stride;
            wa.mesh.userData.legR.rotation.x = -stride;
          }
        }
      }

      renderer.render(scene, camera);

      if (!reducedMotion) {
        if (isSoftwareGl) afterDraw(() => stepAndRender(performance.now()));
        else frameId = requestAnimationFrame(stepAndRender);
      }
    }

    if (reducedMotion) {
      stepAndRender(performance.now());
    } else {
      frameId = requestAnimationFrame(stepAndRender);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      container.removeEventListener("pointerdown", handlePointerDown);
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerup", endDrag);
      container.removeEventListener("pointercancel", endDrag);
      container.removeEventListener("pointerleave", handlePointerLeave);
      container.removeEventListener("dblclick", handleDoubleClick);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);

      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      for (const t of disposables) t.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglUnsupported) {
    return (
      <div className="hh-webgl-fallback" aria-hidden="true">
        <div className="hh-fallback-grid" />
      </div>
    );
  }

  return <div ref={mountRef} className="hh-webgl-mount" aria-hidden="true" />;
}
