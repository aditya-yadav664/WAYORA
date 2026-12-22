import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Battery,
  BatteryCharging,
  Laptop,
  LocateFixed,
  Power,
  Radio,
  Smartphone,
} from "lucide-react";
import {
  getLocalDeviceId,
  normalizeOwnerEmail,
  sendRemoteGpsCommand,
  subscribeConnectedDevices,
} from "../lib/connectedDevices";
import { buildLiveTrackUrl } from "../explore/liveTracking";

function formatLastSeen(ts, online) {
  if (online) return "Online now";
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return "Recently seen";
  const diffSec = Math.max(0, Math.round((Date.now() - num) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function ConnectedDevicesSection({
  ownerEmail,
  compact = false,
  darkSurface = false,
  onSelectSession,
}) {
  const email = normalizeOwnerEmail(ownerEmail);
  const myDeviceId = useMemo(() => getLocalDeviceId(), []);
  const [devices, setDevices] = useState([]);
  const [busyId, setBusyId] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (!email) {
      setDevices([]);
      return undefined;
    }
    return subscribeConnectedDevices({
      ownerEmail: email,
      onDevicesChange: setDevices,
    });
  }, [email]);

  if (!email) return null;

  const surfaceStyle = darkSurface
    ? {
        border: "1px solid rgba(148, 163, 184, 0.24)",
        background: "rgba(15, 23, 32, 0.72)",
        color: "#e2e8f0",
      }
    : {
        border: "1px solid var(--w-border)",
        background: "var(--w-surface-inset)",
      };

  async function handleCommand(device, action) {
    if (busyId) return;
    setBusyId(device.deviceId);
    setFeedback("");
    try {
      const res = await sendRemoteGpsCommand({
        ownerEmail: email,
        targetDeviceId: device.deviceId,
        action,
        sessionId: device.activeSid || undefined,
      });
      if (res?.ok) {
        setFeedback(
          action === "start_gps"
            ? `Sent "Turn on Live GPS" to ${device.label}. Waiting for GPS fix…`
            : `Sent "Stop remote GPS" to ${device.label}.`,
        );
      } else {
        setFeedback(res?.error || "Could not reach device right now.");
      }
    } finally {
      setBusyId("");
    }
  }

  return (
    <div
      style={{
        display: "grid",
        gap: compact ? 8 : 10,
        padding: compact ? "10px" : "12px 14px",
        borderRadius: 12,
        marginBottom: compact ? 8 : 12,
        fontSize: compact ? 11.5 : 12.5,
        ...surfaceStyle,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: compact ? 12 : 13 }}>
          <Radio size={13} color="#22c55e" />
          Connected Devices
        </strong>
        <span style={{ fontSize: 11, opacity: 0.72 }}>
          {devices.filter((d) => d.online).length} online
        </span>
      </div>

      {!compact && (
        <p style={{ margin: 0, fontSize: 11.5, opacity: 0.76, lineHeight: 1.4 }}>
          Devices signed in with <strong>{email}</strong>. Remotely turn on Live GPS on another
          device even if nothing is currently being shared.
        </p>
      )}

      {devices.length === 0 ? (
        <p style={{ margin: 0, fontSize: 11.5, opacity: 0.72 }}>
          No other devices detected yet. Open Wayora on your phone or another browser signed in with{" "}
          <strong>{email}</strong>.
        </p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {devices.map((d) => {
            const isSelf = d.deviceId === myDeviceId;
            const liveUrl = d.activeSid
              ? (() => {
                  const base = buildLiveTrackUrl({
                    sessionId: d.activeSid,
                    travelerName: d.travelerName || "Wayora Device",
                    coords: d.lastCoords || null,
                  });
                  const sep = base.includes("?") ? "&" : "?";
                  return `${base}${sep}owner=${encodeURIComponent(email)}${
                    Number.isFinite(Number(d.batteryPct)) ? `&bat=${Math.round(Number(d.batteryPct))}` : ""
                  }${d.isCharging ? "&chg=1" : ""}`;
                })()
              : "";

            return (
              <div
                key={d.deviceId}
                style={{
                  display: "grid",
                  gap: 6,
                  padding: "8px 10px",
                  borderRadius: 10,
                  border: d.gpsActive
                    ? "1px solid rgba(34, 197, 94, 0.45)"
                    : darkSurface
                      ? "1px solid rgba(148, 163, 184, 0.18)"
                      : "1px solid var(--w-border)",
                  background: darkSurface
                    ? "rgba(9, 14, 20, 0.55)"
                    : "rgba(255, 255, 255, 0.03)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                    {d.isNative || d.platform === "Android" || d.platform === "iOS" ? (
                      <Smartphone size={14} style={{ flexShrink: 0, opacity: 0.85 }} />
                    ) : (
                      <Laptop size={14} style={{ flexShrink: 0, opacity: 0.85 }} />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span>{d.label || "Wayora Device"}</span>
                        {isSelf && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 999, background: "rgba(148, 163, 184, 0.2)" }}>
                            This device
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 10.5, opacity: 0.72, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ color: d.online ? "#4ade80" : undefined }}>
                          ● {formatLastSeen(d.lastSeenAt, d.online)}
                        </span>
                        <span>·</span>
                        <span style={{ color: d.gpsActive ? "#86efac" : undefined, fontWeight: d.gpsActive ? 600 : 400 }}>
                          {d.gpsActive ? "GPS Active" : "GPS Standby"}
                        </span>
                        {Number.isFinite(Number(d.batteryPct)) && (
                          <>
                            <span>·</span>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                              {d.isCharging ? <BatteryCharging size={11} /> : <Battery size={11} />}
                              {Math.round(Number(d.batteryPct))}%
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {!isSelf && (
                      <button
                        type="button"
                        disabled={busyId === d.deviceId}
                        onClick={() => handleCommand(d, "start_gps")}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "5px 9px",
                          borderRadius: 8,
                          border: "1px solid rgba(34, 197, 94, 0.48)",
                          background: "rgba(34, 197, 94, 0.16)",
                          color: "#86efac",
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: busyId === d.deviceId ? "wait" : "pointer",
                        }}
                        title="Activate live GPS sharing on this device even if nothing is being shared"
                      >
                        <LocateFixed size={12} />
                        {busyId === d.deviceId ? "Sending…" : d.gpsActive ? "Ping GPS" : "Turn on Live GPS"}
                      </button>
                    )}
                    {!isSelf && d.remoteGpsActive && (
                      <button
                        type="button"
                        disabled={busyId === d.deviceId}
                        onClick={() => handleCommand(d, "stop_gps")}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "5px 8px",
                          borderRadius: 8,
                          border: "1px solid rgba(239, 68, 68, 0.4)",
                          background: "rgba(239, 68, 68, 0.12)",
                          color: "#fca5a5",
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                        title="Stop ad-hoc remote GPS session"
                      >
                        <Power size={11} /> Stop
                      </button>
                    )}
                    {liveUrl && (
                      onSelectSession ? (
                        <button
                          type="button"
                          onClick={() => onSelectSession(d)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            padding: "5px 8px",
                            borderRadius: 8,
                            border: darkSurface ? "1px solid rgba(148,163,184,0.3)" : "1px solid var(--w-border)",
                            background: "transparent",
                            color: "inherit",
                            fontSize: 11,
                            cursor: "pointer",
                          }}
                        >
                          View Map <ArrowUpRight size={11} />
                        </button>
                      ) : (
                        <a
                          href={liveUrl}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            padding: "5px 8px",
                            borderRadius: 8,
                            border: "1px solid var(--w-border)",
                            color: "inherit",
                            textDecoration: "none",
                            fontSize: 11,
                          }}
                        >
                          Live Map <ArrowUpRight size={11} />
                        </a>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {feedback && (
        <p style={{ margin: 0, fontSize: 11, color: "#86efac" }} aria-live="polite">
          {feedback}
        </p>
      )}

      <p style={{ margin: 0, fontSize: 10.5, opacity: 0.65, lineHeight: 1.35 }}>
        Note: Open web tabs respond immediately. Android responds in the background while its safety
        service runs; waking a completely force-stopped/killed app requires FCM push notifications.
      </p>
    </div>
  );
}
