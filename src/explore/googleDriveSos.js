const TOKEN_STORAGE_KEY = "wayora_google_provider_token_v1";
const DRIVE_GRANTED_KEY = "wayora_google_drive_granted_v1";
export const DRIVE_AUTH_PENDING_KEY = "wayora_drive_auth_pending_v1";
export const GOOGLE_DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export function cacheGoogleProviderToken(session) {
  if (!session?.provider_token || typeof localStorage === "undefined") return null;
  const expiresInSec = Number(session.expires_in) || 3500;
  const record = {
    token: session.provider_token,
    expiresAt: Date.now() + Math.max(300, expiresInSec - 60) * 1000,
    email: session.user?.email || "",
  };
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(record));
  } catch {
    /* ignore storage errors */
  }
  return record;
}

export function getCachedGoogleProviderToken() {
  if (typeof localStorage === "undefined") return "";
  try {
    const parsed = JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || "null");
    if (!parsed?.token || !parsed?.expiresAt) return "";
    if (Date.now() > Number(parsed.expiresAt)) return "";
    return String(parsed.token);
  } catch {
    return "";
  }
}

export function markGoogleDriveGranted(granted) {
  if (typeof localStorage === "undefined") return;
  try {
    if (granted) localStorage.setItem(DRIVE_GRANTED_KEY, "1");
    else localStorage.removeItem(DRIVE_GRANTED_KEY);
  } catch {
    /* ignore */
  }
}

export function isGoogleDriveMarkedGranted() {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(DRIVE_GRANTED_KEY) === "1" && Boolean(getCachedGoogleProviderToken());
  } catch {
    return false;
  }
}

export async function verifyGoogleDriveTokenScope(accessToken) {
  if (!accessToken) return false;
  try {
    const res = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
    );
    if (!res.ok) return false;
    const info = await res.json();
    const scopes = String(info?.scope || "");
    const ok =
      scopes.includes("https://www.googleapis.com/auth/drive.file") ||
      scopes.includes("https://www.googleapis.com/auth/drive");
    if (ok) markGoogleDriveGranted(true);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Requests incremental Google Drive permission using the same Supabase Google Auth.
 * Never called during initial login; only triggered when the user or Guardian
 * explicitly enables SOS Google Drive recording.
 */
export async function requestGoogleDrivePermission(supabase, returnPath) {
  if (!supabase) throw new Error("Google sign-in is unavailable right now.");
  const targetPath =
    returnPath ||
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/explore");
  try {
    localStorage.setItem(
      DRIVE_AUTH_PENDING_KEY,
      JSON.stringify({ returnPath: targetPath, ts: Date.now() }),
    );
  } catch {
    /* ignore */
  }
  const nativeBridge = typeof window !== "undefined" ? window.WayoraNative : null;
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}${targetPath}` : undefined;
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      scopes: GOOGLE_DRIVE_FILE_SCOPE,
      queryParams: {
        include_granted_scopes: "true",
        prompt: "consent",
      },
      ...(nativeBridge ? { skipBrowserRedirect: true } : {}),
    },
  });
  if (error) throw error;
  if (nativeBridge && data?.url && typeof nativeBridge.startNativeGoogleSignIn === "function") {
    nativeBridge.startNativeGoogleSignIn(data.url);
  }
  return true;
}

async function ensureWayoraSosFolder(accessToken) {
  const q = encodeURIComponent(
    "name='WAYORA SOS Recordings' and mimeType='application/vnd.google-apps.folder' and trashed=false",
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!searchRes.ok) {
    throw new Error(`Google Drive folder check failed (${searchRes.status}).`);
  }
  const found = await searchRes.json();
  if (found?.files?.[0]?.id) return found.files[0].id;

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: "WAYORA SOS Recordings",
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Could not create WAYORA SOS Recordings folder (${createRes.status}).`);
  }
  const created = await createRes.json();
  return created.id;
}

async function uploadBlobToGoogleDrive({ accessToken, folderId, fileName, mimeType, blob }) {
  const boundary = `wayora_sos_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: folderId ? [folderId] : undefined,
    mimeType,
  });
  const head =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = new Blob([head, blob, tail], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body,
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Google Drive upload failed (${res.status}): ${errText.slice(0, 120)}`);
  }
  return res.json();
}

export class SosDriveRecorder {
  constructor() {
    this.recorder = null;
    this.chunks = [];
    this.gpsTrack = [];
    this.drawTimer = null;
    this.gpsTimer = null;
    this.audioCtx = null;
    this.canvas = null;
    this.startedAt = 0;
    this.active = false;
    this.cachedRelaySrc = "";
    this.cachedRelayImg = null;
  }

  start({
    getVideoElement,
    getRelayFrameUrl,
    getMediaStream,
    getLocationSnapshot,
    sessionId = "sos",
    role = "traveler",
  }) {
    if (this.active) return;
    if (typeof MediaRecorder === "undefined") {
      throw new Error("MediaRecorder is not supported on this browser.");
    }
    this.active = true;
    this.chunks = [];
    this.gpsTrack = [];
    this.startedAt = Date.now();

    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");

    const drawFrame = () => {
      if (!this.active || !ctx) return;
      ctx.fillStyle = "#081013";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const videoEl = getVideoElement?.();
      const relaySrc = getRelayFrameUrl?.();
      let drewVisual = false;

      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        try {
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height - 54);
          drewVisual = true;
        } catch {
          /* ignore */
        }
      } else if (relaySrc) {
        if (relaySrc !== this.cachedRelaySrc) {
          this.cachedRelaySrc = relaySrc;
          const img = new Image();
          img.onload = () => {
            this.cachedRelayImg = img;
          };
          img.src = relaySrc;
        }
        if (this.cachedRelayImg) {
          try {
            ctx.drawImage(this.cachedRelayImg, 0, 0, canvas.width, canvas.height - 54);
            drewVisual = true;
          } catch {
            /* ignore */
          }
        }
      }

      if (!drewVisual) {
        ctx.fillStyle = "#102124";
        ctx.fillRect(24, 24, canvas.width - 48, canvas.height - 96);
        ctx.fillStyle = "#c5f36a";
        ctx.font = "bold 18px system-ui, sans-serif";
        ctx.fillText("WAYORA SOS LIVE RECORDING", 44, 180);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "14px system-ui, sans-serif";
        ctx.fillText("Audio & GPS location stream active (camera off or relay standby)", 44, 212);
      }

      const loc = getLocationSnapshot?.();
      const coords = loc?.coords;
      const acc = loc?.accuracy ? `±${Math.round(loc.accuracy)}m` : "";
      const istTime = new Date().toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour12: true,
      });

      ctx.fillStyle = "rgba(8, 14, 16, 0.92)";
      ctx.fillRect(0, canvas.height - 54, canvas.width, 54);
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.arc(20, canvas.height - 27, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 13px monospace";
      ctx.fillText(
        `REC · ${role.toUpperCase()} · ${sessionId.slice(0, 14)} · ${istTime} IST`,
        34,
        canvas.height - 32,
      );
      ctx.fillStyle = "#c5f36a";
      ctx.font = "12px monospace";
      ctx.fillText(
        coords
          ? `GPS: ${Number(coords[1]).toFixed(6)}, ${Number(coords[0]).toFixed(6)} ${acc}`
          : "GPS: Waiting for fix…",
        34,
        canvas.height - 13,
      );
    };

    drawFrame();
    this.drawTimer = window.setInterval(drawFrame, 85);

    const recordGpsPoint = () => {
      if (!this.active) return;
      const loc = getLocationSnapshot?.();
      if (loc?.coords) {
        this.gpsTrack.push({
          ts: new Date().toISOString(),
          lng: loc.coords[0],
          lat: loc.coords[1],
          accuracy: loc.accuracy ?? null,
          source: loc.source || role,
        });
      }
    };
    recordGpsPoint();
    this.gpsTimer = window.setInterval(recordGpsPoint, 2000);

    const canvasStream = canvas.captureStream(12);
    const tracks = [...canvasStream.getVideoTracks()];
    const srcStream = getMediaStream?.();
    if (srcStream && srcStream.getAudioTracks().length > 0) {
      srcStream.getAudioTracks().forEach((t) => {
        try {
          tracks.push(t.clone());
        } catch {
          tracks.push(t);
        }
      });
    }
    const combined = new MediaStream(tracks);
    const mimeType = ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp8", "video/webm"].find(
      (m) => MediaRecorder.isTypeSupported(m),
    );
    this.recorder = new MediaRecorder(combined, mimeType ? { mimeType } : undefined);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start(1000);
  }

  async stopAndUpload({ accessToken, sessionId = "sos", role = "traveler" }) {
    if (!this.active) return null;
    this.active = false;
    if (this.drawTimer) clearInterval(this.drawTimer);
    if (this.gpsTimer) clearInterval(this.gpsTimer);
    this.drawTimer = null;
    this.gpsTimer = null;

    const blob = await new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === "inactive") {
        resolve(new Blob(this.chunks, { type: "video/webm" }));
        return;
      }
      this.recorder.onstop = () => {
        resolve(new Blob(this.chunks, { type: this.recorder?.mimeType || "video/webm" }));
      };
      try {
        this.recorder.stop();
      } catch {
        resolve(new Blob(this.chunks, { type: "video/webm" }));
      }
    });

    try {
      this.recorder?.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }

    const durationSec = Math.max(1, Math.round((Date.now() - this.startedAt) / 1000));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const videoName = `wayora-sos-${role}-${sessionId.slice(0, 12)}-${stamp}.webm`;
    const gpsName = `wayora-sos-${role}-${sessionId.slice(0, 12)}-${stamp}-location.json`;
    const gpsPayload = JSON.stringify(
      {
        sessionId,
        role,
        recordedAt: new Date(this.startedAt).toISOString(),
        durationSec,
        points: this.gpsTrack,
      },
      null,
      2,
    );

    if (!accessToken) {
      return {
        ok: false,
        needsAuth: true,
        blob,
        videoName,
        gpsPayload,
        gpsName,
        durationSec,
        pointsCount: this.gpsTrack.length,
      };
    }

    const folderId = await ensureWayoraSosFolder(accessToken);
    const videoFile = await uploadBlobToGoogleDrive({
      accessToken,
      folderId,
      fileName: videoName,
      mimeType: "video/webm",
      blob,
    });
    const gpsFile = await uploadBlobToGoogleDrive({
      accessToken,
      folderId,
      fileName: gpsName,
      mimeType: "application/json",
      blob: new Blob([gpsPayload], { type: "application/json" }),
    });

    return {
      ok: true,
      videoLink: videoFile.webViewLink || "",
      gpsLink: gpsFile.webViewLink || "",
      videoName,
      sizeBytes: blob.size,
      durationSec,
      pointsCount: this.gpsTrack.length,
    };
  }
}
