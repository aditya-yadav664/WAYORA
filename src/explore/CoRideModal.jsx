import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Copy, LogOut, QrCode, ShieldCheck, Users, X } from "lucide-react";
import {
  buildInviteQrMatrix,
  createCoRideSession,
  joinCoRideSession,
  leaveCoRideSession,
  loadCoRideSessionState,
  markCoRideArrived,
} from "./coRide";

export function CoRideModal({
  open,
  onClose,
  user,
  onLogin,
  displayName = "Commuter",
  destinationLabel = "",
  vehiclePlate = "",
}) {
  const [tab, setTab] = useState("create"); // create | join | active
  const [title, setTitle] = useState("Shared Auto / Cab");
  const [destInput, setDestInput] = useState(destinationLabel || "");
  const [shareDest, setShareDest] = useState(false);
  const [shareLoc, setShareLoc] = useState(false);

  const [joinSessionId, setJoinSessionId] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [consentChecked, setConsentChecked] = useState(false);

  const [activeSession, setActiveSession] = useState(null);
  const [inviteCode, setInviteCode] = useState("");
  const [peers, setPeers] = useState([]);
  const [events, setEvents] = useState([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (destinationLabel && !destInput) setDestInput(destinationLabel);
  }, [destinationLabel, destInput]);

  useEffect(() => {
    if (!open || !activeSession?.id) return;
    let alive = true;
    const poll = async () => {
      const next = await loadCoRideSessionState(activeSession.id, user?.id || "").catch(() => null);
      if (alive && next) {
        if (next.session) setActiveSession(next.session);
        setPeers(next.peers || []);
        setEvents(next.events || []);
      }
    };
    void poll();
    const id = setInterval(poll, 8000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [open, activeSession?.id, user?.id]);

  const inviteUrl = useMemo(() => {
    if (!activeSession?.id || !inviteCode) return "";
    const base = typeof window !== "undefined" ? window.location.origin : "https://wayora.ai.studio";
    return `${base}/safety?coride=${activeSession.id}&code=${inviteCode}`;
  }, [activeSession?.id, inviteCode]);

  const qrMatrix = useMemo(
    () => (inviteUrl ? buildInviteQrMatrix(inviteUrl) : null),
    [inviteUrl],
  );

  if (!open) return null;

  async function handleCreate(e) {
    e.preventDefault();
    if (!user?.id) {
      onLogin?.();
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      const res = await createCoRideSession({
        userId: user.id,
        displayName,
        title,
        vehiclePlate,
        destinationLabel: destInput || "My destination",
        shareDestination: shareDest,
        shareLiveLocation: shareLoc,
      });
      setActiveSession(res.session);
      setInviteCode(res.inviteCode);
      setTab("active");
      setStatus("Shared Co-Ride created. Your private Guardian remains separate and private.");
    } catch (err) {
      setStatus(err?.message || "Failed to create Co-Ride session.");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin(e) {
    e.preventDefault();
    if (!user?.id) {
      onLogin?.();
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      const sess = await joinCoRideSession({
        userId: user.id,
        sessionId: joinSessionId,
        inviteCode: joinCode,
        displayName,
        destinationLabel: destInput || "My destination",
        consent: consentChecked,
        shareDestination: shareDest,
        shareLiveLocation: shareLoc,
      });
      setActiveSession(sess);
      setTab("active");
      setStatus("Joined shared ride with your independent journey tracking intact.");
    } catch (err) {
      setStatus(err?.message || "Could not join shared ride.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <div
        className="profile-editor-glass"
        role="dialog"
        aria-modal={true}
        aria-label="Co-Ride Protection"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-editor-heading">
          <div>
            <span className="profile-editor-eyebrow">CO-RIDE PROTECTION · PRIVACY FIRST</span>
            <h2>Shared Auto / Cab Safety</h2>
            <p>
              Keep your own private Guardian &amp; arrival tracking while travelling together. Your
              destination and live pin stay hidden from co-riders unless you opt in.
            </p>
          </div>
          <button type="button" className="profile-editor-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="intel-window-pills" style={{ marginBottom: 14 }}>
          <button type="button" className={tab === "create" ? "active" : ""} onClick={() => setTab("create")}>
            Create Shared Ride
          </button>
          <button type="button" className={tab === "join" ? "active" : ""} onClick={() => setTab("join")}>
            Join via Invite / QR
          </button>
          {activeSession && (
            <button type="button" className={tab === "active" ? "active" : ""} onClick={() => setTab("active")}>
              Active Session ({peers.length})
            </button>
          )}
        </div>

        {tab === "create" && (
          <form onSubmit={handleCreate} style={{ display: "grid", gap: 12 }}>
            <div className="profile-editor-fields">
              <label>
                Shared Ride Label
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label>
                Your Private Destination
                <input
                  type="text"
                  placeholder="e.g. Indiranagar 12th Main"
                  value={destInput}
                  onChange={(e) => setDestInput(e.target.value)}
                />
              </label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
              <input type="checkbox" checked={shareDest} onChange={(e) => setShareDest(e.target.checked)} />
              Allow co-riders to see my destination (optional; off by default)
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
              <input type="checkbox" checked={shareLoc} onChange={(e) => setShareLoc(e.target.checked)} />
              Allow co-riders to view my live journey status link
            </label>
            <div className="profile-editor-actions">
              <button type="submit" className="profile-editor-save" disabled={busy}>
                <QrCode size={14} /> {busy ? "Creating…" : "Create & Generate Short-Lived QR"}
              </button>
            </div>
          </form>
        )}

        {tab === "join" && (
          <form onSubmit={handleJoin} style={{ display: "grid", gap: 12 }}>
            <div className="profile-editor-fields">
              <label>
                Session ID
                <input
                  type="text"
                  placeholder="Paste shared session UUID"
                  value={joinSessionId}
                  onChange={(e) => setJoinSessionId(e.target.value)}
                  required
                />
              </label>
              <label>
                20-Minute Invite Code
                <input
                  type="text"
                  placeholder="6-char code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  required
                />
              </label>
            </div>
            <div className="profile-editor-fields" style={{ gridTemplateColumns: "1fr" }}>
              <label>
                Your Private Destination
                <input
                  type="text"
                  placeholder="Kept private unless you opt in"
                  value={destInput}
                  onChange={(e) => setDestInput(e.target.value)}
                />
              </label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#c5f36a" }}>
              <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} />
              I explicitly consent to join this temporary Co-Ride session (my Guardian remains private).
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
              <input type="checkbox" checked={shareDest} onChange={(e) => setShareDest(e.target.checked)} />
              Share my destination with co-riders
            </label>
            <div className="profile-editor-actions">
              <button type="submit" className="profile-editor-save" disabled={busy || !consentChecked}>
                <Users size={14} /> {busy ? "Joining…" : "Join Co-Ride Session"}
              </button>
            </div>
          </form>
        )}

        {tab === "active" && activeSession && (
          <div style={{ display: "grid", gap: 12 }}>
            {inviteCode && qrMatrix && (
              <div style={{ display: "flex", gap: 14, alignItems: "center", padding: 12, borderRadius: 12, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)" }}>
                <svg viewBox="0 0 21 21" width="76" height="76" style={{ background: "#fff", padding: 4, borderRadius: 6, flexShrink: 0 }} role="img" aria-label="Co-ride invite QR code">
                  {qrMatrix.flatMap((row, r) =>
                    row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#091014" /> : null)),
                  )}
                </svg>
                <div style={{ fontSize: 11.5, display: "grid", gap: 4 }}>
                  <strong>Invite Code (20-min expiry): <code>{inviteCode}</code></strong>
                  <small style={{ color: "#93a7a0", wordBreak: "break-all" }}>Session: {activeSession.id}</small>
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    style={{ width: "fit-content", minHeight: 30, padding: "4px 10px" }}
                    onClick={() => {
                      navigator.clipboard?.writeText(`${activeSession.id} · Code: ${inviteCode}`);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                  >
                    <Copy size={12} /> {copied ? "Copied!" : "Copy invite details"}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "grid", gap: 6 }}>
              <small className="intel-kicker">Participants ({peers.length}) — Private Guardians stay separate</small>
              {peers.map((p) => (
                <div
                  key={p.id || p.userId}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "8px 10px",
                    borderRadius: 10,
                    background: p.isSelf ? "rgba(197,243,106,0.08)" : "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>{p.displayName} {p.isSelf ? "(You)" : ""}</strong>
                    <div style={{ fontSize: 11, color: "#93a7a0" }}>{p.destinationLabel}</div>
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: p.arrivalStatus === "arrived" ? "#c5f36a" : "#7dd3fc" }}>
                    {p.arrivalStatus === "arrived" ? "Arrived ✓" : "En route"}
                  </span>
                </div>
              ))}
            </div>

            <div className="profile-editor-actions" style={{ justifyContent: "space-between" }}>
              <button
                type="button"
                className="profile-editor-cancel"
                onClick={async () => {
                  await leaveCoRideSession(activeSession.id).catch(() => {});
                  setActiveSession(null);
                  setStatus("You left the Co-Ride session; your peer sharing stopped immediately.");
                  setTab("create");
                }}
              >
                <LogOut size={13} /> Leave Session
              </button>
              <button
                type="button"
                className="profile-editor-save"
                onClick={async () => {
                  await markCoRideArrived(activeSession.id).catch(() => {});
                  setStatus("Marked your journey as arrived! Other passengers remain tracked.");
                }}
              >
                <CheckCircle2 size={14} /> Mark My Arrival
              </button>
            </div>
          </div>
        )}

        {status && <p className="profile-editor-message">{status}</p>}
      </div>
    </div>
  );
}
