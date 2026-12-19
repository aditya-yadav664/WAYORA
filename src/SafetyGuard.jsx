import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import { mapStyle } from "./explore/style";
import { loadThemePreference, THEME_CHANGE_EVENT, useWayoraTheme } from "./theme";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  LocateFixed,
  Lock,
  Mail,
  Radio,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Users,
} from "lucide-react";
import { DateTime } from "luxon";
import { CoRideModal } from "./explore/CoRideModal";
import {
  buildLiveTrackUrl,
  getOrCreateSafetySessionId,
  subscribeLiveTrack,
} from "./explore/liveTracking";
import {
  loadAlertLogs,
  loadSafetyConfig,
  saveSafetyConfig,
  sendBrevoDeviationAlert,
} from "./explore/safetyAlerts";
import {
  EVENT_TYPE_LABELS,
  clearLocalVaultEntries,
  exportVaultEvidenceBundle,
  flushOfflineSafeTrackQueue,
  getOfflineQueueCount,
  isNativeOnline,
  listVaultTimelineEntries,
  loadVaultRetentionDays,
  recordIncidentEvent,
  saveVaultRetentionDays,
} from "./explore/incidentVault";
import "./safety-guard.css";

const PRESET_METERS = [200, 350, 500, 750, 1000, 1500];
const DEFAULT_CENTER = [77.6408, 12.9716];

const PREVIEW_BUFFER_METERS = 500;
const LOOP_DURATION_SEC = 8.4;

const SIM_STAGE_META = {
  "on-route": {
    status: "On Route",
    pillText: "Planned Corridor · ±500 m",
    stripTitle: "SafeTrack Active · Inside Corridor",
    stripOffset: "+38 m",
    modeLabel: "PLANNED CORRIDOR",
    headline: "Moving inside safe ±500 m corridor",
    note: "Traveler follows the lit route while SafeTrack verifies every GPS tick.",
    breach: false,
    bars: 2,
  },
  "wrong-turn": {
    status: "Off Corridor",
    pillText: "Wrong Turn · Crossing Buffer",
    stripTitle: "Deviation Detected · Boundary Crossed",
    stripOffset: "+540 m",
    modeLabel: "CORRIDOR BREACH",
    headline: "Wrong turn exited ±500 m limit",
    note: "Movement crossed the planned route boundary onto an unlit side road.",
    breach: true,
    bars: 3,
  },
  "alert-sent": {
    status: "Alert Sent",
    pillText: "Wrong Turn · Guardian Alerted",
    stripTitle: "Guardian Email & /track Link Sent",
    stripOffset: "+640 m",
    modeLabel: "2-TICK BREACH CONFIRMED",
    headline: "Breach turned red · Guardian notified",
    note: "Confirmed off-route drift triggers an instant Brevo email with live /track coordinates.",
    breach: true,
    bars: 3,
  },
};

function buildCircleRing(center, radiusMeters, steps = 56) {
  const [lng, lat] = center;
  const earthR = 6371000;
  const latRad = (lat * Math.PI) / 180;
  const coords = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const dLat = ((radiusMeters * Math.sin(angle)) / earthR) * (180 / Math.PI);
    const dLng =
      ((radiusMeters * Math.cos(angle)) / (earthR * Math.cos(latRad))) * (180 / Math.PI);
    coords.push([lng + dLng, lat + dLat]);
  }
  return coords;
}

function offsetCoord(center, dxMeters, dyMeters) {
  const [lng, lat] = center;
  const earthR = 6371000;
  const latRad = (lat * Math.PI) / 180;
  const dLat = (dyMeters / earthR) * (180 / Math.PI);
  const dLng = (dxMeters / (earthR * Math.cos(latRad))) * (180 / Math.PI);
  return [lng + dLng, lat + dLat];
}

function zoomForMeters(meters) {
  if (meters <= 300) return 14.9;
  if (meters <= 550) return 14.1;
  if (meters <= 900) return 13.4;
  if (meters <= 1500) return 12.7;
  return 12.1;
}

function drawCorridorMapPill(ctx, text, x, y, isAlert = false, isLight = false) {
  ctx.save();
  ctx.font = "600 8.5px system-ui, -apple-system, sans-serif";
  const w = ctx.measureText(text).width + 13;
  const h = 17;
  if (isLight) {
    ctx.fillStyle = isAlert ? "rgba(255, 241, 242, 0.96)" : "rgba(255, 255, 255, 0.95)";
  } else {
    ctx.fillStyle = isAlert ? "rgba(42, 12, 19, 0.9)" : "rgba(10, 18, 22, 0.88)";
  }
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 8.5);
  ctx.fill();
  if (isLight) {
    ctx.strokeStyle = isAlert ? "rgba(225, 29, 72, 0.45)" : "rgba(15, 29, 22, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = isAlert ? "#be123c" : "#1e293b";
  } else {
    ctx.strokeStyle = isAlert ? "rgba(251, 113, 133, 0.5)" : "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = isAlert ? "#fecdd3" : "#dce6e1";
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function SafeTrackCorridorCanvas({ onPhaseChange }) {
  const canvasRef = useRef(null);
  const phaseChangeRef = useRef(onPhaseChange);
  phaseChangeRef.current = onPhaseChange;
  const themeRef = useRef(loadThemePreference());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 360;
    let height = 220;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let lastStage = "";
    themeRef.current = loadThemePreference();

    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      width = Math.max(260, Math.round(rect?.width || 360));
      height = Math.max(180, Math.round(rect?.height || 220));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };
    resize();

    const bufferHalfSpan = 0.24;
    const step = 0.28;
    const holdScroll = 0.5;
    const totalScroll = step * 3;
    const puckWy = 0.34;
    const easeInOut = (x) =>
      x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

    const renderFrame = (timeSec) => {
      const cycleT = timeSec % LOOP_DURATION_SEC;

      // Continuous street scroll that lands a right-hand intersection at wy = 0.34 at t = 2.7s
      let streetScroll = holdScroll;
      if (cycleT < 2.7) {
        const u = cycleT / 2.7;
        streetScroll = holdScroll * (2 * u - u * u);
      } else if (cycleT >= 7.1) {
        const u = (cycleT - 7.1) / (LOOP_DURATION_SEC - 7.1);
        streetScroll = holdScroll + (totalScroll - holdScroll) * easeInOut(u);
      }
      const flow = streetScroll % step;

      // Puck steers right onto the side lane between 2.7s and 5.0s, crossing the buffer rail (~3.75s)
      let puckOffsetWx = 0;
      let turnSteer = 0;
      if (cycleT >= 2.7 && cycleT < 5.0) {
        const u = (cycleT - 2.7) / 2.3;
        const eased = easeInOut(u);
        puckOffsetWx = eased * (bufferHalfSpan + 0.24);
        turnSteer = Math.min(1, u * 2.2);
      } else if (cycleT >= 5.0 && cycleT < 7.1) {
        puckOffsetWx = bufferHalfSpan + 0.24;
        turnSteer = 1;
      } else if (cycleT >= 7.1) {
        const u = (cycleT - 7.1) / (LOOP_DURATION_SEC - 7.1);
        const back = 1 - easeInOut(u);
        puckOffsetWx = back * (bufferHalfSpan + 0.24);
        turnSteer = back;
      }

      const crossedBuffer = puckOffsetWx > bufferHalfSpan;
      const alertT =
        cycleT >= 3.7 && cycleT < 7.4
          ? cycleT < 4.05
            ? (cycleT - 3.7) / 0.35
            : cycleT > 7.1
              ? Math.max(0, 1 - (cycleT - 7.1) / 0.3)
              : 1
          : 0;
      const isRed = crossedBuffer || alertT > 0.35;

      const stage =
        cycleT >= 5.0 && cycleT < 7.3
          ? "alert-sent"
          : crossedBuffer
            ? "wrong-turn"
            : "on-route";
      if (stage !== lastStage) {
        lastStage = stage;
        phaseChangeRef.current?.(stage);
      }

      const isLight = themeRef.current === "light";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = isLight ? (isRed ? "#fdf2f4" : "#eef3f0") : "#0b1116";
      ctx.fillRect(0, 0, width, height);

      const vpX = width * 0.5;
      const vpY = height * -0.14;
      const bottomY = height * 1.05;
      const spineX = (wy) => 0.045 * Math.sin(wy * 3.0 - 0.5) + (wy - 0.2) * 0.035;

      const project = (wx, wy) => {
        const persp = 0.24 + 0.76 * (1 - wy * 0.78);
        return {
          x: vpX + wx * (width * 0.44) * persp,
          y: bottomY - wy * (bottomY - vpY) * 0.88,
          scale: persp,
        };
      };

      const drawQuad = (wx1, wy1, wx2, wy2, wx3, wy3, wx4, wy4, fill) => {
        const p1 = project(wx1, wy1);
        const p2 = project(wx2, wy2);
        const p3 = project(wx3, wy3);
        const p4 = project(wx4, wy4);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };

      const drawBuilding = (wx, wy, wW, wD, roofH, lit) => {
        const fl = project(wx, wy);
        const fr = project(wx + wW, wy);
        const br = project(wx + wW, wy + wD);
        const bl = project(wx, wy + wD);
        const rise = roofH * fl.scale;
        const rfl = { x: fl.x, y: fl.y - rise };
        const rfr = { x: fr.x, y: fr.y - rise };
        const rbr = { x: br.x, y: br.y - rise * 0.92 };
        const rbl = { x: bl.x, y: bl.y - rise * 0.92 };

        ctx.beginPath();
        ctx.moveTo(fl.x, fl.y);
        ctx.lineTo(fr.x, fr.y);
        ctx.lineTo(rfr.x, rfr.y);
        ctx.lineTo(rfl.x, rfl.y);
        ctx.closePath();
        ctx.fillStyle = isLight ? (isRed ? "#e2ced2" : "#cad6d0") : "#121c25";
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(rfl.x, rfl.y);
        ctx.lineTo(rfr.x, rfr.y);
        ctx.lineTo(rbr.x, rbr.y);
        ctx.lineTo(rbl.x, rbl.y);
        ctx.closePath();
        ctx.fillStyle = isLight
          ? isRed
            ? "#f8e9ec"
            : lit
              ? "#eef7f1"
              : "#e3ebe7"
          : lit
            ? "#1e2e36"
            : "#15212b";
        ctx.fill();
        ctx.strokeStyle = isLight
          ? isRed
            ? "rgba(225, 29, 72, 0.28)"
            : lit
              ? "rgba(22, 163, 74, 0.24)"
              : "rgba(100, 116, 139, 0.14)"
          : isRed
            ? "rgba(251, 113, 133, 0.22)"
            : lit
              ? "rgba(197, 243, 106, 0.2)"
              : "rgba(148, 163, 184, 0.08)";
        ctx.lineWidth = 0.85;
        ctx.stroke();
      };

      // Side-turn street position (specifically the cross street that reaches wy = 0.34 during turn)
      const turnJunctionWy = 3 * step - streetScroll;

      // Cross streets & city blocks
      for (let i = -1; i <= 5; i++) {
        const wy = i * step - flow;
        const cx = spineX(Math.max(0, wy));
        const quadColor = isLight ? (isRed ? "#f5e3e7" : "#e1eae5") : "#0f1821";
        if (wy > -0.15 && wy < 1.05) {
          drawQuad(
            cx - 0.88,
            wy + 0.03,
            cx - 0.14,
            wy + 0.03,
            cx - 0.14,
            wy + 0.24,
            cx - 0.88,
            wy + 0.24,
            quadColor,
          );
          drawQuad(
            cx + 0.14,
            wy + 0.03,
            cx + 0.88,
            wy + 0.03,
            cx + 0.88,
            wy + 0.24,
            cx + 0.14,
            wy + 0.24,
            quadColor,
          );
        }
        const isTurnRoad = Math.abs(wy - (turnJunctionWy % step === wy % step ? turnJunctionWy : -9)) < 0.04;
        const lOut = project(cx - 1.15, wy);
        const rOut = project(cx + 1.15, wy + 0.015);
        ctx.beginPath();
        ctx.moveTo(lOut.x, lOut.y);
        ctx.lineTo(rOut.x, rOut.y);
        ctx.strokeStyle = isTurnRoad && isRed
          ? isLight
            ? "rgba(225, 29, 72, 0.26)"
            : "rgba(251, 113, 133, 0.34)"
          : isLight
            ? "#ffffff"
            : "#192430";
        ctx.lineWidth = Math.max(2.5, (isTurnRoad ? 14 : 8.5) * lOut.scale);
        ctx.stroke();
      }

      // Parallel side street
      for (const offset of [-0.48, 0.54]) {
        ctx.beginPath();
        for (let s = 0; s <= 20; s++) {
          const wy = (s / 20) * 1.14;
          const p = project(spineX(wy) + offset, wy);
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle =
          isRed && offset > 0
            ? isLight
              ? "rgba(225, 29, 72, 0.25)"
              : "rgba(251, 113, 133, 0.24)"
            : isLight
              ? "#ffffff"
              : "#17222d";
        ctx.lineWidth = 4.5;
        ctx.stroke();
      }

      // Explicit wider right-turn side road at turnJunctionWy when visible
      if (turnJunctionWy > -0.05 && turnJunctionWy < 1.02) {
        const jStart = project(spineX(turnJunctionWy), turnJunctionWy);
        const jEnd = project(spineX(turnJunctionWy) + 0.92, turnJunctionWy + 0.01);
        ctx.beginPath();
        ctx.moveTo(jStart.x, jStart.y);
        ctx.lineTo(jEnd.x, jEnd.y);
        ctx.strokeStyle = isRed
          ? isLight
            ? "#ffe4e6"
            : "#34141d"
          : isLight
            ? "#ffffff"
            : "#22303e";
        ctx.lineWidth = Math.max(8, 22 * jStart.scale);
        ctx.lineCap = "round";
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(jStart.x, jStart.y);
        ctx.lineTo(jEnd.x, jEnd.y);
        ctx.strokeStyle = isRed
          ? isLight
            ? "rgba(225, 29, 72, 0.72)"
            : "rgba(251, 113, 133, 0.65)"
          : isLight
            ? "rgba(100, 116, 139, 0.28)"
            : "rgba(148, 163, 184, 0.22)";
        ctx.setLineDash([5, 6]);
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 2.5D Buildings
      for (let i = 4; i >= 0; i--) {
        const wy = i * step - flow;
        if (wy < -0.05 || wy > 1.05) continue;
        const cx = spineX(Math.max(0, wy));
        drawBuilding(cx - 0.44, wy + 0.055, 0.21, 0.14, 16, !isRed);
        drawBuilding(cx - 0.74, wy + 0.06, 0.22, 0.13, 12, false);
        drawBuilding(cx + 0.2, wy + 0.055, 0.22, 0.14, 17, !isRed);
        drawBuilding(cx + 0.52, wy + 0.065, 0.22, 0.13, 13, false);
      }

      // Main Planned Avenue
      const spinePts = [];
      for (let s = 0; s <= 32; s++) {
        const wy = (s / 32) * 1.14;
        spinePts.push({ wy, ...project(spineX(wy), wy) });
      }
      const drawSpine = (baseW, color, dash) => {
        ctx.save();
        if (dash) {
          ctx.setLineDash(dash);
          ctx.lineDashOffset = (streetScroll * 165) % 24;
        }
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let s = 0; s < spinePts.length - 1; s++) {
          const a = spinePts[s];
          const b = spinePts[s + 1];
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(2, baseW * a.scale);
          ctx.stroke();
        }
        ctx.restore();
      };
      drawSpine(38, isLight ? "#cbd5e1" : "#070c11", null);
      drawSpine(31, isLight ? "#ffffff" : "#202f3d", null);
      drawSpine(
        1.4,
        isLight ? "rgba(100, 116, 139, 0.28)" : "rgba(226, 232, 240, 0.22)",
        [8, 12],
      );

      // Warm lit storefront dots along corridor
      for (let s = 2; s < spinePts.length - 3; s += 3) {
        const wy = spinePts[s].wy;
        const shiftedWy = (wy - flow * 0.9 + 1.2) % 1.05;
        if (shiftedWy < 0.04 || shiftedWy > 0.96) continue;
        const cx = spineX(shiftedWy);
        const side = s % 2 === 0 ? -0.14 : 0.14;
        const pt = project(cx + side, shiftedWy);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.2, 2.3 * pt.scale), 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? isRed
            ? "rgba(225, 29, 72, 0.65)"
            : "rgba(22, 163, 74, 0.72)"
          : isRed
            ? "rgba(251, 113, 133, 0.65)"
            : "rgba(197, 243, 106, 0.72)";
        ctx.fill();
      }

      // SafeTrack Allowed Corridor Polygon + Dashed Boundary Rails (Turns Crimson Red on Wrong Turn)
      const leftBoundPts = [];
      const rightBoundPts = [];
      for (let s = 0; s <= 24; s++) {
        const wy = (s / 24) * 1.08;
        const cx = spineX(wy);
        leftBoundPts.push(project(cx - bufferHalfSpan, wy));
        rightBoundPts.push(project(cx + bufferHalfSpan, wy));
      }
      ctx.save();
      ctx.beginPath();
      leftBoundPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      for (let i = rightBoundPts.length - 1; i >= 0; i--) {
        ctx.lineTo(rightBoundPts[i].x, rightBoundPts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = isLight
        ? isRed
          ? "rgba(225, 29, 72, 0.13)"
          : "rgba(22, 163, 74, 0.10)"
        : isRed
          ? "rgba(251, 113, 133, 0.15)"
          : "rgba(52, 211, 153, 0.12)";
      ctx.fill();

      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -(timeSec * 16) % 12;
      ctx.strokeStyle = isLight
        ? isRed
          ? "rgba(225, 29, 72, 0.9)"
          : "rgba(22, 163, 74, 0.68)"
        : isRed
          ? "rgba(251, 113, 133, 0.9)"
          : "rgba(197, 243, 106, 0.62)";
      ctx.lineWidth = isRed ? 2.1 : 1.6;
      ctx.beginPath();
      leftBoundPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.beginPath();
      rightBoundPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();

      // Planned Emerald Corridor Spine Ribbon + Gliding Chevrons
      const routePts = spinePts.filter((p) => p.wy >= 0.12 && p.wy <= 1.05);
      for (const [baseW, color] of [
        [
          18,
          isLight
            ? isRed
              ? "rgba(22, 163, 74, 0.14)"
              : "rgba(22, 163, 74, 0.18)"
            : isRed
              ? "rgba(52, 211, 153, 0.16)"
              : "rgba(74, 222, 128, 0.24)",
        ],
        [10, isLight ? "#ffffff" : "#062e19"],
        [6.5, isLight ? (isRed ? "#16a34a" : "#16a34a") : isRed ? "#22c55e" : "#34d399"],
      ]) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let s = 0; s < routePts.length - 1; s++) {
          const a = routePts[s];
          const b = routePts[s + 1];
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(2, baseW * a.scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      const chevronOffset = (timeSec * 0.4) % 0.16;
      for (let wy = 0.22 + chevronOffset; wy < 0.94; wy += 0.16) {
        const p = project(spineX(wy), wy);
        const pNext = project(spineX(wy + 0.03), wy + 0.03);
        const ang = Math.atan2(pNext.y - p.y, pNext.x - p.x);
        const sz = Math.max(2, 4 * p.scale);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(-sz * 0.55, -sz * 0.72);
        ctx.lineTo(sz * 0.65, 0);
        ctx.lineTo(-sz * 0.55, sz * 0.72);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
        ctx.lineWidth = Math.max(1.1, 1.6 * p.scale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.restore();
      }

      // Generic map pills ("Planned Route" & "Wrong Turn" when turning off route)
      const lblMain = project(spineX(0.68) - 0.36, 0.68);
      drawCorridorMapPill(ctx, "Planned Route", lblMain.x, lblMain.y, false, isLight);
      if (turnJunctionWy > 0.12 && turnJunctionWy < 0.82) {
        const lblTurn = project(spineX(turnJunctionWy) + 0.48, turnJunctionWy + 0.06);
        drawCorridorMapPill(
          ctx,
          isRed ? "Wrong Turn!" : "Side Turn",
          lblTurn.x,
          lblTurn.y,
          isRed,
          isLight,
        );
      }

      // Live Traveler Puck following route -> turning right onto side lane -> triggering Red alert
      const corridorCenterPt = project(spineX(puckWy), puckWy);
      const puck = project(spineX(puckWy) + puckOffsetWx, puckWy);
      const forwardAhead = project(spineX(puckWy + 0.08), puckWy + 0.08);
      const forwardHeading = Math.atan2(forwardAhead.y - corridorCenterPt.y, forwardAhead.x - corridorCenterPt.x);
      const rightHeading = 0.06;
      const heading = forwardHeading * (1 - turnSteer) + rightHeading * turnSteer;

      // Off-route warning tether connecting back to planned route
      if (puckOffsetWx > 0.06) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -(timeSec * 16) % 8;
        ctx.beginPath();
        ctx.moveTo(corridorCenterPt.x, corridorCenterPt.y);
        ctx.lineTo(puck.x, puck.y);
        ctx.strokeStyle = isLight
          ? isRed
            ? "rgba(225, 29, 72, 0.95)"
            : "rgba(217, 119, 6, 0.85)"
          : isRed
            ? "rgba(251, 113, 133, 0.94)"
            : "rgba(251, 191, 36, 0.78)";
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      // Subtle crimson breach radar wave around off-route puck
      if (isRed) {
        const ringPhase = (timeSec * 0.95) % 1;
        ctx.save();
        ctx.beginPath();
        ctx.arc(puck.x, puck.y, 13 + ringPhase * 28, 0, Math.PI * 2);
        ctx.strokeStyle = isLight
          ? `rgba(225, 29, 72, ${(1 - ringPhase) * 0.72})`
          : `rgba(251, 113, 133, ${(1 - ringPhase) * 0.72})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(puck.x, puck.y);
      ctx.rotate(heading);

      const coneGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 54);
      coneGrad.addColorStop(
        0,
        isLight
          ? isRed
            ? "rgba(225, 29, 72, 0.42)"
            : "rgba(22, 163, 74, 0.36)"
          : isRed
            ? "rgba(251, 113, 133, 0.5)"
            : "rgba(197, 243, 106, 0.44)",
      );
      coneGrad.addColorStop(1, isRed ? "rgba(225, 29, 72, 0)" : "rgba(22, 163, 74, 0)");
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 54, -0.44, 0.44);
      ctx.closePath();
      ctx.fillStyle = coneGrad;
      ctx.fill();

      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.1);
      ctx.beginPath();
      ctx.arc(0, 0, 13 + pulse * 5, 0, Math.PI * 2);
      ctx.fillStyle = isLight
        ? isRed
          ? "rgba(225, 29, 72, 0.22)"
          : "rgba(22, 163, 74, 0.18)"
        : isRed
          ? "rgba(251, 113, 133, 0.28)"
          : "rgba(197, 243, 106, 0.18)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 10.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = isRed
        ? "rgba(225, 29, 72, 0.45)"
        : isLight
          ? "rgba(15, 29, 22, 0.28)"
          : "rgba(0,0,0,0.65)";
      ctx.shadowBlur = isRed ? 12 : 8;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fillStyle = isRed ? (isLight ? "#881337" : "#350b16") : isLight ? "#14532d" : "#0e1d15";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(5.2, 0);
      ctx.lineTo(-3.8, -4.1);
      ctx.lineTo(-1.8, 0);
      ctx.lineTo(-3.8, 4.1);
      ctx.closePath();
      ctx.fillStyle = isRed ? (isLight ? "#fb7185" : "#fb7185") : isLight ? "#4ade80" : "#c5f36a";
      ctx.fill();
      ctx.restore();

      const topFog = ctx.createLinearGradient(0, 0, 0, height * 0.24);
      topFog.addColorStop(
        0,
        isLight
          ? isRed
            ? "rgba(253, 242, 244, 0.9)"
            : "rgba(238, 243, 240, 0.9)"
          : isRed
            ? "rgba(28, 10, 16, 0.84)"
            : "rgba(11, 17, 22, 0.86)",
      );
      topFog.addColorStop(1, isLight ? "rgba(238, 243, 240, 0)" : "rgba(11, 17, 22, 0)");
      ctx.fillStyle = topFog;
      ctx.fillRect(0, 0, width, height * 0.24);
    };

    const onThemeChange = () => {
      themeRef.current = loadThemePreference();
      if (reduced) renderFrame(5.5);
    };
    window.addEventListener("resize", resize);
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    if (reduced) {
      renderFrame(5.5);
      return () => {
        window.removeEventListener("resize", resize);
        window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
      };
    }

    let raf = 0;
    const start = performance.now();
    const loop = (now) => {
      renderFrame((now - start) / 1000);
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="sg-corridor-canvas" aria-hidden="true" />;
}

export function SafetyGuard({ user, sharedProfile, onSignIn, onDemoSignIn }) {
  const [theme] = useWayoraTheme();
  const userId = user?.id || "";
  const [config, setConfig] = useState(() => loadSafetyConfig(userId));
  const [driftDraft, setDriftDraft] = useState(() =>
    String(loadSafetyConfig(userId).deviationMeters),
  );
  const [logs, setLogs] = useState(() => loadAlertLogs(userId));
  const [savedNotice, setSavedNotice] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testStatus, setTestStatus] = useState({ kind: "", text: "" });
  const [liveSampleCoords, setLiveSampleCoords] = useState(null);
  const [liveAccuracyM, setLiveAccuracyM] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [onlineState, setOnlineState] = useState(() => isNativeOnline());
  const [queueCount, setQueueCount] = useState(() => getOfflineQueueCount());
  const [retentionDays, setRetentionDays] = useState(() => loadVaultRetentionDays(userId));
  const [vaultEntries, setVaultEntries] = useState([]);
  const [vaultMsg, setVaultMsg] = useState("");
  const [coRideOpen, setCoRideOpen] = useState(false);
  const [simScenario, setSimScenario] = useState("nominal");
  const [simStage, setSimStage] = useState("on-route");
  const [feedFilter, setFeedFilter] = useState("all");

  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const corridorAnimRef = useRef({
    center: DEFAULT_CENTER,
    meters: config.deviationMeters,
    scenario: "nominal",
    phase: 0,
  });

  useEffect(() => {
    const onBack = (ev) => {
      if (ev.defaultPrevented || !coRideOpen) return;
      setCoRideOpen(false);
      ev.preventDefault();
    };
    window.addEventListener("wayora:android-back", onBack);
    return () => window.removeEventListener("wayora:android-back", onBack);
  }, [coRideOpen]);

  const sessionId = useMemo(
    () => (userId ? getOrCreateSafetySessionId(userId) : ""),
    [userId],
  );

  useEffect(() => {
    const nextCfg = loadSafetyConfig(userId);
    setConfig(nextCfg);
    setDriftDraft(String(nextCfg.deviationMeters));
    setLogs(loadAlertLogs(userId));
  }, [userId]);

  useEffect(() => {
    const syncConfig = () => {
      const nextCfg = loadSafetyConfig(userId);
      setConfig(nextCfg);
      setDriftDraft(String(nextCfg.deviationMeters));
    };
    window.addEventListener("wayora-safety-config-changed", syncConfig);
    window.addEventListener("storage", syncConfig);
    return () => {
      window.removeEventListener("wayora-safety-config-changed", syncConfig);
      window.removeEventListener("storage", syncConfig);
    };
  }, [userId]);

  function applyDriftMeters(val) {
    setConfig((c) => ({ ...c, deviationMeters: val }));
    setDriftDraft(String(val));
  }

  function commitDriftDraft() {
    const parsed = Number(driftDraft);
    const clamped =
      !driftDraft.trim() || !Number.isFinite(parsed) || parsed < 200
        ? 200
        : Math.min(10000, Math.round(parsed));
    applyDriftMeters(clamped);
    return clamped;
  }

  useEffect(() => {
    if (!sessionId) return;
    return subscribeLiveTrack(sessionId, (snap) => {
      if (Array.isArray(snap?.coords) && snap.coords.length >= 2) {
        setLiveSampleCoords(snap.coords);
        if (snap.accuracyM) setLiveAccuracyM(snap.accuracyM);
      }
    });
  }, [sessionId]);

  useEffect(() => {
    const syncLogs = () => setLogs(loadAlertLogs(userId));
    window.addEventListener("storage", syncLogs);
    return () => window.removeEventListener("storage", syncLogs);
  }, [userId]);

  useEffect(() => {
    setRetentionDays(loadVaultRetentionDays(userId));
    listVaultTimelineEntries().then(setVaultEntries).catch(() => {});
    setQueueCount(getOfflineQueueCount());

    const refreshConn = async () => {
      const nextOnline = isNativeOnline();
      setOnlineState(nextOnline);
      if (nextOnline && userId) {
        await flushOfflineSafeTrackQueue(userId).catch(() => {});
      }
      setQueueCount(getOfflineQueueCount());
      listVaultTimelineEntries().then(setVaultEntries).catch(() => {});
    };
    window.addEventListener("online", refreshConn);
    window.addEventListener("offline", refreshConn);
    const prevHook = window.WAYORA_NATIVE_CONNECTIVITY_CHANGE;
    window.WAYORA_NATIVE_CONNECTIVITY_CHANGE = (on) => {
      prevHook?.(on);
      void refreshConn();
    };
    return () => {
      window.removeEventListener("online", refreshConn);
      window.removeEventListener("offline", refreshConn);
    };
  }, [userId]);

  const mapCenter = useMemo(
    () => (Array.isArray(liveSampleCoords) && liveSampleCoords.length >= 2 ? liveSampleCoords : DEFAULT_CENTER),
    [liveSampleCoords],
  );

  // Keep latest corridor parameters accessible to the MapLibre animation frame loop
  useEffect(() => {
    const prevScenario = corridorAnimRef.current.scenario;
    corridorAnimRef.current.center = mapCenter;
    corridorAnimRef.current.meters = config.deviationMeters;
    corridorAnimRef.current.scenario = simScenario;
    if (simScenario === "breach" && prevScenario !== "breach") {
      corridorAnimRef.current.breachStart = performance.now();
    }
  }, [mapCenter, config.deviationMeters, simScenario]);

  function buildCorridorGeoJson(center, meters, scenario, phase = 0, breachEase = 1) {
    const isBreach = scenario === "breach";
    const isLightTheme = theme === "light";
    const safeColor = isLightTheme ? "#16a34a" : "#c5f36a";
    const breachColor = isLightTheme ? "#e11d48" : "#fb7185";
    const ringColor = isBreach ? breachColor : safeColor;
    const radiusM = Math.min(2500, Math.max(200, meters));
    const ring = buildCircleRing(center, radiusM);
    const routeStart = offsetCoord(center, -radiusM * 0.85, -radiusM * 0.55);
    const routeEnd = offsetCoord(center, radiusM * 0.9, radiusM * 0.6);
    const routeLine = [routeStart, center, routeEnd];
    const driftTarget = offsetCoord(center, radiusM * 0.92, -radiusM * 0.88);
    const driftCurrent = [
      center[0] + (driftTarget[0] - center[0]) * breachEase,
      center[1] + (driftTarget[1] - center[1]) * breachEase,
    ];

    // Calm GPS beacon halo expanding smoothly around active point (like Google Maps blue pulse)
    const pulse = (phase * 0.5) % 1;
    const features = [
      {
        type: "Feature",
        properties: { kind: "buffer", color: ringColor },
        geometry: { type: "Polygon", coordinates: [ring] },
      },
      {
        type: "Feature",
        properties: { kind: "route" },
        geometry: { type: "LineString", coordinates: routeLine },
      },
      {
        type: "Feature",
        properties: {
          kind: "halo",
          color: isBreach ? breachColor : safeColor,
          radius: 9 + pulse * 15,
          opacity: Math.max(0.04, 0.42 * (1 - pulse)),
        },
        geometry: { type: "Point", coordinates: isBreach ? driftCurrent : center },
      },
      {
        type: "Feature",
        properties: { kind: "point", color: safeColor, radius: 7 },
        geometry: { type: "Point", coordinates: center },
      },
    ];

    if (isBreach) {
      features.push(
        {
          type: "Feature",
          properties: { kind: "tether" },
          geometry: { type: "LineString", coordinates: [center, driftCurrent] },
        },
        {
          type: "Feature",
          properties: { kind: "point", color: breachColor, radius: 7.5 },
          geometry: { type: "Point", coordinates: driftCurrent },
        },
      );
    }

    return {
      type: "FeatureCollection",
      features,
    };
  }

  function updateMapCorridor(map, center, meters, scenario, phase = 0, breachEase = 1) {
    if (!map || !map.getSource("sg-corridor")) return;
    map
      .getSource("sg-corridor")
      .setData(buildCorridorGeoJson(center, meters, scenario, phase, breachEase));
  }

  // Initialize interactive MapLibre corridor visualization when signed in
  useEffect(() => {
    if (!user || !mapEl.current) return undefined;
    const ac = new AbortController();
    let disposed = false;
    let map = null;
    let rafId = 0;
    let lastFrameAt = 0;
    const isLightTheme = theme === "light";
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    (async () => {
      try {
        const style = await mapStyle(ac.signal, theme);
        if (disposed || ac.signal.aborted || !mapEl.current) return;
        map = new maplibregl.Map({
          container: mapEl.current,
          style,
          center: mapCenter,
          zoom: zoomForMeters(config.deviationMeters),
          attributionControl: false,
        });
        mapRef.current = map;

        map.on("load", () => {
          if (disposed) return;
          map.addSource("sg-corridor", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          map.addLayer({
            id: "sg-corridor-fill",
            type: "fill",
            source: "sg-corridor",
            filter: ["==", ["get", "kind"], "buffer"],
            paint: {
              "fill-color": ["get", "color"],
              "fill-opacity": isLightTheme ? 0.14 : 0.14,
            },
          });
          map.addLayer({
            id: "sg-corridor-ring",
            type: "line",
            source: "sg-corridor",
            filter: ["==", ["get", "kind"], "buffer"],
            paint: {
              "line-color": ["get", "color"],
              "line-width": 2,
              "line-opacity": 0.82,
            },
          });
          map.addLayer({
            id: "sg-corridor-route",
            type: "line",
            source: "sg-corridor",
            filter: ["==", ["get", "kind"], "route"],
            paint: {
              "line-color": isLightTheme ? "#16a34a" : "#c5f36a",
              "line-width": 3,
              "line-opacity": 0.9,
            },
          });
          map.addLayer({
            id: "sg-corridor-tether",
            type: "line",
            source: "sg-corridor",
            filter: ["==", ["get", "kind"], "tether"],
            paint: {
              "line-color": isLightTheme ? "#e11d48" : "#fb7185",
              "line-width": 2,
              "line-dasharray": [2, 2],
            },
          });
          map.addLayer({
            id: "sg-corridor-halo",
            type: "circle",
            source: "sg-corridor",
            filter: ["==", ["get", "kind"], "halo"],
            paint: {
              "circle-radius": ["get", "radius"],
              "circle-color": ["get", "color"],
              "circle-opacity": ["get", "opacity"],
            },
          });
          map.addLayer({
            id: "sg-corridor-points",
            type: "circle",
            source: "sg-corridor",
            filter: ["==", ["get", "kind"], "point"],
            paint: {
              "circle-radius": ["get", "radius"],
              "circle-color": ["get", "color"],
              "circle-stroke-color": isLightTheme ? "#ffffff" : "#091012",
              "circle-stroke-width": 2,
            },
          });
          updateMapCorridor(
            map,
            corridorAnimRef.current.center,
            corridorAnimRef.current.meters,
            corridorAnimRef.current.scenario,
            0,
          );

          if (!reducedMotion) {
            const tick = (now) => {
              if (disposed) return;
              if (now - lastFrameAt >= 42) {
                const dt = lastFrameAt ? (now - lastFrameAt) / 1000 : 0.04;
                lastFrameAt = now;
                corridorAnimRef.current.phase += dt * 1.1;
                const startAt = corridorAnimRef.current.breachStart || 0;
                const rawT = startAt ? Math.min(1, (now - startAt) / 680) : 1;
                const breachEase = 1 - Math.pow(1 - rawT, 3);
                updateMapCorridor(
                  map,
                  corridorAnimRef.current.center,
                  corridorAnimRef.current.meters,
                  corridorAnimRef.current.scenario,
                  corridorAnimRef.current.phase,
                  breachEase,
                );
              }
              rafId = window.requestAnimationFrame(tick);
            };
            rafId = window.requestAnimationFrame(tick);
          }
        });
      } catch {
        mapRef.current = null;
      }
    })();

    return () => {
      disposed = true;
      ac.abort();
      if (rafId) window.cancelAnimationFrame(rafId);
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          /* ignore */
        }
        mapRef.current = null;
      }
    };
  }, [Boolean(user), theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updateMapCorridor(
      map,
      mapCenter,
      config.deviationMeters,
      simScenario,
      corridorAnimRef.current.phase,
    );
    try {
      map.easeTo({
        center: mapCenter,
        zoom: zoomForMeters(config.deviationMeters),
        duration: 420,
      });
    } catch {
      /* ignore */
    }
  }, [mapCenter, config.deviationMeters, simScenario, theme]);

  const travelerName =
    config.senderName?.trim() ||
    sharedProfile?.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  function requestLiveGpsCoords() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Device GPS is unavailable on this browser."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const c = [pos.coords.longitude, pos.coords.latitude];
          setLiveSampleCoords(c);
          setLiveAccuracyM(Math.round(pos.coords.accuracy || 25));
          resolve({ coords: c, accuracyM: Math.round(pos.coords.accuracy || 25) });
        },
        () => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const c = [pos.coords.longitude, pos.coords.latitude];
              setLiveSampleCoords(c);
              setLiveAccuracyM(Math.round(pos.coords.accuracy || 35));
              resolve({ coords: c, accuracyM: Math.round(pos.coords.accuracy || 35) });
            },
            () =>
              reject(
                new Error(
                  "Allow location permission so your live GPS coordinates can be sent in the test email.",
                ),
              ),
            { enableHighAccuracy: false, maximumAge: 60000, timeout: 7000 },
          );
        },
        { enableHighAccuracy: true, maximumAge: 15000, timeout: 8000 },
      );
    });
  }

  const simMeta = SIM_STAGE_META[simStage] || SIM_STAGE_META["on-route"];

  const mergedActivity = useMemo(() => {
    const items = [];
    for (const entry of logs) {
      items.push({
        id: `log-${entry.id}`,
        kind: "audit",
        title: entry.type || "Guardian Dispatch",
        badge: entry.status === "sent" ? "Delivered ✓" : "Failed",
        badgeOk: entry.status === "sent",
        meta: [
          entry.recipientEmail,
          DateTime.fromMillis(entry.createdAt).setZone("Asia/Kolkata").toFormat("d LLL, h:mm a"),
          `Drift ${entry.offRouteMetres}m / ${entry.thresholdMeters}m`,
        ]
          .filter(Boolean)
          .join(" · "),
        body: entry.detail || "",
        createdAt: entry.createdAt || 0,
      });
    }
    for (const ev of vaultEntries) {
      items.push({
        id: `vault-${ev.clientEventId}`,
        kind: "vault",
        title: EVENT_TYPE_LABELS[ev.eventType] || ev.eventType,
        badge: "Encrypted ✓",
        badgeOk: true,
        meta: [
          DateTime.fromMillis(ev.occurredAtMs)
            .setZone("Asia/Kolkata")
            .toFormat("d LLL, h:mm:ss a"),
          `Expires ${DateTime.fromMillis(ev.expiresAtMs).toFormat("d LLL")}`,
          "AES-256-GCM",
        ].join(" · "),
        body: ev.summaryPublic || "",
        createdAt: ev.occurredAtMs || 0,
      });
    }
    items.sort((a, b) => b.createdAt - a.createdAt);
    if (feedFilter === "all") return items;
    return items.filter((item) => item.kind === feedFilter);
  }, [logs, vaultEntries, feedFilter]);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    String(config.guardianEmail || "").trim(),
  );
  const isArmed = Boolean(config.enabled && emailValid);
  const sliderPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        ((Math.min(2500, Math.max(200, config.deviationMeters)) - 200) / 2300) * 100,
      ),
    ),
  );

  return (
    <main className={`sg-shell${!user ? " sg-signin-screen" : ""}`}>
      {/* HEADER BAR MIRRORING COMMUNITY CIRCLE */}
      <header className="sg-header">
        <div className="wrap sg-header-inner">
          <div className="sg-brand-title">
            <small className="kicker">WAYORA SAFETRACK</small>
            <h1>Corridor Protection &amp; Guardian Shield</h1>
          </div>

          {user && (
            <div className="sg-header-actions">
              <div className="sg-header-telemetry" aria-label="SafeTrack protection summary">
                <span>
                  <strong className={isArmed ? "is-armed" : "is-paused"}>
                    {isArmed ? "Armed" : !config.enabled ? "Paused" : "Setup needed"}
                  </strong>{" "}
                  envelope
                </span>
                <span>
                  <strong>±{config.deviationMeters} m</strong> drift limit
                </span>
                <span>
                  <strong>{vaultEntries.length}</strong> sealed events
                </span>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* SIGNED-OUT ATMOSPHERIC ENTRANCE MIRRORING COMMUNITY CIRCLE */}
      {!user ? (
        <section className="wrap sg-entrance">
          <div className="sg-entrance-hero sg-command-deck">
            <div className="sg-entrance-copy">
              <span className="sg-eyebrow">
                <Sparkles size={13} /> CORRIDOR GUARD · REAL-TIME DEVIATION SHIELD
              </span>
              <h2>Know the moment a trip drifts off route.</h2>
              <p>
                Tune how far a walk, ride, or late commute can deviate from its planned corridor
                before your guardian automatically receives a live tracking email and encrypted
                checkpoint history.
              </p>

              <div className="sg-entrance-cta">
                <button type="button" className="primary sg-google-hero-btn" onClick={onSignIn}>
                  Continue with Google — Configure SafeTrack <ArrowRight size={17} />
                </button>
                {onDemoSignIn && (
                  <button type="button" className="wl-demo-secondary-btn" onClick={onDemoSignIn}>
                    <Sparkles size={14} /> Instant Demo Login (Preview Signed-In Workspace)
                  </button>
                )}
                <small>
                  <ShieldCheck size={14} /> 1-click Google Sign-In · Live /track map link ·
                  AES-256-GCM local vault
                </small>
              </div>

              <div className="sg-entrance-metrics">
                <div>
                  <strong>200m–2.5km</strong>
                  <span>Tunable corridor</span>
                </div>
                <div>
                  <strong>2 ticks</strong>
                  <span>Drift confirmation</span>
                </div>
                <div>
                  <strong>AES-256</strong>
                  <span>Offline vault seal</span>
                </div>
              </div>
            </div>

            <div className="sg-entrance-preview">
              <div className="sg-radar-panel">
                <div className="sg-radar-top">
                  <span className="sg-radar-title-live">
                    <i
                      className={`sg-live-dot${simMeta.breach ? " is-breach" : ""}`}
                      aria-hidden="true"
                    />
                    CORRIDOR DEVIATION MONITOR · LIVE PREVIEW
                  </span>
                  <span className={simMeta.breach ? "is-breach" : ""}>{simMeta.status}</span>
                </div>

                <div className="sg-radar-stage">
                  <div className="sg-phone-map-stage">
                    <SafeTrackCorridorCanvas onPhaseChange={setSimStage} />
                    <div className="sg-stage-overlay-top">
                      <span className={`sg-stage-pill${simMeta.breach ? " is-breach" : ""}`}>
                        <i
                          className={`sg-live-dot${simMeta.breach ? " is-breach" : ""}`}
                          aria-hidden="true"
                        />
                        {simMeta.pillText}
                      </span>
                    </div>
                    <div className={`sg-stage-strip${simMeta.breach ? " is-breach" : ""}`}>
                      <strong>{simMeta.stripTitle}</strong>
                      <span>{simMeta.stripOffset}</span>
                    </div>
                  </div>

                  <div className={`sg-radar-readout${simMeta.breach ? " is-breach" : ""}`}>
                    <div>
                      <small>{simMeta.modeLabel}</small>
                      <strong>{simMeta.headline}</strong>
                      <p>{simMeta.note}</p>
                    </div>
                    <div className="sg-radar-meter">
                      <span>{simMeta.stripOffset} / ±{PREVIEW_BUFFER_METERS}m</span>
                      <div className="sg-intensity-bars" aria-hidden="true">
                        <i className={simMeta.breach ? "breach" : "filled"} />
                        <i className={simMeta.breach ? "breach" : "filled"} />
                        <i className={simMeta.breach ? "breach" : ""} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="sg-preview-feed">
                <small>
                  <i
                    className={`sg-live-dot${simMeta.breach ? " is-breach" : ""}`}
                    aria-hidden="true"
                  />
                  LIVE TELEMETRY STREAM
                </small>
                {simMeta.breach ? (
                  <>
                    <div className="sg-preview-post is-breach sg-fade-slide" key="breach-alert">
                      <div className="sg-preview-post-meta">
                        <strong>Guardian Dispatch · Brevo Email</strong>
                        <span>+640 m / ±500 m breach</span>
                      </div>
                      <p>
                        Wrong turn confirmed past corridor rail — guardian received live GPS
                        coordinates and a direct /track link.
                      </p>
                    </div>
                    <div className="sg-preview-post" key="vault-seal">
                      <div className="sg-preview-post-meta">
                        <strong>Encrypted Checkpoint · AES-256-GCM</strong>
                        <span>Local vault sealed</span>
                      </div>
                      <p>
                        Off-route deviation event sealed in local evidence storage with zero server
                        exposure.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="sg-preview-post sg-fade-slide" key="nominal-watch">
                      <div className="sg-preview-post-meta">
                        <strong>Corridor Monitoring Active</strong>
                        <span>±500 m buffer nominal</span>
                      </div>
                      <p>
                        Live GPS heartbeat stays inside the green planned corridor with zero false
                        positives on normal intersections.
                      </p>
                    </div>
                    <div className="sg-preview-post" key="live-link">
                      <div className="sg-preview-post-meta">
                        <strong>Live Stream Ready · /track</strong>
                        <span>Real-time guardian link</span>
                      </div>
                      <p>
                        Personal tracking session updates automatically with route alignment,
                        speed, and GPS accuracy.
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="sg-pillars-strip">
            <div className="sg-pillar-item">
              <Sliders size={17} />
              <div>
                <strong>Tunable Drift Buffer</strong>
                <span>200 m walking paths up to 2.5 km highway stretches</span>
              </div>
            </div>
            <div className="sg-pillar-item">
              <Mail size={17} />
              <div>
                <strong>Brevo Guardian Email</strong>
                <span>Two-tick breach check prevents sudden GPS false alarms</span>
              </div>
            </div>
            <div className="sg-pillar-item">
              <Radio size={17} />
              <div>
                <strong>Live /track Map Link</strong>
                <span>Personal session tracker with Co-Ride group sharing</span>
              </div>
            </div>
            <div className="sg-pillar-item">
              <Lock size={17} />
              <div>
                <strong>Encrypted Offline Vault</strong>
                <span>AES-256-GCM incident timeline stored locally &amp; JSON exported</span>
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* SIGNED-IN WORKSPACE MIRRORING COMMUNITY CIRCLE */
        <section className="wrap sg-workspace">
          {/* FULL-WIDTH TOP HERO CARD */}
          <div className={`sg-card sg-live-activity-hero sg-command-deck ${isArmed ? "is-armed" : ""}`}>
            <div className="sg-card-head">
              <div className="sg-hero-identity">
                <div className={`sg-shield-core${isArmed ? " is-armed" : " is-idle"}`} aria-hidden="true">
                  <span className="sg-shield-halo" />
                  <ShieldCheck size={18} />
                </div>
                <div className="sg-hero-title-group">
                  <span>Guardian SafeTrack Shield</span>
                  <small className="sg-hero-sub">
                    Broadcasts live /track telemetry and dispatches guardian alerts if movement exits
                    your corridor limit.
                  </small>
                </div>
              </div>
              <span className={`sg-live-badge ${isArmed ? "on" : ""}`}>
                <i className={`sg-live-dot${isArmed ? "" : " is-idle"}`} aria-hidden="true" />
                {isArmed
                  ? "Armed · Live Alerts Active"
                  : !config.enabled
                    ? "Paused"
                    : "Guardian Email Needed"}
              </span>
            </div>

            <div className="sg-live-hero-grid">
              <div className="sg-hero-stat">
                <span>Guardian target</span>
                <strong>{emailValid ? config.guardianEmail : "Not configured"}</strong>
              </div>
              <div className="sg-hero-stat">
                <span>Corridor drift limit</span>
                <strong>±{config.deviationMeters} m</strong>
              </div>
              <div className="sg-hero-stat">
                <span>Live GPS stream</span>
                <strong>
                  {liveSampleCoords
                    ? "GPS Streaming"
                    : config.enabled
                      ? "Connecting GPS…"
                      : "Paused"}
                </strong>
              </div>
              <div className="sg-hero-stat sg-hero-stat-url">
                <span>Personal /track URL</span>
                <div className="sg-url-inline">
                  <code>
                    {buildLiveTrackUrl({
                      sessionId,
                      travelerName,
                      destinationLabel: "Active Live Route",
                      coords: liveSampleCoords,
                      offRouteMetres: 0,
                      thresholdMeters: config.deviationMeters,
                    })}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy live tracking link"
                    onClick={() => {
                      const url = buildLiveTrackUrl({
                        sessionId,
                        travelerName,
                        destinationLabel: "Active Live Route",
                        coords: liveSampleCoords,
                        offRouteMetres: 0,
                        thresholdMeters: config.deviationMeters,
                      });
                      navigator.clipboard?.writeText(url).catch(() => {});
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }}
                  >
                    {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
              </div>
            </div>

            <div className="sg-live-hero-footer">
              <div className="sg-hero-btn-group">
                <a className="primary compact" href="/explore">
                  <Compass size={14} /> Start Guarded Navigation
                </a>
                <a
                  className="secondary"
                  href={buildLiveTrackUrl({
                    sessionId,
                    travelerName,
                    destinationLabel: "Active Live Route",
                    coords: liveSampleCoords,
                    offRouteMetres: 0,
                    thresholdMeters: config.deviationMeters,
                  })}
                >
                  <Radio size={14} /> Open Live Tracker <ArrowUpRight size={13} />
                </a>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setCoRideOpen(true)}
                >
                  <Users size={14} /> Co-Ride Shared Ride
                </button>
                {liveSampleCoords && (
                  <a
                    className="secondary"
                    href={`https://maps.google.com/?q=${liveSampleCoords[1].toFixed(6)},${liveSampleCoords[0].toFixed(6)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google Maps <ArrowUpRight size={13} />
                  </a>
                )}
              </div>

              <button
                type="button"
                className="secondary sg-profile-manage-btn"
                onClick={() => window.dispatchEvent(new Event("wayora:open-profile-editor"))}
              >
                <Sliders size={14} /> Manage in Profile
              </button>
            </div>
          </div>

          <div className="sg-main-grid sg-workspace-grid">
            {/* LEFT: LIVE CORRIDOR MAP & DRIFT TUNER */}
            <div className="sg-left-col">
              <div className="sg-card sg-live-hero sg-stream-card">
                <div className="sg-card-head">
                  <div className="sg-hero-title-group">
                    <span>
                      <LocateFixed size={17} /> Live Corridor Envelope Map
                    </span>
                    <small className="sg-hero-sub">
                      Adjust the drift buffer below to preview your corridor radius live on street
                      scale.
                    </small>
                  </div>
                  <span className={`sg-live-badge ${simScenario === "breach" ? "breach" : "on"}`}>
                    ±{config.deviationMeters} m
                  </span>
                </div>

                <div className="sg-map-frame">
                  <div ref={mapEl} className="sg-map-canvas" />
                  <div className="sg-map-legend">
                    <span>
                      <i style={{ background: theme === "light" ? "#16a34a" : "#c5f36a" }} /> Allowed corridor
                    </span>
                    <span>
                      <i style={{ background: theme === "light" ? "#e11d48" : "#fb7185" }} /> Drift breach
                    </span>
                  </div>
                  <div className="sg-map-mode-switch" role="group" aria-label="Simulate corridor breach">
                    <button
                      type="button"
                      aria-pressed={simScenario === "nominal"}
                      onClick={() => setSimScenario("nominal")}
                    >
                      Nominal
                    </button>
                    <button
                      type="button"
                      aria-pressed={simScenario === "breach"}
                      onClick={() => setSimScenario("breach")}
                    >
                      Simulate Drift
                    </button>
                  </div>
                </div>

                <div className="sg-dial-deck">
                  <div className="sg-dial-top-row">
                    <div>
                      <small>ALLOWED DEVIATION</small>
                      <strong>{config.deviationMeters} m</strong>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="sg-num-input"
                      aria-label="Custom deviation threshold in meters"
                      value={driftDraft}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^\d]/g, "");
                        setDriftDraft(raw);
                        const num = Number(raw);
                        if (raw && Number.isFinite(num) && num >= 200) {
                          setConfig((c) => ({
                            ...c,
                            deviationMeters: Math.min(10000, Math.round(num)),
                          }));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitDriftDraft();
                        }
                      }}
                      onBlur={commitDriftDraft}
                    />
                  </div>

                  <input
                    type="range"
                    min={200}
                    max={2500}
                    step={50}
                    className="sg-range"
                    style={{ "--sg-range-pct": `${sliderPct}%` }}
                    value={Math.min(2500, Math.max(200, config.deviationMeters))}
                    onChange={(e) => applyDriftMeters(Number(e.target.value))}
                  />

                  <div className="sg-preset-strip">
                    {PRESET_METERS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={config.deviationMeters === m}
                        onClick={() => applyDriftMeters(m)}
                      >
                        {m >= 1000 ? `${m / 1000} km` : `${m}m`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT: POLICY COMPOSER + UNIFIED AUDIT & VAULT FEED */}
            <div className="sg-right-col">
              <form
                className="sg-card sg-composer sg-vault-card"
                onSubmit={(e) => {
                  e.preventDefault();
                  const saved = saveSafetyConfig(config, userId);
                  setConfig(saved);
                  setSavedNotice(true);
                  setTimeout(() => setSavedNotice(false), 2600);
                }}
              >
                <div className="sg-card-head">
                  <span>
                    <Sliders size={17} /> Guardian Policy &amp; Test Dispatch
                  </span>
                  <div className="sg-quick-pings">
                    <button
                      type="button"
                      disabled={sendingTest || !emailValid}
                      onClick={async () => {
                        setTestStatus({ kind: "", text: "" });
                        const saved = saveSafetyConfig(config, userId);
                        setConfig(saved);
                        setSendingTest(true);
                        try {
                          const gps = liveSampleCoords
                            ? { coords: liveSampleCoords, accuracyM: liveAccuracyM }
                            : await requestLiveGpsCoords();
                          await sendBrevoDeviationAlert({
                            config: saved,
                            userId,
                            travelerName,
                            destinationLabel: "Live GPS Test Check",
                            plannedRouteLabel: "Guardian Live Link Verification",
                            coords: gps.coords,
                            offRouteMetres: 0,
                            accuracyM: gps.accuracyM,
                            sessionId,
                            isTest: true,
                          });
                          setLogs(loadAlertLogs(userId));
                          setFeedFilter("audit");
                          setTestStatus({
                            kind: "ok",
                            text: `Test alert with live GPS sent to ${saved.guardianEmail}.`,
                          });
                        } catch (err) {
                          setLogs(loadAlertLogs(userId));
                          setFeedFilter("audit");
                          setTestStatus({
                            kind: "err",
                            text: err?.message || "Failed to send test alert email.",
                          });
                        } finally {
                          setSendingTest(false);
                        }
                      }}
                    >
                      <Send size={13} />{" "}
                      {sendingTest ? "Sending GPS…" : "Send Live Test Email"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent("wayora:open-settings", {
                            detail: { tab: "permissions" },
                          }),
                        )
                      }
                    >
                      <ShieldCheck size={13} /> Permissions
                    </button>
                  </div>
                </div>

                <div className="sg-post-meta">
                  <label>
                    Alert cooldown
                    <select
                      value={config.cooldownMinutes}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          cooldownMinutes: Number(e.target.value),
                        }))
                      }
                    >
                      <option value={2}>2 min interval</option>
                      <option value={5}>5 min interval</option>
                      <option value={10}>10 min interval</option>
                      <option value={15}>15 min interval</option>
                    </select>
                  </label>
                  <label>
                    Missed-update silence gap
                    <select
                      value={config.missedUpdateThresholdMin || 5}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          missedUpdateThresholdMin: Number(e.target.value),
                        }))
                      }
                    >
                      <option value={3}>Notify after 3 min silence</option>
                      <option value={5}>Notify after 5 min silence</option>
                      <option value={10}>Notify after 10 min silence</option>
                      <option value={15}>Notify after 15 min silence</option>
                    </select>
                  </label>
                </div>

                <textarea
                  rows={2}
                  value={config.customNote}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, customNote: e.target.value }))
                  }
                  placeholder="Custom emergency message included in guardian dispatch emails…"
                />

                <div className="sg-composer-footer">
                  <small className="sg-composer-hint">
                    Guardian:{" "}
                    <strong>{emailValid ? config.guardianEmail : "Not set in profile"}</strong> ·{" "}
                    <button
                      type="button"
                      className="sg-inline-edit-link"
                      onClick={() => window.dispatchEvent(new Event("wayora:open-profile-editor"))}
                    >
                      Edit details
                    </button>
                  </small>
                  <button type="submit" className="primary compact">
                    <Save size={14} /> {savedNotice ? "Policy Saved ✓" : "Save Policy"}
                  </button>
                </div>

                {testStatus.text && (
                  <div className={`sg-toast ${testStatus.kind}`}>
                    {testStatus.kind === "ok" ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      <AlertTriangle size={15} />
                    )}
                    <span>{testStatus.text}</span>
                  </div>
                )}
              </form>

              {/* VAULT ACTION TOOLBAR & FILTER PILLS MIRRORING COMMUNITY FEED */}
              <div className="sg-vault-controls-bar">
                <div className="sg-cat-pills" role="tablist" aria-label="Filter SafeTrack activity">
                  <button
                    type="button"
                    aria-pressed={feedFilter === "all"}
                    onClick={() => setFeedFilter("all")}
                  >
                    All Activity ({logs.length + vaultEntries.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={feedFilter === "vault"}
                    onClick={() => setFeedFilter("vault")}
                  >
                    Incident Vault ({vaultEntries.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={feedFilter === "audit"}
                    onClick={() => setFeedFilter("audit")}
                  >
                    Dispatch Audit ({logs.length})
                  </button>
                </div>

                <select
                  className="sg-retention-select"
                  aria-label="Vault retention days"
                  value={retentionDays}
                  onChange={(e) => {
                    const next = saveVaultRetentionDays(e.target.value, userId);
                    setRetentionDays(next);
                  }}
                >
                  <option value={7}>Keep 7 days</option>
                  <option value={30}>Keep 30 days</option>
                  <option value={90}>Keep 90 days</option>
                </select>
              </div>

              <div className="sg-quick-pings">
                <button
                  type="button"
                  onClick={async () => {
                    const fix = liveSampleCoords || null;
                    await recordIncidentEvent({
                      userId,
                      journeyId: sessionId || `manual-${Date.now()}`,
                      eventType: "user_incident",
                      latitude: fix ? fix[1] : null,
                      longitude: fix ? fix[0] : null,
                      accuracyM: liveAccuracyM,
                      summaryPublic: "User marked incident checkpoint",
                      sensitiveDetails: { note: "Marked manually from SafeTrack console" },
                      retentionDays,
                    });
                    setQueueCount(getOfflineQueueCount());
                    setVaultEntries(await listVaultTimelineEntries());
                    setFeedFilter("vault");
                    setVaultMsg("Incident marker encrypted & saved locally.");
                  }}
                >
                  <Lock size={13} /> Mark Incident Point
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const bundle = await exportVaultEvidenceBundle();
                    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
                      type: "application/json",
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `wayora-incident-vault-${Date.now()}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    setVaultMsg(
                      `Exported ${bundle.entries.length} decrypted entries (${bundle.encryption}).`,
                    );
                  }}
                >
                  Export Evidence JSON
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await flushOfflineSafeTrackQueue(userId);
                    setQueueCount(res.remaining);
                    setVaultMsg(`Synced ${res.synced} queued event(s); ${res.remaining} pending.`);
                  }}
                >
                  Sync Now ({onlineState ? `${queueCount} queued` : "Offline"})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearLocalVaultEntries();
                    setVaultEntries([]);
                    setQueueCount(0);
                    setVaultMsg("Cleared local encrypted vault.");
                  }}
                >
                  Clear Vault
                </button>
              </div>

              {vaultMsg && <div className="sg-toast ok">{vaultMsg}</div>}

              {/* FEED LIST MIRRORING .ch-feed-list */}
              <div className="sg-feed-list">
                {mergedActivity.length === 0 ? (
                  <div className="sg-card sg-empty">
                    <div className="sg-empty-copy">
                      <ShieldAlert size={17} />
                      <span>
                        No guardian dispatches or encrypted vault markers yet. Send a live test
                        email above or mark an incident checkpoint to verify your protection log.
                      </span>
                    </div>
                  </div>
                ) : (
                  mergedActivity.slice(0, 16).map((item) => (
                    <article className="sg-post-card" key={item.id}>
                      <div className="sg-post-head">
                        <div className="sg-post-author-row">
                          <span
                            className={`sg-author-monogram ${item.kind === "audit" ? "is-audit" : "is-vault"}`}
                            aria-hidden="true"
                          >
                            {item.kind === "audit" ? <Activity size={14} /> : <Lock size={14} />}
                          </span>
                          <div>
                            <strong>{item.title}</strong>
                            <small>{item.meta}</small>
                          </div>
                        </div>
                        <span className={`sg-cat-badge ${item.badgeOk ? "ok" : "err"}`}>
                          {item.badge}
                        </span>
                      </div>
                      {item.body && <p>{item.body}</p>}
                    </article>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <CoRideModal
        open={coRideOpen}
        onClose={() => setCoRideOpen(false)}
        user={user}
        onLogin={onSignIn}
        displayName={travelerName}
      />
    </main>
  );
}
