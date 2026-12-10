import { supabase } from "../supabase.js";
import { getOrCreateSafetySessionId } from "./liveTracking.js";

export async function hashInviteToken(rawToken) {
  const clean = String(rawToken || "").trim();
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return clean;
}

export function generateShortInviteToken() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/**
 * Projects a member row for peer visibility strictly respecting explicit consent flags.
 * Unconsented destinations, guardians, and journey IDs are NEVER exposed to other riders.
 */
export function redactMemberForViewer(member, viewerUserId) {
  if (!member) return null;
  const isSelf = Boolean(viewerUserId && member.user_id === viewerUserId);
  return {
    id: member.id,
    userId: member.user_id,
    isSelf,
    displayName: member.display_name,
    arrivalStatus: member.arrival_status,
    destinationLabel:
      isSelf || member.share_destination_with_peers
        ? member.destination_label
        : "Private destination (hidden)",
    sharedJourneyId:
      isSelf || member.share_live_location_with_peers
        ? member.individual_journey_id || member.shared_journey_id || null
        : null,
    shareDestination: Boolean(member.share_destination_with_peers),
    shareLiveLocation: Boolean(member.share_live_location_with_peers),
  };
}

export async function createCoRideSession({
  userId,
  displayName,
  title = "Shared Auto / Cab Ride",
  vehiclePlate = "",
  destinationLabel = "Destination",
  shareDestination = false,
  shareLiveLocation = false,
}) {
  if (!supabase || !userId) throw new Error("Sign in to create a shared Co-Ride session.");
  const inviteCode = generateShortInviteToken();
  const tokenHash = await hashInviteToken(inviteCode);
  const journeyId = getOrCreateSafetySessionId(userId);

  const { data, error } = await supabase.rpc("create_coride_session", {
    p_title: title,
    p_vehicle_plate: vehiclePlate || null,
    p_invite_token_hash: tokenHash,
    p_display_name: displayName || "Commuter",
    p_destination_label: destinationLabel || "Destination",
    p_journey_id: journeyId,
    p_share_dest: Boolean(shareDestination),
    p_share_loc: Boolean(shareLiveLocation),
  });
  if (error) throw new Error(error.message);
  return { session: data, inviteCode };
}

export async function joinCoRideSession({
  userId,
  sessionId,
  inviteCode,
  displayName,
  destinationLabel,
  consent,
  shareDestination = false,
  shareLiveLocation = false,
}) {
  if (!supabase || !userId) throw new Error("Sign in to join a Co-Ride session.");
  if (!consent) throw new Error("Explicit consent is required before joining a shared ride.");

  const tokenHash = await hashInviteToken(String(inviteCode || "").toUpperCase());
  const journeyId = getOrCreateSafetySessionId(userId);
  const { data, error } = await supabase.rpc("join_coride_session", {
    p_session_id: sessionId.trim(),
    p_invite_token_hash: tokenHash,
    p_display_name: displayName || "Passenger",
    p_destination_label: destinationLabel || "Destination",
    p_journey_id: journeyId,
    p_consent: true,
    p_share_dest: Boolean(shareDestination),
    p_share_loc: Boolean(shareLiveLocation),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function loadCoRideSessionState(sessionId, viewerUserId = "") {
  if (!supabase || !sessionId) return { session: null, peers: [], events: [] };
  const [sessRes, peersRes, evRes] = await Promise.all([
    supabase.from("co_ride_sessions").select("*").eq("id", sessionId).maybeSingle(),
    supabase.from("co_ride_member_peers").select("*").eq("session_id", sessionId),
    supabase
      .from("co_ride_events")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  const peers = (peersRes.data || []).map((m) => redactMemberForViewer(m, viewerUserId));
  return {
    session: sessRes.data || null,
    peers,
    events: evRes.data || [],
  };
}

export async function markCoRideArrived(sessionId) {
  if (!supabase) throw new Error("Supabase unavailable.");
  const { error } = await supabase.rpc("update_coride_member_status", {
    p_session_id: sessionId,
    p_action: "arrived",
  });
  if (error) throw new Error(error.message);
}

export async function leaveCoRideSession(sessionId) {
  if (!supabase) throw new Error("Supabase unavailable.");
  const { error } = await supabase.rpc("update_coride_member_status", {
    p_session_id: sessionId,
    p_action: "leave",
  });
  if (error) throw new Error(error.message);
}

// Compact pure-JS ISO/IEC 18004 QR Code encoder (Byte mode, EC Level L, Versions 1-6).
const QR_VER_L = [
  null,
  { size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  { size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  { size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] },
  { size: 41, dataBytes: 136, ecBytes: 18, blocks: 2, align: [6, 34] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsRemainder(data, ecCount) {
  let gen = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(gen.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], root);
    }
    gen = next;
  }
  const rem = new Array(ecCount).fill(0);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem.shift();
    rem.push(0);
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

/**
 * Generates a real, camera-scannable ISO/IEC 18004 QR code boolean matrix
 * (Byte mode, EC Level L, Versions 1-6) with zero external dependencies.
 */
export function buildInviteQrMatrix(payloadText) {
  const bytes = Array.from(new TextEncoder().encode(String(payloadText || "")));
  let ver = 1;
  while (ver < QR_VER_L.length - 1 && bytes.length + 2 > QR_VER_L[ver].dataBytes) ver++;
  const spec = QR_VER_L[ver];
  const size = spec.size;
  const maxBytes = spec.dataBytes;
  const clipped = bytes.slice(0, maxBytes - 2);

  // Bit stream: 0100 (Byte mode) + 8-bit length + payload bytes + terminator + pad bytes
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(clipped.length, 8);
  for (const b of clipped) pushBits(b, 8);
  for (let i = 0; i < 4 && bits.length < maxBytes * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  let padToggle = 0;
  while (bits.length < maxBytes * 8) {
    pushBits(padToggle ? 0x11 : 0xec, 8);
    padToggle ^= 1;
  }

  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i + b];
    dataCodewords.push(val);
  }

  // Interleave blocks (Version 6 Level L has 2 blocks of 68 data + 18 EC; v1-5 have 1 block)
  const blockCount = spec.blocks || 1;
  const perBlock = Math.floor(dataCodewords.length / blockCount);
  const dBlocks = [];
  const eBlocks = [];
  for (let b = 0; b < blockCount; b++) {
    const slice = dataCodewords.slice(b * perBlock, (b + 1) * perBlock);
    dBlocks.push(slice);
    eBlocks.push(rsRemainder(slice, spec.ecBytes));
  }
  const codewords = [];
  for (let i = 0; i < perBlock; i++) for (let b = 0; b < blockCount; b++) codewords.push(dBlocks[b][i]);
  for (let i = 0; i < spec.ecBytes; i++) for (let b = 0; b < blockCount; b++) codewords.push(eBlocks[b][i]);

  const grid = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array(size).fill(false));
  const setFixed = (r, c, v) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = Boolean(v);
      fixed[r][c] = true;
    }
  };

  const paintFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const on = inside && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFixed(r0 + r, c0 + c, on);
      }
    }
  };
  paintFinder(0, 0);
  paintFinder(0, size - 7);
  paintFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }
  setFixed(size - 8, 8, true); // Dark module

  if (spec.align.length >= 2) {
    const pos = spec.align[1];
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        setFixed(pos + r, pos + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      fixed[8][i] = true;
      fixed[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    fixed[8][size - 1 - i] = true;
    fixed[size - 1 - i][8] = true;
  }

  // Place data bits in standard upward/downward zigzag
  const allBits = [];
  for (const cw of codewords) for (let b = 7; b >= 0; b--) allBits.push((cw >> b) & 1);

  let bitIdx = 0;
  let up = true;
  for (let c = size - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const col = c - dc;
        if (!fixed[r][col]) {
          const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          const masked = ((r + col) % 2 === 0) ? (bit ^ 1) : bit; // Mask pattern 0: (r + c) % 2 == 0
          grid[r][col] = masked === 1;
        }
      }
    }
    up = !up;
  }

  // Format bits for Level L (01) + Mask 0 (000) -> 15-bit BCH(15,5) masked with 101010000010010 = 0x77c4 (111011111000100)
  const fmt = 0x77c4;
  for (let i = 0; i < 6; i++) {
    const bit = ((fmt >> (14 - i)) & 1) === 1;
    grid[8][i] = bit;
    grid[size - 1 - i][8] = bit;
  }
  const b6 = ((fmt >> 8) & 1) === 1;
  const b7 = ((fmt >> 7) & 1) === 1;
  const b8 = ((fmt >> 6) & 1) === 1;
  grid[8][7] = b6;
  grid[size - 7][8] = b6;
  grid[8][8] = b7;
  grid[8][size - 8] = b7;
  grid[7][8] = b8;
  grid[8][size - 7] = b8;
  for (let i = 9; i < 15; i++) {
    const bit = ((fmt >> (14 - i)) & 1) === 1;
    grid[14 - i][8] = bit;
    grid[8][size - 15 + i] = bit;
  }

  return grid;
}
