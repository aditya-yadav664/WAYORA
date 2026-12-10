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

/**
 * Generates a lightweight deterministic SVG matrix visual representing an invite QR code
 * without external CDN dependencies.
 */
export function buildInviteQrMatrix(payloadText) {
  const size = 21;
  const grid = Array.from({ length: size }, () => Array(size).fill(false));
  const paintFinder = (r0, c0) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const edge = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = edge || inner;
      }
    }
  };
  paintFinder(0, 0);
  paintFinder(0, size - 7);
  paintFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payloadText.length; i++) {
    hash ^= payloadText.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if ((r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8)) continue;
      hash ^= (r * 31 + c * 17) >>> 0;
      hash = Math.imul(hash, 16777619) >>> 0;
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}
