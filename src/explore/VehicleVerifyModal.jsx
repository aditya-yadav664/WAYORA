import React, { useEffect, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, ShieldCheck, Star, Users, X } from "lucide-react";
import {
  PLATE_REVIEW_TAGS,
  extractRegistrationCandidate,
  fetchPlateDriverReviews,
  hasNativeVehicleScanner,
  launchNativeVehicleScanner,
  normalizePlate,
  saveConfirmedVehicleJourney,
  submitPlateDriverReview,
} from "./vehicleVerification";
import { subscribePlateCoRidePairing } from "./coRide";

function formatShortDate(iso) {
  const ms = Date.parse(iso || "");
  if (!Number.isFinite(ms)) return "";
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)}h ago`;
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function VehicleVerifyModal({
  open,
  onClose,
  journeyId,
  userId,
  displayName = "Wayora Commuter",
  coords,
  onConfirmed,
  onOpenCoRide,
}) {
  const [plate, setPlate] = useState("");
  const [rawOcr, setRawOcr] = useState("");
  const [captureStatus, setCaptureStatus] = useState("manual_entry");
  const [preservePhoto, setPreservePhoto] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [shareGuardian, setShareGuardian] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  // Community driver reviews & live same-plate riders
  const [reviewSummary, setReviewSummary] = useState(null);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [samePlatePeers, setSamePlatePeers] = useState([]);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [myRating, setMyRating] = useState(5);
  const [myTags, setMyTags] = useState([]);
  const [myComment, setMyComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewStatus, setReviewStatus] = useState("");

  const plateNorm = normalizePlate(plate);

  useEffect(() => {
    if (!open || plateNorm.length < 4) {
      setReviewSummary(null);
      setSamePlatePeers([]);
      return undefined;
    }
    let alive = true;
    const tid = setTimeout(() => {
      setLoadingReviews(true);
      fetchPlateDriverReviews(plateNorm)
        .then((res) => {
          if (alive) setReviewSummary(res);
        })
        .finally(() => {
          if (alive) setLoadingReviews(false);
        });
    }, 220);

    const pairing = subscribePlateCoRidePairing({
      plate: plateNorm,
      previewOnly: true,
      onPeersChange: (list) => {
        if (alive) setSamePlatePeers(list);
      },
    });

    return () => {
      alive = false;
      clearTimeout(tid);
      pairing.leave();
    };
  }, [open, plateNorm]);

  if (!open) return null;

  async function handleNativeScan() {
    setScanning(true);
    setMessage("");
    try {
      const res = await launchNativeVehicleScanner();
      const raw = res?.rawText || "";
      const candidate = res?.candidatePlate || extractRegistrationCandidate(raw);
      setRawOcr(raw);
      if (candidate) {
        setPlate(candidate);
        setCaptureStatus("captured_ocr");
        setMessage("Detected plate! Review community reports below and confirm before saving.");
      } else {
        setCaptureStatus("ocr_failed");
        setMessage("Could not read a clear registration number — please type or correct it below.");
      }
      if (res?.previewDataUrl) {
        setPhotoPreview(res.previewDataUrl);
      }
    } catch (err) {
      setCaptureStatus("ocr_failed");
      setMessage(err?.message || "Scanner cancelled or unavailable; enter plate manually.");
    } finally {
      setScanning(false);
    }
  }

  function handleWebPhotoSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoPreview(typeof reader.result === "string" ? reader.result : null);
    };
    reader.readAsDataURL(file);
  }

  function toggleTag(tagId) {
    setMyTags((prev) =>
      prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId].slice(0, 6),
    );
  }

  async function handleSubmitReview() {
    if (submittingReview || plateNorm.length < 4) return;
    setSubmittingReview(true);
    setReviewStatus("");
    try {
      await submitPlateDriverReview({
        plate,
        rating: myRating,
        tags: myTags,
        comment: myComment,
        userId,
        displayName,
      });
      const updated = await fetchPlateDriverReviews(plateNorm);
      setReviewSummary(updated);
      setMyComment("");
      setMyTags([]);
      setShowReviewForm(false);
      setReviewStatus("Thanks! Your review is now visible for this numberplate.");
    } catch (err) {
      setReviewStatus(err?.message || "Could not submit review.");
    } finally {
      setSubmittingReview(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setMessage("");
    try {
      const saved = await saveConfirmedVehicleJourney({
        userId,
        journeyId,
        confirmedRegistration: plate,
        rawOcrText: rawOcr,
        coords,
        captureStatus,
        confirmationStatus: "user_confirmed",
        sharedWithGuardian: shareGuardian,
        preservePhotoDataUrl: preservePhoto ? photoPreview : null,
      });
      onConfirmed?.(saved);
      onClose?.();
    } catch (err) {
      setMessage(err?.message || "Could not associate vehicle with journey.");
    } finally {
      setSaving(false);
    }
  }

  const tagLabelMap = Object.fromEntries(PLATE_REVIEW_TAGS.map((t) => [t.id, t]));

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <form
        className="profile-editor-glass"
        role="dialog"
        aria-modal={true}
        aria-label="Verify vehicle for journey"
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="profile-editor-heading">
          <div>
            <span className="profile-editor-eyebrow">VEHICLE JOURNEY VERIFICATION</span>
            <h2>Verify Auto / Cab Plate</h2>
            <p>
              Scan or enter the vehicle number to check previous Wayora community driver reviews and
              pair with co-riders on the same plate.
            </p>
          </div>
          <button type="button" className="profile-editor-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          {hasNativeVehicleScanner() ? (
            <button
              type="button"
              className="profile-editor-save"
              disabled={scanning}
              onClick={handleNativeScan}
            >
              <Camera size={14} /> {scanning ? "Opening CameraX…" : "Scan Plate (CameraX + ML Kit)"}
            </button>
          ) : (
            <label className="profile-editor-cancel" style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Camera size={14} /> Optional Plate Photo (stay local)
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={handleWebPhotoSelect}
              />
            </label>
          )}
        </div>

        <div className="profile-editor-fields" style={{ gridTemplateColumns: "1fr" }}>
          <label>
            Confirmed Vehicle Registration (Editable)
            <input
              type="text"
              placeholder="e.g. KA 03 AB 4567"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              required
            />
          </label>
        </div>

        {photoPreview && (
          <div style={{ margin: "10px 0", borderRadius: 10, overflow: "hidden", border: "1px solid rgba(255,255,255,0.12)" }}>
            <img src={photoPreview} alt="Captured plate preview" style={{ width: "100%", maxHeight: 140, objectFit: "cover", display: "block" }} />
          </div>
        )}

        {plateNorm.length >= 4 && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 12px",
              borderRadius: 12,
              background: "rgba(255,255,255,0.04)",
              border: reviewSummary?.hasSafetyWarning
                ? "1px solid rgba(239, 68, 68, 0.55)"
                : "1px solid rgba(255,255,255,0.12)",
              display: "grid",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <Star size={14} color="#facc15" fill={reviewSummary?.averageRating ? "#facc15" : "none"} />
                <strong>Community Driver Reviews</strong>
                {reviewSummary?.totalCount > 0 && (
                  <span style={{ color: "#c5f36a", fontWeight: 700 }}>
                    {reviewSummary.averageRating}/5 ({reviewSummary.totalCount})
                  </span>
                )}
              </div>
              <button
                type="button"
                className="profile-editor-cancel"
                style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}
                onClick={() => setShowReviewForm((v) => !v)}
              >
                {showReviewForm ? "Close review" : "Rate driver"}
              </button>
            </div>

            {loadingReviews ? (
              <small style={{ color: "#93a7a0" }}>Checking Wayora community reports for {plateNorm}…</small>
            ) : reviewSummary?.totalCount > 0 ? (
              <>
                {reviewSummary.hasSafetyWarning && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", borderRadius: 8, background: "rgba(239,68,68,0.14)", color: "#fecaca", fontSize: 11 }}>
                    <AlertTriangle size={13} />
                    <span>
                      Heads up: {reviewSummary.warningCount} prior{" "}
                      {reviewSummary.warningCount === 1 ? "report flags" : "reports flag"} safety or fare concerns.
                    </span>
                  </div>
                )}
                {Object.keys(reviewSummary.tagCounts || {}).length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {Object.entries(reviewSummary.tagCounts)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 6)
                      .map(([tid, cnt]) => {
                        const meta = tagLabelMap[tid];
                        const warn = meta?.tone === "warning";
                        return (
                          <span
                            key={tid}
                            style={{
                              fontSize: 10.5,
                              padding: "2px 7px",
                              borderRadius: 999,
                              background: warn ? "rgba(239,68,68,0.15)" : "rgba(197,243,106,0.14)",
                              color: warn ? "#fca5a5" : "#c5f36a",
                              border: warn ? "1px solid rgba(239,68,68,0.3)" : "1px solid rgba(197,243,106,0.28)",
                            }}
                          >
                            {meta?.label || tid} · {cnt}
                          </span>
                        );
                      })}
                  </div>
                )}
                <div style={{ display: "grid", gap: 6, maxHeight: 145, overflowY: "auto" }}>
                  {reviewSummary.reviews.slice(0, 4).map((rev) => (
                    <div
                      key={rev.id}
                      style={{
                        padding: "6px 8px",
                        borderRadius: 8,
                        background: "rgba(0,0,0,0.22)",
                        border: "1px solid rgba(255,255,255,0.06)",
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                        <strong>
                          {"★".repeat(Math.max(1, Math.min(5, Number(rev.rating) || 0)))}{" "}
                          <span style={{ opacity: 0.78, fontWeight: 500 }}>{rev.reviewer_name || "Wayora Commuter"}</span>
                        </strong>
                        <small style={{ color: "#93a7a0" }}>{formatShortDate(rev.created_at)}</small>
                      </div>
                      {rev.comment && (
                        <p style={{ margin: "3px 0 0", color: "#cbd5e1", lineHeight: 1.35 }}>{rev.comment}</p>
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <small style={{ color: "#93a7a0" }}>
                No community reviews yet for {plateNorm}. Be the first to rate this ride after boarding.
              </small>
            )}

            {showReviewForm && (
              <div style={{ display: "grid", gap: 8, paddingTop: 6, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontSize: 11, color: "#cbd5e1", marginRight: 4 }}>Your rating:</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMyRating(n)}
                      style={{ background: "none", border: "none", cursor: "pointer", padding: 2 }}
                      aria-label={`Rate ${n} stars`}
                    >
                      <Star
                        size={16}
                        color={n <= myRating ? "#facc15" : "#64748b"}
                        fill={n <= myRating ? "#facc15" : "none"}
                      />
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {PLATE_REVIEW_TAGS.map((t) => {
                    const active = myTags.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleTag(t.id)}
                        style={{
                          fontSize: 10.5,
                          padding: "3px 8px",
                          borderRadius: 999,
                          cursor: "pointer",
                          border: active
                            ? t.tone === "warning"
                              ? "1px solid #ef4444"
                              : "1px solid #c5f36a"
                            : "1px solid rgba(255,255,255,0.16)",
                          background: active
                            ? t.tone === "warning"
                              ? "rgba(239,68,68,0.2)"
                              : "rgba(197,243,106,0.18)"
                            : "transparent",
                          color: active ? (t.tone === "warning" ? "#fecaca" : "#e9ff9c") : "#cbd5e1",
                        }}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder="Optional note for other Wayora commuters (driving, fare, route, behavior)…"
                  value={myComment}
                  onChange={(e) => setMyComment(e.target.value)}
                  style={{
                    width: "100%",
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.16)",
                    background: "rgba(0,0,0,0.25)",
                    color: "#f8fafc",
                    padding: "6px 8px",
                    fontSize: 11.5,
                    resize: "vertical",
                  }}
                />
                <button
                  type="button"
                  className="profile-editor-save"
                  style={{ minHeight: 32, fontSize: 11.5 }}
                  disabled={submittingReview}
                  onClick={handleSubmitReview}
                >
                  {submittingReview ? "Posting…" : "Post Community Review"}
                </button>
              </div>
            )}

            {reviewStatus && (
              <small style={{ color: "#c5f36a" }}>{reviewStatus}</small>
            )}

            {samePlatePeers.length > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingTop: 6,
                  borderTop: "1px solid rgba(255,255,255,0.08)",
                  fontSize: 11.5,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#7dd3fc" }}>
                  <Users size={13} />
                  {samePlatePeers.length} Wayora {samePlatePeers.length === 1 ? "rider" : "riders"} on {plateNorm} right now
                </span>
                {onOpenCoRide && (
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}
                    onClick={() => {
                      onOpenCoRide(plate.trim().toUpperCase());
                      onClose?.();
                    }}
                  >
                    Pair in Co-Ride
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div style={{ display: "grid", gap: 8, marginTop: 12, fontSize: 12, color: "#cbd5e1" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={shareGuardian}
              onChange={(e) => setShareGuardian(e.target.checked)}
            />
            <ShieldCheck size={14} color="#c5f36a" />
            Share confirmed registration with my SafeTrack Guardian
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={preservePhoto}
              onChange={(e) => setPreservePhoto(e.target.checked)}
              disabled={!photoPreview}
            />
            Preserve &amp; attach captured photo (off by default; stays unuploaded unless checked)
          </label>
        </div>

        {message && (
          <p className="profile-editor-message" role="status">
            {message}
          </p>
        )}

        <div className="profile-editor-actions">
          <button type="button" className="profile-editor-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="profile-editor-save" disabled={saving}>
            <CheckCircle2 size={14} /> {saving ? "Saving…" : "Confirm & Attach to Journey"}
          </button>
        </div>
      </form>
    </div>
  );
}
