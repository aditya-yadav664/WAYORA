import React, { useState } from "react";
import { Camera, CheckCircle2, ShieldCheck, X } from "lucide-react";
import {
  extractRegistrationCandidate,
  hasNativeVehicleScanner,
  launchNativeVehicleScanner,
  saveConfirmedVehicleJourney,
} from "./vehicleVerification";

export function VehicleVerifyModal({
  open,
  onClose,
  journeyId,
  userId,
  coords,
  onConfirmed,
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
        setMessage("Review and edit the detected registration before confirming.");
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

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <form
        className="profile-editor-glass"
        role="dialog"
        aria-modal={true}
        aria-label="Verify vehicle for journey"
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-editor-heading">
          <div>
            <span className="profile-editor-eyebrow">VEHICLE JOURNEY VERIFICATION</span>
            <h2>Verify Auto / Cab Plate</h2>
            <p>
              Scan or enter the vehicle number you are boarding. OCR assists text entry only and does
              not verify driver identity or official RTO registration.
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
