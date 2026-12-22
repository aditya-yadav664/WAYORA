/**
 * Smart Dual-Camera Visual Clarity Selector for WAYORA SOS Live Sharing.
 *
 * Samples tiny 64x48 offscreen frames from the active camera to detect when a
 * lens is face-down, pocket-covered, pitch-black, or severely blurred/blocked.
 * When occluded, it briefly probes the opposite camera (front <-> rear),
 * compares visual clarity, and switches cleanly to the clearer stream.
 *
 * Runs with low polling frequency and cooldowns to avoid overheating or battery drain.
 */

const SAMPLE_W = 64;
const SAMPLE_H = 48;

export function scoreFrameVisualClarity(videoEl) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return { score: 0, meanLuma: 0, contrast: 0, edgeScore: 0, occluded: true };
  }
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { score: 0, meanLuma: 0, contrast: 0, edgeScore: 0, occluded: true };

  try {
    ctx.drawImage(videoEl, 0, 0, SAMPLE_W, SAMPLE_H);
    const { data } = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
    const n = SAMPLE_W * SAMPLE_H;
    const luma = new Float32Array(n);
    let sum = 0;

    for (let i = 0; i < n; i++) {
      const idx = i * 4;
      const y = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      luma[i] = y;
      sum += y;
    }

    const meanLuma = sum / n;
    let varSum = 0;
    let edgeSum = 0;
    let edgeCount = 0;

    for (let r = 0; r < SAMPLE_H; r++) {
      for (let c = 0; c < SAMPLE_W; c++) {
        const i = r * SAMPLE_W + c;
        const diff = luma[i] - meanLuma;
        varSum += diff * diff;
        if (c + 1 < SAMPLE_W) {
          edgeSum += Math.abs(luma[i] - luma[i + 1]);
          edgeCount++;
        }
        if (r + 1 < SAMPLE_H) {
          edgeSum += Math.abs(luma[i] - luma[i + SAMPLE_W]);
          edgeCount++;
        }
      }
    }

    const contrast = Math.sqrt(varSum / n);
    const edgeScore = edgeCount ? edgeSum / edgeCount : 0;

    // Occluded / face-down / pocket-covered detection
    const occluded = meanLuma < 18 || (contrast < 8 && edgeScore < 3.5);

    // Normalized visual clarity score (0..100)
    const lumaScore = Math.min(1, meanLuma / 110) * 35;
    const contrastScore = Math.min(1, contrast / 55) * 35;
    const sharpScore = Math.min(1, edgeScore / 18) * 30;
    const score = occluded
      ? Math.round((lumaScore + contrastScore + sharpScore) * 0.25)
      : Math.round(lumaScore + contrastScore + sharpScore);

    return {
      score,
      meanLuma: Math.round(meanLuma * 10) / 10,
      contrast: Math.round(contrast * 10) / 10,
      edgeScore: Math.round(edgeScore * 10) / 10,
      occluded,
    };
  } catch {
    return { score: 0, meanLuma: 0, contrast: 0, edgeScore: 0, occluded: true };
  }
}

async function openCameraWithFacing(facingMode, withAudio = false, videoQuality = "battery") {
  const high = videoQuality === "hd_video";
  const constraints = {
    audio: withAudio,
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: high ? 1280 : 640 },
      height: { ideal: high ? 720 : 360 },
      frameRate: { ideal: high ? 24 : 12, max: high ? 30 : 15 },
    },
  };
  return navigator.mediaDevices.getUserMedia(constraints);
}

/**
 * Creates a battery-friendly monitor that periodically checks the active video
 * element for occlusion / darkness and swaps to the clearer lens (front <-> rear).
 */
export function createSmartCameraMonitor({
  getVideoEl,
  getCurrentFacing,
  getVideoQuality = () => "battery",
  onSwitchStream,
  onStatus,
  checkIntervalMs = 4000,
  cooldownMs = 12000,
} = {}) {
  let timer = null;
  let probing = false;
  let occludedStreak = 0;
  let lastSwitchAt = 0;
  let stopped = false;

  const tick = async () => {
    if (stopped || probing) return;
    const videoEl = getVideoEl?.();
    if (!videoEl || !navigator?.mediaDevices?.getUserMedia) return;

    const currentFacing = getCurrentFacing?.() === "user" ? "user" : "environment";
    const metrics = scoreFrameVisualClarity(videoEl);
    onStatus?.({ facing: currentFacing, ...metrics });

    if (metrics.occluded || metrics.score < 22) {
      occludedStreak += 1;
    } else {
      occludedStreak = 0;
      return;
    }

    if (occludedStreak < 2) return;
    if (Date.now() - lastSwitchAt < cooldownMs) return;

    probing = true;
    lastSwitchAt = Date.now();
    const otherFacing = currentFacing === "environment" ? "user" : "environment";
    let testStream = null;
    try {
      testStream = await openCameraWithFacing(otherFacing, false, getVideoQuality());
      const probeVideo = document.createElement("video");
      probeVideo.muted = true;
      probeVideo.playsInline = true;
      probeVideo.srcObject = testStream;
      await probeVideo.play().catch(() => {});
      // Let auto-exposure settle briefly
      await new Promise((r) => setTimeout(r, 450));
      const otherMetrics = scoreFrameVisualClarity(probeVideo);
      probeVideo.srcObject = null;

      const shouldSwitch =
        (!otherMetrics.occluded && metrics.occluded) ||
        otherMetrics.score > metrics.score + 12;

      if (shouldSwitch && !stopped) {
        occludedStreak = 0;
        onSwitchStream?.(otherFacing, testStream, {
          from: currentFacing,
          fromScore: metrics.score,
          toScore: otherMetrics.score,
        });
        testStream = null; // handed off to caller
      }
    } catch {
      /* opposite camera unavailable on this device */
    } finally {
      if (testStream) {
        testStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            /* ignore */
          }
        });
      }
      probing = false;
    }
  };

  return {
    start() {
      if (timer) return;
      stopped = false;
      timer = window.setInterval(() => {
        void tick();
      }, checkIntervalMs);
    },
    stop() {
      stopped = true;
      if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    },
  };
}
