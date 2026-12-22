import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, CheckCircle2, Copy, LogOut, QrCode, Radio, Star, Users, X } from "lucide-react";
import {
  buildInviteQrMatrix,
  createCoRideSession,
  joinCoRideSession,
  leaveCoRideSession,
  loadCoRideSessionState,
  markCoRideArrived,
  subscribePlateCoRidePairing,
} from "./coRide";
import { getOrCreateSafetySessionId } from "./liveTracking";
import { fetchPlateDriverReviews, normalizePlate } from "./vehicleVerification";

function buildPeerTrackUrl(peer) {
  if (!peer?.sharedJourneyId) return "";
  const base = typeof window !== "undefined" ? window.location.origin : "https://wayora.ai.studio";
  const params = new URLSearchParams({
    sid: peer.sharedJourneyId,
    name: String(peer.displayName || "Co-Rider").slice(0, 60),
  });
  if (peer.shareDestination && peer.destinationLabel) {
    params.set("dest", String(peer.destinationLabel).slice(0, 80));
  }
  return `${base}/track?${params.toString()}`;
}

export function CoRideModal({
  open,
  onClose,
  user,
  onLogin,
  displayName = "Commuter",
  destinationLabel = "",
  vehiclePlate = "",
}) {
  const [tab, setTab] = useState(vehiclePlate ? "plate" : "create"); // plate | create | join | active
  const [title, setTitle] = useState("Shared Auto / Cab");
  const [plateInput, setPlateInput] = useState(vehiclePlate || "");
  const [destInput, setDestInput] = useState(destinationLabel || "");
  const [shareDest, setShareDest] = useState(false);
  const [shareLoc, setShareLoc] = useState(true);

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

  // Same-numberplate automatic live pairing
  const [pairingActive, setPairingActive] = useState(Boolean(vehiclePlate));
  const [platePeers, setPlatePeers] = useState([]);
  const [myArrivalStatus, setMyArrivalStatus] = useState("en_route");
  const [plateReviews, setPlateReviews] = useState(null);
  const pairingRef = useRef(null);

  const normPlate = normalizePlate(plateInput);

  useEffect(() => {
    if (destinationLabel && !destInput) setDestInput(destinationLabel);
  }, [destinationLabel, destInput]);

  useEffect(() => {
    if (vehiclePlate) {
      setPlateInput(vehiclePlate.toUpperCase());
      if (open) {
        setTab("plate");
        setPairingActive(true);
      }
    }
  }, [vehiclePlate, open]);

  useEffect(() => {
    if (!open || normPlate.length < 4) {
      setPlateReviews(null);
      return undefined;
    }
    let alive = true;
    fetchPlateDriverReviews(normPlate)
      .then((res) => {
        if (alive) setPlateReviews(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, normPlate]);

  useEffect(() => {
    if (!open || !pairingActive || normPlate.length < 4) {
      pairingRef.current?.leave?.();
      pairingRef.current = null;
      if (!pairingActive) setPlatePeers([]);
      return undefined;
    }
    const handle = subscribePlateCoRidePairing({
      plate: normPlate,
      userId: user?.id || "",
      displayName,
      destinationLabel: destInput || "My destination",
      journeyId: user?.id ? getOrCreateSafetySessionId(user.id) : "",
      shareDestination: shareDest,
      shareLiveLocation: shareLoc,
      arrivalStatus: myArrivalStatus,
      onPeersChange: (list) => setPlatePeers(list),
    });
    pairingRef.current = handle;
    return () => {
      handle.leave();
      if (pairingRef.current === handle) pairingRef.current = null;
    };
  }, [open, pairingActive, normPlate, user?.id, displayName]);

  useEffect(() => {
    pairingRef.current?.update?.({
      destinationLabel: destInput || "My destination",
      shareDestination: shareDest,
      shareLiveLocation: shareLoc,
      arrivalStatus: myArrivalStatus,
    });
  }, [destInput, shareDest, shareLoc, myArrivalStatus]);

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
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void poll();
    }, 8000);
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
        vehiclePlate: plateInput.trim().toUpperCase(),
        destinationLabel: destInput || "My destination",
        shareDestination: shareDest,
        shareLiveLocation: shareLoc,
      });
      setActiveSession(res.session);
      setInviteCode(res.inviteCode);
      if (normPlate.length >= 4) setPairingActive(true);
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
      if (sess?.vehicle_plate) {
        setPlateInput(String(sess.vehicle_plate).toUpperCase());
        setPairingActive(true);
      }
      setTab("active");
      setStatus("Joined shared ride with your independent journey tracking intact.");
    } catch (err) {
      setStatus(err?.message || "Could not join shared ride.");
    } finally {
      setBusy(false);
    }
  }

  function renderPeerCard(p) {
    const trackUrl = buildPeerTrackUrl(p);
    return (
      <div
        key={p.id || p.userId}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          padding: "8px 10px",
          borderRadius: 10,
          background: p.isSelf ? "rgba(197,243,106,0.08)" : "rgba(255,255,255,0.04)",
          border: p.isSelf ? "1px solid rgba(197,243,106,0.28)" : "1px solid rgba(255,255,255,0.08)",
          fontSize: 12,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <strong>{p.displayName} {p.isSelf ? "(You)" : ""}</strong>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: p.arrivalStatus === "arrived" ? "#c5f36a" : "#7dd3fc" }}>
              {p.arrivalStatus === "arrived" ? "Arrived ✓" : "En route"}
            </span>
          </div>
          <div style={{ fontSize: 11, color: "#93a7a0", marginTop: 2 }}>{p.destinationLabel}</div>
        </div>
        {!p.isSelf && trackUrl ? (
          <a
            href={trackUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 9px",
              borderRadius: 8,
              border: "1px solid rgba(125,211,252,0.45)",
              background: "rgba(56,189,248,0.12)",
              color: "#bae6fd",
              textDecoration: "none",
              fontSize: 11,
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            Track Live <ArrowUpRight size={11} />
          </a>
        ) : !p.isSelf ? (
          <span style={{ fontSize: 10.5, color: "#93a7a0", flexShrink: 0 }}>Tracking private</span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <div
        className="profile-editor-glass"
        role="dialog"
        aria-modal={true}
        aria-label="Co-Ride Protection"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="profile-editor-heading">
          <div>
            <span className="profile-editor-eyebrow">CO-RIDE PROTECTION · PRIVACY FIRST</span>
            <h2>Shared Auto / Cab Safety</h2>
            <p>
              Pair automatically with Wayora commuters on the exact same numberplate or via QR invite.
              Destinations &amp; live tracking are shared only when each rider opts in.
            </p>
          </div>
          <button type="button" className="profile-editor-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="intel-window-pills" style={{ marginBottom: 14, flexWrap: "wrap" }}>
          <button type="button" className={tab === "plate" ? "active" : ""} onClick={() => setTab("plate")}>
            <Radio size={12} style={{ marginRight: 4 }} />
            Pair by Plate{platePeers.length > 0 ? ` (${platePeers.length})` : ""}
          </button>
          <button type="button" className={tab === "create" ? "active" : ""} onClick={() => setTab("create")}>
            Create Shared Ride
          </button>
          <button type="button" className={tab === "join" ? "active" : ""} onClick={() => setTab("join")}>
            Join via Invite / QR
          </button>
          {activeSession && (
            <button type="button" className={tab === "active" ? "active" : ""} onClick={() => setTab("active")}>
              QR Session ({peers.length})
            </button>
          )}
        </div>

        {tab === "plate" && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="profile-editor-fields">
              <label>
                Vehicle Numberplate
                <input
                  type="text"
                  placeholder="e.g. KA 03 AB 4567"
                  value={plateInput}
                  onChange={(e) => {
                    setPlateInput(e.target.value.toUpperCase());
                    setPairingActive(false);
                  }}
                />
              </label>
              <label>
                Your Private Destination
                <input
                  type="text"
                  placeholder="Kept private unless opted in"
                  value={destInput}
                  onChange={(e) => setDestInput(e.target.value)}
                />
              </label>
            </div>

            {plateReviews?.totalCount > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 10, background: plateReviews.hasSafetyWarning ? "rgba(239,68,68,0.14)" : "rgba(197,243,106,0.08)", border: plateReviews.hasSafetyWarning ? "1px solid rgba(239,68,68,0.4)" : "1px solid rgba(197,243,106,0.24)", fontSize: 11.5 }}>
                <Star size={13} color="#facc15" fill="#facc15" />
                <span>
                  Community rating for <strong>{normPlate}</strong>:{" "}
                  <strong>{plateReviews.averageRating}/5</strong> ({plateReviews.totalCount}{" "}
                  {plateReviews.totalCount === 1 ? "review" : "reviews"})
                  {plateReviews.hasSafetyWarning ? " · Safety/fare warning flagged" : ""}
                </span>
              </div>
            )}

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
              <input type="checkbox" checked={shareDest} onChange={(e) => setShareDest(e.target.checked)} />
              Allow paired co-riders to see my destination
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
              <input type="checkbox" checked={shareLoc} onChange={(e) => setShareLoc(e.target.checked)} />
              Allow paired co-riders to open my live tracking map
            </label>

            <div className="profile-editor-actions" style={{ justifyContent: "space-between" }}>
              {pairingActive ? (
                <>
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    onClick={() => {
                      setPairingActive(false);
                      setStatus("Stopped plate pairing.");
                    }}
                  >
                    <LogOut size={13} /> Leave Plate Pairing
                  </button>
                  <button
                    type="button"
                    className="profile-editor-save"
                    onClick={() => {
                      const next = myArrivalStatus === "arrived" ? "en_route" : "arrived";
                      setMyArrivalStatus(next);
                      setStatus(next === "arrived" ? "Marked arrived for paired co-riders." : "Status set back to en route.");
                    }}
                  >
                    <CheckCircle2 size={14} /> {myArrivalStatus === "arrived" ? "Mark En Route" : "Mark My Arrival"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="profile-editor-save"
                  disabled={normPlate.length < 4}
                  onClick={() => {
                    if (!user?.id) {
                      onLogin?.();
                      return;
                    }
                    setPairingActive(true);
                    setStatus(`Auto-pairing with Wayora riders on ${normPlate}…`);
                  }}
                >
                  <Users size={14} /> Pair with Riders on {normPlate || "Plate"}
                </button>
              )}
            </div>

            {pairingActive && (
              <div style={{ display: "grid", gap: 6 }}>
                <small className="intel-kicker">
                  Paired Riders on {normPlate} ({platePeers.length})
                </small>
                {platePeers.map(renderPeerCard)}
              </div>
            )}
          </div>
        )}

        {tab === "create" && (
          <form onSubmit={handleCreate} style={{ display: "grid", gap: 12 }}>
            <div className="profile-editor-fields">
              <label>
                Shared Ride Label
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label>
                Vehicle Numberplate (auto-pairs riders)
                <input
                  type="text"
                  placeholder="e.g. KA 03 AB 4567"
                  value={plateInput}
                  onChange={(e) => setPlateInput(e.target.value.toUpperCase())}
                />
              </label>
            </div>
            <div className="profile-editor-fields" style={{ gridTemplateColumns: "1fr" }}>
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
              Allow co-riders to view my live journey tracking link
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
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
              <input type="checkbox" checked={shareLoc} onChange={(e) => setShareLoc(e.target.checked)} />
              Allow co-riders to open my live tracking link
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
              {peers.map(renderPeerCard)}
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
