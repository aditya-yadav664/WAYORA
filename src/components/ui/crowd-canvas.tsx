import React, { useEffect, useRef } from "react";
import { gsap } from "gsap";

export interface CrowdCanvasProps {
  src?: string;
  rows?: number;
  cols?: number;
  theme?: "light" | "dark" | "auto";
  reducedMotion?: boolean;
  className?: string;
}

type ThemePalette = {
  ink: string;
  rimInk: string;
  skin: string;
  shadeSkin: string;
  hairInk: string;
  hairHighlight: string;
  darkFill: string;
  midFill: string;
  lightFill: string;
  accentA: string;
  accentB: string;
};

/**
 * Dark mode uses muted moonlit sage-paper tones + deep obsidian ink + neon-lime/emerald accents,
 * preserving the crisp graphic punch of ink-and-paper street illustrations without blowing out the dark sky.
 */
const DARK_PALETTE: ThemePalette = {
  ink: "#09100c",
  rimInk: "rgba(137, 174, 152, 0.34)",
  skin: "#93ab9d",
  shadeSkin: "#748d7f",
  hairInk: "#09100c",
  hairHighlight: "#526c5e",
  darkFill: "#101b15",
  midFill: "#2a4135",
  lightFill: "#b5cabe",
  accentA: "#9ec852",
  accentB: "#2b8a6b",
};

/**
 * Light mode uses crisp paper-white fills + forest-charcoal ink + emerald/teal Wayora accents.
 */
const LIGHT_PALETTE: ThemePalette = {
  ink: "#131f19",
  rimInk: "rgba(19, 31, 25, 0.16)",
  skin: "#fcfdfc",
  shadeSkin: "#dde8e2",
  hairInk: "#131f19",
  hairHighlight: "#edf3ef",
  darkFill: "#15231c",
  midFill: "#d4e2da",
  lightFill: "#ffffff",
  accentA: "#16a34a",
  accentB: "#0f766e",
};

function drawExpressiveBust(
  g: CanvasRenderingContext2D,
  idx: number,
  ox: number,
  oy: number,
  cellW: number,
  cellH: number,
  palette: ThemePalette,
) {
  const seeded = (salt: number) => {
    const x = Math.sin((idx + 1) * 97.13 + salt * 41.29) * 43758.5453;
    return x - Math.floor(x);
  };

  const hairType = Math.floor(seeded(1) * 14);
  const outfitType = Math.floor(seeded(2) * 8);
  const faceShape = Math.floor(seeded(3) * 4);
  const eyeType = Math.floor(seeded(4) * 5);
  const mouthType = Math.floor(seeded(5) * 6);
  const beardVal = seeded(6);
  const noseType = Math.floor(seeded(7) * 4);
  const accentVal = seeded(8);
  const propType = Math.floor(seeded(9) * 7);
  const glassesVal = seeded(10);

  const headR = 25 + seeded(11) * 3.5;
  const shoulderW = 86 + seeded(12) * 22;
  const lean = (seeded(13) - 0.5) * 4;

  const cx = ox + cellW * 0.5;
  const headY = oy + 62;
  const chinY = headY + headR * 1.12;
  const neckTopY = chinY - 7;
  const shoulderY = chinY + 13;
  const bottomY = oy + cellH - 2;

  const shirtFill =
    accentVal > 0.78
      ? palette.accentA
      : accentVal > 0.58
        ? palette.accentB
        : outfitType % 2 === 0
          ? palette.lightFill
          : palette.darkFill;

  const isDarkShirt = shirtFill === palette.darkFill;
  const isAccentShirt =
    shirtFill === palette.accentA || shirtFill === palette.accentB;

  g.save();
  // Clip safely to cell so large afros/hats never bleed into neighbors
  g.beginPath();
  g.rect(ox + 1, oy + 1, cellW - 2, cellH - 2);
  g.clip();

  g.lineWidth = 3.1;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = palette.ink;

  // -------------------------------------------------------
  // 1. BACK HAIR SILHOUETTES (behind neck/shoulders/head)
  // -------------------------------------------------------
  g.fillStyle = palette.hairInk;
  if (hairType === 1) {
    // Flowing wavy shoulder-length hair
    g.beginPath();
    g.moveTo(cx - headR * 1.05, headY - 12);
    g.bezierCurveTo(
      cx - headR * 1.75,
      headY + 15,
      cx - headR * 1.55,
      shoulderY + 34,
      cx - headR * 1.1,
      shoulderY + 46,
    );
    g.lineTo(cx + headR * 0.75, shoulderY + 42);
    g.bezierCurveTo(
      cx + headR * 1.35,
      shoulderY + 14,
      cx + headR * 1.35,
      headY - 8,
      cx + headR * 0.75,
      headY - headR,
    );
    g.quadraticCurveTo(cx, headY - headR * 1.45, cx - headR * 1.05, headY - 12);
    g.closePath();
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
    g.strokeStyle = palette.ink;

    // Signature OpenPeeps white/highlight hair wave strands
    g.strokeStyle = palette.hairHighlight;
    g.lineWidth = 2.1;
    g.beginPath();
    g.moveTo(cx - headR * 1.18, headY + 18);
    g.quadraticCurveTo(cx - headR * 1.38, shoulderY + 2, cx - headR * 1.08, shoulderY + 26);
    g.stroke();
    g.lineWidth = 3.1;
    g.strokeStyle = palette.ink;
  } else if (hairType === 2) {
    // Big lush curly Afro halo with overlapping puffs
    const puffs = [
      [-26, -12, 16],
      [-18, -28, 17],
      [0, -33, 18],
      [18, -27, 16],
      [25, -10, 15],
      [-28, 6, 15],
      [-22, 22, 13],
    ];
    g.beginPath();
    for (const [dx, dy, r] of puffs) {
      g.moveTo(cx + dx + r, headY + dy);
      g.arc(cx + dx, headY + dy, r, 0, Math.PI * 2);
    }
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.lineWidth = 2;
    g.stroke();

    // Inner curl highlight strokes
    g.strokeStyle = palette.hairHighlight;
    g.lineWidth = 1.9;
    g.beginPath();
    g.arc(cx - 12, headY - 22, 6, 0.4, 2.3);
    g.moveTo(cx + 12, headY - 24);
    g.arc(cx + 8, headY - 20, 5.5, 0.2, 2.1);
    g.moveTo(cx - 21, headY + 2);
    g.arc(cx - 24, headY + 5, 5, 0.6, 2.6);
    g.stroke();
    g.lineWidth = 3.1;
    g.strokeStyle = palette.ink;
  } else if (hairType === 3) {
    // High topknot bun + loose wispy base
    g.beginPath();
    g.arc(cx - 12, headY - headR - 11, 14, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
    g.strokeStyle = palette.hairHighlight;
    g.lineWidth = 1.8;
    g.beginPath();
    g.arc(cx - 12, headY - headR - 11, 8, Math.PI * 0.9, Math.PI * 1.75);
    g.stroke();
    g.lineWidth = 3.1;
    g.strokeStyle = palette.ink;
  } else if (hairType === 6) {
    // Twin space buns
    g.beginPath();
    g.arc(cx - headR * 0.85, headY - headR * 0.85, 11.5, 0, Math.PI * 2);
    g.arc(cx + headR * 0.68, headY - headR * 0.9, 10.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
    g.strokeStyle = palette.ink;
  } else if (hairType === 7) {
    // Heavy cascading dreads / locks
    const locks = [-28, -20, -11, 17, 24];
    for (const lx of locks) {
      g.beginPath();
      g.roundRect(cx + lx - 4.5, headY - 12, 9, shoulderY - headY + 56, 4.5);
      g.fill();
      g.strokeStyle = palette.hairHighlight;
      g.lineWidth = 1.5;
      g.stroke();
    }
    g.lineWidth = 3.1;
    g.strokeStyle = palette.ink;
  } else if (hairType === 8) {
    // Flowing Hijab / Headscarf wrap
    g.fillStyle = accentVal > 0.45 ? palette.midFill : palette.hairInk;
    g.beginPath();
    g.moveTo(cx - headR * 1.25, headY - 8);
    g.quadraticCurveTo(cx, headY - headR * 1.65, cx + headR * 1.08, headY - 10);
    g.bezierCurveTo(
      cx + headR * 1.2,
      headY + 18,
      cx + headR * 0.9,
      shoulderY + 28,
      cx + 12,
      shoulderY + 34,
    );
    g.lineTo(cx - headR * 1.35, shoulderY + 32);
    g.quadraticCurveTo(cx - headR * 1.48, headY + 14, cx - headR * 1.25, headY - 8);
    g.closePath();
    g.fill();
    g.stroke();
  }

  // -------------------------------------------------------
  // 2. BUST / SHOULDERS / CLOTHING (Soft hip crop at bottom)
  // -------------------------------------------------------
  const shL = cx - shoulderW * 0.5 + lean * 0.4;
  const shR = cx + shoulderW * 0.5 + lean * 0.4;

  // Back backpack straps / pack silhouette peek
  if (propType === 5) {
    g.fillStyle = isAccentShirt ? palette.midFill : palette.accentB;
    g.beginPath();
    g.roundRect(shL - 10, shoulderY + 8, 20, 62, 9);
    g.fill();
    g.stroke();
  }

  // Main upper torso silhouette with organic sloping shoulders
  g.fillStyle = shirtFill;
  g.beginPath();
  g.moveTo(shL - 4, bottomY);
  g.bezierCurveTo(
    shL - 6,
    shoulderY + 24,
    shL + 3,
    shoulderY + 2,
    cx - 16,
    shoulderY - 3,
  );
  g.lineTo(cx + 18, shoulderY - 3);
  g.bezierCurveTo(
    shR - 2,
    shoulderY + 2,
    shR + 6,
    shoulderY + 24,
    shR + 4,
    bottomY,
  );
  g.closePath();
  g.fill();
  g.strokeStyle = isDarkShirt ? palette.rimInk : palette.ink;
  g.stroke();
  g.strokeStyle = palette.ink;

  // Outfit details & texture clipped inside torso
  g.save();
  g.clip();
  if (outfitType === 0 || outfitType === 4) {
    // Classic bold OpenPeeps horizontal Breton stripes
    const stripeColor = isDarkShirt
      ? palette.lightFill
      : isAccentShirt
        ? palette.darkFill
        : palette.ink;
    g.fillStyle = stripeColor;
    for (let sy = shoulderY + 12; sy < bottomY; sy += 16) {
      g.fillRect(shL - 20, sy, shoulderW + 40, 5.5);
    }
  } else if (outfitType === 1) {
    // Open jacket / lapel V-front over inner tee
    g.fillStyle = isDarkShirt ? palette.lightFill : palette.midFill;
    g.beginPath();
    g.moveTo(cx - 15, shoulderY - 5);
    g.lineTo(cx - 4, bottomY);
    g.lineTo(cx + 14, bottomY);
    g.lineTo(cx + 19, shoulderY - 5);
    g.closePath();
    g.fill();
    g.stroke();

    // Jacket collar lapels
    g.fillStyle = shirtFill;
    g.beginPath();
    g.moveTo(cx - 15, shoulderY - 2);
    g.lineTo(cx - 24, shoulderY + 24);
    g.lineTo(cx - 9, shoulderY + 34);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(cx + 18, shoulderY - 2);
    g.lineTo(cx + 26, shoulderY + 24);
    g.lineTo(cx + 11, shoulderY + 34);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (outfitType === 2) {
    // Hoodie neckline + hood rim + drawstrings
    g.strokeStyle = isDarkShirt ? palette.hairHighlight : palette.ink;
    g.lineWidth = 2.6;
    g.beginPath();
    g.ellipse(cx + 1, shoulderY + 4, 24, 13, 0, 0, Math.PI * 2);
    g.stroke();
    // Drawstrings
    g.beginPath();
    g.moveTo(cx - 6, shoulderY + 15);
    g.lineTo(cx - 8, shoulderY + 46);
    g.moveTo(cx + 8, shoulderY + 15);
    g.lineTo(cx + 9, shoulderY + 43);
    g.stroke();
    g.lineWidth = 3.1;
    g.strokeStyle = palette.ink;
  } else if (outfitType === 3) {
    // Overalls / diagonal messenger bag strap
    g.fillStyle = palette.midFill;
    g.beginPath();
    g.moveTo(shL + 12, shoulderY - 4);
    g.lineTo(shR - 8, bottomY);
    g.lineTo(shR - 22, bottomY);
    g.lineTo(shL - 1, shoulderY + 3);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (outfitType === 5) {
    // Polka dot / patterned sweater
    g.fillStyle = isDarkShirt ? palette.accentA : palette.darkFill;
    for (let dy = shoulderY + 14; dy < bottomY - 4; dy += 16) {
      for (let dx = shL + 14; dx < shR - 10; dx += 18) {
        g.beginPath();
        g.arc(dx + ((dy / 16) % 2) * 7, dy, 2.5, 0, Math.PI * 2);
        g.fill();
      }
    }
  } else if (outfitType === 6) {
    // Cozy turtleneck collar
    g.fillStyle = shirtFill;
    g.beginPath();
    g.roundRect(cx - 16, shoulderY - 12, 32, 20, 7);
    g.fill();
    g.strokeStyle = isDarkShirt ? palette.rimInk : palette.ink;
    g.stroke();
    g.strokeStyle = palette.ink;
  }

  // Subtle arm seam lines for sleeve realism
  g.strokeStyle = isDarkShirt ? palette.hairHighlight : palette.ink;
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(shL + 16, shoulderY + 24);
  g.quadraticCurveTo(shL + 12, shoulderY + 52, shL + 13, bottomY);
  g.moveTo(shR - 16, shoulderY + 24);
  g.quadraticCurveTo(shR - 12, shoulderY + 52, shR - 13, bottomY);
  g.stroke();
  g.lineWidth = 3.1;
  g.strokeStyle = palette.ink;
  g.restore();

  // Scarf wrap around neck (for outfitType === 7)
  if (outfitType === 7) {
    g.fillStyle = accentVal > 0.4 ? palette.accentB : palette.midFill;
    g.beginPath();
    g.roundRect(cx - 22, shoulderY - 11, 45, 20, 9);
    g.fill();
    g.stroke();
    g.beginPath();
    g.roundRect(cx + 3, shoulderY + 5, 14, 34, 6);
    g.fill();
    g.stroke();
  }

  // Upper-body hand gestures (coffee cup, wave, chin-rest)
  if (propType === 0) {
    // Holding takeaway coffee cup up near chest
    g.fillStyle = palette.skin;
    g.beginPath();
    g.ellipse(cx + 28, shoulderY + 34, 8, 6.5, -0.3, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = palette.lightFill;
    g.beginPath();
    g.moveTo(cx + 24, shoulderY + 20);
    g.lineTo(cx + 40, shoulderY + 20);
    g.lineTo(cx + 37, shoulderY + 42);
    g.lineTo(cx + 27, shoulderY + 42);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = palette.accentA;
    g.fillRect(cx + 25.5, shoulderY + 27, 13, 6);
    g.fillStyle = palette.darkFill;
    g.beginPath();
    g.roundRect(cx + 22.5, shoulderY + 16, 19, 5, 2);
    g.fill();
    g.stroke();
  } else if (propType === 1) {
    // Friendly waving / peace gesture hand
    const hx = shR - 2;
    const hy = shoulderY + 12;
    g.fillStyle = palette.skin;
    g.beginPath();
    g.arc(hx, hy, 7.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(hx - 2, hy - 6);
    g.lineTo(hx - 5, hy - 18);
    g.moveTo(hx + 3, hy - 6);
    g.lineTo(hx + 7, hy - 18);
    g.stroke();
  }

  // -------------------------------------------------------
  // 3. NECK + UNDER-CHIN SHADOW
  // -------------------------------------------------------
  g.fillStyle = palette.skin;
  g.beginPath();
  g.moveTo(cx - 10, neckTopY);
  g.lineTo(cx - 11, shoulderY + 4);
  g.quadraticCurveTo(cx, shoulderY + 12, cx + 11, shoulderY + 4);
  g.lineTo(cx + 10, neckTopY);
  g.closePath();
  g.fill();
  g.stroke();

  // Subtle neck shadow
  g.fillStyle = palette.shadeSkin;
  g.beginPath();
  g.ellipse(cx + 1, neckTopY + 5, 9, 5, 0, 0, Math.PI);
  g.fill();

  // -------------------------------------------------------
  // 4. ORGANIC 3/4 SKULL + JAWLINE + EAR
  // -------------------------------------------------------
  const jawOut = faceShape === 2 ? 1.04 : faceShape === 0 ? 0.88 : 0.96;
  const cheekOut = faceShape === 3 ? 1.06 : 0.94;
  g.fillStyle = palette.skin;
  g.beginPath();
  g.moveTo(cx - headR * 0.86 + lean, headY - headR * 0.35);
  g.bezierCurveTo(
    cx - headR * 0.95 + lean,
    headY - headR * 1.15,
    cx + headR * 0.95 + lean,
    headY - headR * 1.12,
    cx + headR * 0.88 * cheekOut + lean,
    headY - headR * 0.15,
  );
  // Subtle cheekbone & curved chin
  g.bezierCurveTo(
    cx + headR * 0.94 * cheekOut + lean,
    headY + headR * 0.55,
    cx + headR * 0.56 * jawOut + lean,
    chinY + 2,
    cx + headR * 0.08 + lean,
    chinY + 1,
  );
  g.bezierCurveTo(
    cx - headR * 0.52 * jawOut + lean,
    chinY,
    cx - headR * 0.88 + lean,
    headY + headR * 0.55,
    cx - headR * 0.86 + lean,
    headY - headR * 0.35,
  );
  g.closePath();
  g.fill();
  g.stroke();

  // Left ear + inner curl detail
  const earX = cx - headR * 0.88 + lean;
  const earY = headY + 3;
  g.fillStyle = palette.skin;
  g.beginPath();
  g.ellipse(earX, earY, 5.8, 7.8, -0.15, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.lineWidth = 1.9;
  g.beginPath();
  g.arc(earX + 0.5, earY + 0.5, 2.8, Math.PI * 0.4, Math.PI * 1.7);
  g.stroke();
  g.lineWidth = 3.1;

  // -------------------------------------------------------
  // 5. BEARD / FACIAL HAIR (shaped to jawline, mouth stays clear)
  // -------------------------------------------------------
  const hasFullBeard = beardVal > 0.77;
  const hasGoatee = !hasFullBeard && beardVal > 0.62;
  const hasMustache = !hasFullBeard && !hasGoatee && beardVal > 0.48;

  if (hasFullBeard) {
    g.fillStyle = palette.hairInk;
    g.beginPath();
    g.moveTo(cx - headR * 0.84 + lean, headY + 2);
    g.bezierCurveTo(
      cx - headR * 0.92 + lean,
      chinY + 10,
      cx + headR * 0.68 + lean,
      chinY + 14,
      cx + headR * 0.84 + lean,
      headY + 5,
    );
    g.quadraticCurveTo(cx + 12 + lean, headY + 7, cx + 6 + lean, headY + 4);
    g.quadraticCurveTo(cx - 8 + lean, headY + 9, cx - headR * 0.84 + lean, headY + 2);
    g.closePath();
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
    g.strokeStyle = palette.ink;
  } else if (hasGoatee) {
    g.fillStyle = palette.hairInk;
    g.beginPath();
    g.ellipse(cx + 5 + lean, chinY - 4, 10, 7, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  // -------------------------------------------------------
  // 6. FACIAL FEATURES (3/4 shifted slightly right!)
  // -------------------------------------------------------
  const fcx = cx + 6 + lean;
  const eyeLeftX = fcx - 8;
  const eyeRightX = fcx + 7.5;
  const eyeY = headY - 2.5;

  // Expressive eyebrows
  g.strokeStyle = palette.ink;
  g.lineWidth = 2.7;
  const browLift = eyeType === 1 ? -4 : eyeType === 2 ? -1 : -2.5;
  g.beginPath();
  g.moveTo(eyeLeftX - 5, eyeY - 7 + browLift * 0.4);
  g.quadraticCurveTo(eyeLeftX, eyeY - 9 + browLift, eyeLeftX + 4.5, eyeY - 7);
  g.moveTo(eyeRightX - 4, eyeY - 7);
  g.quadraticCurveTo(eyeRightX + 0.5, eyeY - 9 + browLift, eyeRightX + 5, eyeY - 7 + browLift * 0.4);
  g.stroke();

  // Eyes / Glasses / Sunglasses
  if (glassesVal > 0.78) {
    // Classic bold OpenPeeps sunglasses
    g.fillStyle = palette.hairInk;
    g.lineWidth = 2.6;
    g.beginPath();
    g.roundRect(eyeLeftX - 6.5, eyeY - 4.5, 13, 9.5, 3);
    g.roundRect(eyeRightX - 5.5, eyeY - 4.5, 13, 9.5, 3);
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
    // Bridge + temple arm to ear
    g.strokeStyle = palette.ink;
    g.beginPath();
    g.moveTo(earX + 3, eyeY - 2);
    g.lineTo(eyeLeftX - 6.5, eyeY - 2);
    g.moveTo(eyeLeftX + 6.5, eyeY - 1.5);
    g.lineTo(eyeRightX - 5.5, eyeY - 1.5);
    g.stroke();
    // Crisp specular shine on shades
    g.strokeStyle = palette.hairHighlight;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(eyeLeftX - 3, eyeY - 2);
    g.lineTo(eyeLeftX + 1, eyeY + 2);
    g.moveTo(eyeRightX - 2, eyeY - 2);
    g.lineTo(eyeRightX + 2, eyeY + 2);
    g.stroke();
    g.lineWidth = 3.1;
    g.strokeStyle = palette.ink;
  } else {
    g.fillStyle = palette.ink;
    g.lineWidth = 2.3;
    if (eyeType === 0) {
      // Chill half-closed eyes
      g.beginPath();
      g.moveTo(eyeLeftX - 4, eyeY);
      g.lineTo(eyeLeftX + 4, eyeY);
      g.moveTo(eyeRightX - 3.5, eyeY);
      g.lineTo(eyeRightX + 3.5, eyeY);
      g.stroke();
      g.beginPath();
      g.arc(eyeLeftX, eyeY + 1.5, 2, 0, Math.PI);
      g.arc(eyeRightX, eyeY + 1.5, 2, 0, Math.PI);
      g.fill();
    } else if (eyeType === 1) {
      // Wide curious circles + pupils
      g.fillStyle = palette.lightFill;
      g.beginPath();
      g.arc(eyeLeftX, eyeY, 4.1, 0, Math.PI * 2);
      g.arc(eyeRightX, eyeY, 3.8, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = palette.ink;
      g.beginPath();
      g.arc(eyeLeftX + 1, eyeY, 1.8, 0, Math.PI * 2);
      g.arc(eyeRightX + 1, eyeY, 1.7, 0, Math.PI * 2);
      g.fill();
    } else if (eyeType === 2) {
      // Happy curved laughing eyes
      g.beginPath();
      g.arc(eyeLeftX, eyeY + 2, 4, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
      g.beginPath();
      g.arc(eyeRightX, eyeY + 2, 3.8, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    } else {
      // Classic expressive ink dot eyes
      g.beginPath();
      g.arc(eyeLeftX, eyeY, 2.3, 0, Math.PI * 2);
      g.arc(eyeRightX, eyeY, 2.2, 0, Math.PI * 2);
      g.fill();
    }

    if (glassesVal > 0.56) {
      // Clean round wireframe glasses
      g.strokeStyle = palette.ink;
      g.lineWidth = 2.1;
      g.beginPath();
      g.arc(eyeLeftX, eyeY, 6.2, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(eyeRightX, eyeY, 5.8, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(earX + 4, eyeY - 1);
      g.lineTo(eyeLeftX - 6.2, eyeY - 1);
      g.moveTo(eyeLeftX + 6.2, eyeY - 1);
      g.lineTo(eyeRightX - 5.8, eyeY - 1);
      g.stroke();
    }
    g.lineWidth = 3.1;
  }

  // Expressive OpenPeeps Nose (distinctive character marker)
  g.strokeStyle = palette.ink;
  g.lineWidth = 2.3;
  g.beginPath();
  if (noseType === 0) {
    // Classic rounded L-nose
    g.moveTo(fcx + 1, eyeY - 1);
    g.quadraticCurveTo(fcx + 6, headY + 6, fcx + 1, headY + 7.5);
  } else if (noseType === 1) {
    // Bold curved nose bridge
    g.moveTo(fcx, eyeY - 2);
    g.bezierCurveTo(fcx + 6.5, headY + 1, fcx + 6, headY + 7, fcx - 1, headY + 7);
  } else if (noseType === 2) {
    // Short upturned nose
    g.moveTo(fcx + 1, headY + 1);
    g.quadraticCurveTo(fcx + 5, headY + 5, fcx + 1.5, headY + 6);
  } else {
    // Sharp angular nose
    g.moveTo(fcx + 0.5, eyeY);
    g.lineTo(fcx + 5, headY + 5.5);
    g.lineTo(fcx + 0.5, headY + 6.5);
  }
  g.stroke();

  // Mustache over mouth if selected
  if (hasMustache) {
    g.fillStyle = palette.hairInk;
    g.beginPath();
    g.ellipse(fcx + 1, headY + 11.5, 9.5, 3.6, 0, Math.PI, Math.PI * 2);
    g.fill();
    g.strokeStyle = palette.ink;
    g.lineWidth = 1.8;
    g.stroke();
  }

  // Expressive Mouth
  const mouthStroke = hasFullBeard ? palette.skin : palette.ink;
  g.strokeStyle = mouthStroke;
  g.lineWidth = 2.3;
  const mouthY = headY + 14.5;
  if (mouthType === 0) {
    // Big joyful open grin with bright tooth smile
    g.fillStyle = hasFullBeard ? palette.skin : palette.lightFill;
    g.beginPath();
    g.arc(fcx + 1, mouthY - 1, 7.2, 0.05, Math.PI - 0.15);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (mouthType === 1) {
    // Surprised open "O" mouth (classic OpenPeeps look in video)
    g.fillStyle = palette.hairInk;
    g.beginPath();
    g.ellipse(fcx + 1, mouthY + 1.5, 4.5, 5.2, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = mouthStroke;
    g.stroke();
  } else if (mouthType === 2) {
    // Calm straight line smirk
    g.beginPath();
    g.moveTo(fcx - 4.5, mouthY + 1);
    g.quadraticCurveTo(fcx + 2, mouthY + 2.5, fcx + 6.5, mouthY - 0.5);
    g.stroke();
  } else {
    // Warm easy smile
    g.beginPath();
    g.arc(fcx + 0.5, mouthY - 1.5, 6.2, 0.2, Math.PI - 0.25);
    g.stroke();
  }

  // -------------------------------------------------------
  // 7. FRONT HAIR / HEADWEAR CROWN
  // -------------------------------------------------------
  g.lineWidth = 2.8;
  g.strokeStyle = palette.ink;
  g.fillStyle = palette.hairInk;

  if (hairType === 0 || hairType === 3) {
    // Thick swept pompadour + sideburn
    g.beginPath();
    g.moveTo(cx - headR * 0.92 + lean, headY - 1);
    g.bezierCurveTo(
      cx - headR * 1.15 + lean,
      headY - headR * 1.45,
      cx + headR * 1.15 + lean,
      headY - headR * 1.5,
      cx + headR * 0.9 + lean,
      headY - headR * 0.45,
    );
    g.quadraticCurveTo(cx + 2 + lean, headY - 15, cx - headR * 0.68 + lean, headY - 9);
    g.lineTo(cx - headR * 0.72 + lean, headY + 1);
    g.closePath();
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
    // Hair highlight streak
    g.strokeStyle = palette.hairHighlight;
    g.lineWidth = 1.9;
    g.beginPath();
    g.arc(cx + lean, headY - headR * 0.68, headR * 0.62, Math.PI * 1.15, Math.PI * 1.75);
    g.stroke();
  } else if (hairType === 4) {
    // High-top fade with rounded organic crown
    g.beginPath();
    g.moveTo(cx - headR * 0.85 + lean, headY - 3);
    g.lineTo(cx - headR * 0.98 + lean, headY - headR * 1.55);
    g.quadraticCurveTo(
      cx + lean,
      headY - headR * 1.78,
      cx + headR * 0.94 + lean,
      headY - headR * 1.42,
    );
    g.lineTo(cx + headR * 0.84 + lean, headY - headR * 0.5);
    g.quadraticCurveTo(cx + lean, headY - headR * 0.65, cx - headR * 0.64 + lean, headY - 11);
    g.lineTo(cx - headR * 0.72 + lean, headY + 2);
    g.closePath();
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
  } else if (hairType === 5) {
    // Bouncy curly fringe / bangs
    const curls = [-17, -7, 4, 14, 21];
    g.beginPath();
    for (const dx of curls) {
      g.moveTo(cx + dx + lean + 8, headY - headR * 0.62);
      g.arc(cx + dx + lean, headY - headR * 0.68, 8.5, 0, Math.PI * 2);
    }
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
  } else if (hairType === 9) {
    // Authentic layered Sikh Turban / Dastar
    g.fillStyle = accentVal > 0.5 ? palette.accentB : palette.midFill;
    g.beginPath();
    g.ellipse(cx - 1 + lean, headY - headR * 0.76, headR * 1.08, headR * 0.76, -0.07, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // Crisp overlapping fabric pleats
    g.strokeStyle = palette.ink;
    g.lineWidth = 2.1;
    g.beginPath();
    g.moveTo(cx - headR * 0.92 + lean, headY - 10);
    g.quadraticCurveTo(cx + lean, headY - headR * 1.15, cx + headR * 0.88 + lean, headY - 14);
    g.moveTo(cx - headR * 0.78 + lean, headY - 21);
    g.quadraticCurveTo(cx + lean, headY - headR * 1.38, cx + headR * 0.82 + lean, headY - 23);
    g.stroke();
  } else if (hairType === 10) {
    // Clean bald look with subtle light shine mark (iconic guy in video!)
    g.strokeStyle = palette.hairHighlight;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx - 4 + lean, headY - headR * 0.52, 8, Math.PI * 1.1, Math.PI * 1.6);
    g.stroke();
  } else if (hairType === 11) {
    // Baseball cap + stitched curved bill
    g.fillStyle = accentVal > 0.45 ? palette.accentA : palette.midFill;
    g.beginPath();
    g.arc(cx + lean, headY - 9, headR * 0.96, Math.PI, 0);
    g.closePath();
    g.fill();
    g.stroke();
    // Cap visor bill extending right
    g.beginPath();
    g.moveTo(cx - headR * 0.3 + lean, headY - 10);
    g.quadraticCurveTo(cx + headR * 1.35 + lean, headY - 12, cx + headR * 1.48 + lean, headY - 5);
    g.quadraticCurveTo(cx + headR * 0.5 + lean, headY - 6, cx - headR * 0.96 + lean, headY - 9);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (hairType === 12) {
    // Knit Beanie with ribbed brim
    g.fillStyle = accentVal > 0.5 ? palette.accentA : palette.darkFill;
    g.beginPath();
    g.arc(cx + lean, headY - 9, headR * 0.96, Math.PI, 0);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.roundRect(cx - headR * 1.02 + lean, headY - 15, headR * 2.04, 10, 4);
    g.fill();
    g.stroke();
  } else if (hairType === 13) {
    // Long swept bangs over brow
    g.beginPath();
    g.moveTo(cx - headR * 0.92 + lean, headY);
    g.bezierCurveTo(
      cx - headR * 1.05 + lean,
      headY - headR * 1.45,
      cx + headR * 1.05 + lean,
      headY - headR * 1.4,
      cx + headR * 0.9 + lean,
      headY - 8,
    );
    g.bezierCurveTo(
      cx + 6 + lean,
      headY - 2,
      cx - 8 + lean,
      headY - 16,
      cx - headR * 0.72 + lean,
      headY + 2,
    );
    g.closePath();
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
  } else if (hairType !== 8) {
    // Parted neat cap hair
    g.beginPath();
    g.arc(cx + lean, headY - 8, headR * 0.94, Math.PI * 0.95, Math.PI * 1.98);
    g.quadraticCurveTo(cx + lean, headY - 15, cx - headR * 0.78 + lean, headY - 4);
    g.closePath();
    g.fill();
    g.strokeStyle = palette.rimInk;
    g.stroke();
  }

  g.restore();
}

function buildThemedPeepSpriteSheet(
  rows: number,
  cols: number,
  palette: ThemePalette,
): HTMLCanvasElement {
  const cellW = 160;
  const cellH = 190;
  const sheet = document.createElement("canvas");
  sheet.width = rows * cellW;
  sheet.height = cols * cellH;
  const g = sheet.getContext("2d");
  if (!g) return sheet;

  const total = rows * cols;
  for (let idx = 0; idx < total; idx++) {
    const col = idx % rows;
    const row = Math.floor(idx / rows);
    drawExpressiveBust(g, idx, col * cellW, row * cellH, cellW, cellH, palette);
  }
  return sheet;
}

type Peep = {
  sprite: CanvasImageSource;
  rect: [number, number, number, number];
  width: number;
  height: number;
  x: number;
  y: number;
  anchorY: number;
  scaleX: number;
  scale: number;
  walk: gsap.core.Timeline | null;
  render: (ctx: CanvasRenderingContext2D) => void;
};

export function CrowdCanvas({
  src,
  rows = 15,
  cols = 7,
  theme = "dark",
  reducedMotion = false,
  className = "",
}: CrowdCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    const resolvedTheme =
      theme === "auto"
        ? typeof document !== "undefined" &&
          document.documentElement.dataset.theme === "light"
          ? "light"
          : "dark"
        : theme;
    const palette = resolvedTheme === "light" ? LIGHT_PALETTE : DARK_PALETTE;

    const randomRange = (min: number, max: number) =>
      min + Math.random() * (max - min);
    const randomIndex = <T,>(array: T[]) =>
      Math.floor(randomRange(0, array.length));
    const removeFromArray = <T,>(array: T[], i: number) => array.splice(i, 1)[0];
    const removeItemFromArray = <T,>(array: T[], item: T) => {
      const idx = array.indexOf(item);
      if (idx >= 0) return removeFromArray(array, idx);
      return undefined;
    };
    const removeRandomFromArray = <T,>(array: T[]) =>
      removeFromArray(array, randomIndex(array));

    const stage = { width: 0, height: 0 };
    const allPeeps: Peep[] = [];
    const availablePeeps: Peep[] = [];
    const crowd: Peep[] = [];

    const makePeep = (
      sprite: CanvasImageSource,
      rect: [number, number, number, number],
    ): Peep => {
      const peep: Peep = {
        sprite,
        rect,
        width: rect[2],
        height: rect[3],
        x: 0,
        y: 0,
        anchorY: 0,
        scaleX: 1,
        scale: 1,
        walk: null,
        render: (c: CanvasRenderingContext2D) => {
          const w = peep.width * peep.scale;
          const h = peep.height * peep.scale;
          c.save();
          c.translate(peep.x, peep.y);
          c.scale(peep.scaleX, 1);
          c.drawImage(
            peep.sprite,
            peep.rect[0],
            peep.rect[1],
            peep.rect[2],
            peep.rect[3],
            0,
            0,
            w,
            h,
          );
          c.restore();
        },
      };
      return peep;
    };

    const resetPeep = (peep: Peep) => {
      const compact = stage.width < 640;
      const depth = gsap.parseEase("power2.in")(Math.random());
      // Multi-row perspective scale matching the bustling OpenPeeps crowd in the video
      const baseScale = compact ? 0.62 + depth * 0.22 : 0.78 + depth * 0.28;
      peep.scale = baseScale;
      const drawW = peep.width * baseScale;
      const drawH = peep.height * baseScale;
      const direction = Math.random() > 0.5 ? 1 : -1;
      const maxSpread = compact ? 115 : 195;
      const offsetY = 48 - maxSpread * (1 - depth);
      const startY = stage.height - drawH + offsetY;
      let startX: number;
      let endX: number;

      if (direction === 1) {
        startX = -drawW;
        endX = stage.width + drawW * 0.12;
        peep.scaleX = 1;
      } else {
        startX = stage.width + drawW;
        endX = -drawW * 0.12;
        peep.scaleX = -1;
      }

      peep.x = startX;
      peep.y = startY;
      peep.anchorY = startY + drawH;

      return { startX, startY, endX };
    };

    const normalWalk = (
      peep: Peep,
      props: { startX: number; startY: number; endX: number },
    ) => {
      const { startY, endX } = props;
      const xDuration = 10.5;
      const yDuration = 0.25;

      const tl = gsap.timeline();
      tl.timeScale(randomRange(0.5, 1.45));
      tl.to(
        peep,
        {
          duration: xDuration,
          x: endX,
          ease: "none",
        },
        0,
      );
      tl.to(
        peep,
        {
          duration: yDuration,
          repeat: Math.floor(xDuration / yDuration),
          yoyo: true,
          y: startY - 9,
        },
        0,
      );
      return tl;
    };

    const addPeepToCrowd = () => {
      const peep = removeRandomFromArray(availablePeeps);
      const props = resetPeep(peep);
      const walk = normalWalk(peep, props);
      walk.eventCallback("onComplete", () => {
        if (cancelled) return;
        removeItemFromArray(crowd, peep);
        availablePeeps.push(peep);
        if (!reducedMotion && availablePeeps.length) {
          addPeepToCrowd();
        }
      });
      peep.walk = walk;
      crowd.push(peep);
      crowd.sort((a, b) => a.anchorY - b.anchorY);
      return peep;
    };

    const initCrowd = () => {
      const compact = stage.width < 640;
      const targetCount = compact
        ? Math.min(54, availablePeeps.length)
        : Math.min(105, availablePeeps.length);
      for (let i = 0; i < targetCount && availablePeeps.length; i++) {
        const p = addPeepToCrowd();
        p.walk?.progress(Math.random());
        if (reducedMotion) {
          p.walk?.pause();
        }
      }
    };

    const render = () => {
      if (cancelled || !canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);
      for (let i = 0; i < crowd.length; i++) {
        crowd[i].render(ctx);
      }
      ctx.restore();
    };

    const resize = () => {
      if (cancelled || !canvas || !allPeeps.length) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      stage.width = w;
      stage.height = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      crowd.forEach((peep) => peep.walk?.kill());
      crowd.length = 0;
      availablePeeps.length = 0;
      availablePeeps.push(...allPeeps);

      initCrowd();
      render();
    };

    const populateAndStart = (
      sprite: CanvasImageSource,
      natW: number,
      natH: number,
    ) => {
      if (cancelled) return;
      const total = rows * cols;
      const rectW = natW / rows;
      const rectH = natH / cols;
      allPeeps.length = 0;
      for (let i = 0; i < total; i++) {
        allPeeps.push(
          makePeep(sprite, [
            (i % rows) * rectW,
            Math.floor(i / rows) * rectH,
            rectW,
            rectH,
          ]),
        );
      }
      resize();
      if (!reducedMotion) {
        gsap.ticker.add(render);
      }
    };

    if (src) {
      const img = document.createElement("img");
      img.onload = () =>
        populateAndStart(img, img.naturalWidth, img.naturalHeight);
      img.onerror = () => {
        const sheet = buildThemedPeepSpriteSheet(rows, cols, palette);
        populateAndStart(sheet, sheet.width, sheet.height);
      };
      img.src = src;
    } else {
      const sheet = buildThemedPeepSpriteSheet(rows, cols, palette);
      populateAndStart(sheet, sheet.width, sheet.height);
    }

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => resize())
        : null;
    ro?.observe(canvas);
    window.addEventListener("resize", resize);

    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener("resize", resize);
      gsap.ticker.remove(render);
      crowd.forEach((peep) => peep.walk?.kill());
      crowd.length = 0;
      availablePeeps.length = 0;
    };
  }, [src, rows, cols, theme, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
    />
  );
}

export default CrowdCanvas;
