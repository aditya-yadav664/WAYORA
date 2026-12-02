import { getStoredGeminiKey } from "./geminiLive.js";

export const COMMUNITY_CATEGORIES = [
  "Route Advisory",
  "Safe Check-in",
  "Active Crowd",
  "Quiet / Dark Stretch",
  "Transit / Metro",
  "Companion / Escort",
];

export const COOLDOWN_MS = 2 * 60 * 60 * 1000;
export const COOLDOWN_CATEGORIES = new Set([
  "Active Crowd",
  "Quiet / Dark Stretch",
]);

function cooldownKey(areaName = "", category = "") {
  const area = String(areaName || "bengaluru").trim().toLowerCase();
  const group = COOLDOWN_CATEGORIES.has(category) ? "crowd_or_dark" : String(category).toLowerCase();
  return `${area}::${group}`;
}

export function checkPostCooldown(areaName, category, store = {}, now = Date.now()) {
  if (!COOLDOWN_CATEGORIES.has(category)) {
    return { blocked: false, remainingMin: 0, key: null };
  }
  const key = cooldownKey(areaName, category);
  const until = Number(store?.[key] || 0);
  if (until > now) {
    return {
      blocked: true,
      remainingMin: Math.max(1, Math.ceil((until - now) / 60000)),
      key,
    };
  }
  return { blocked: false, remainingMin: 0, key };
}

export function recordPostCooldown(areaName, category, store = {}, now = Date.now()) {
  if (!COOLDOWN_CATEGORIES.has(category)) return store;
  const key = cooldownKey(areaName, category);
  return { ...store, [key]: now + COOLDOWN_MS };
}

/**
 * Deterministic instant classifier so route advisories, dark-stretch warnings,
 * transit notes, and safe arrivals are never mis-tagged or spammed under wrong labels.
 */
export function classifyCommunityPost(body = "", fallback = "Route Advisory") {
  const txt = String(body || "").toLowerCase();
  if (!txt.trim()) {
    return COMMUNITY_CATEGORIES.includes(fallback) ? fallback : "Route Advisory";
  }

  if (/\b(companion|escort|walk\s+together|walk\s+alongside|anyone\s+heading|walk\s+with)\b/.test(txt)) {
    return "Companion / Escort";
  }
  if (/\b(reached\s+.*safely|arrived\s+safely|got\s+home\s+safely|safe\s+arrival)\b/.test(txt)) {
    return "Safe Check-in";
  }
  if (
    /\b(preferring|prefer\s+|avoid|shortcut|stick\s+to|take\s+.*\s+instead|better\s+than|detour|advisory)\b/.test(
      txt,
    )
  ) {
    return "Route Advisory";
  }
  if (
    /\b(dark|quiet|deserted|empty|isolated|no\s+light|streetlight|broken\s+light|shops\s+closed)\b/.test(
      txt,
    )
  ) {
    return "Quiet / Dark Stretch";
  }
  if (/\b(metro|bmtc|bus\s+|buses|namma\s+metro|station|feeder|frequency|stop)\b/.test(txt)) {
    return "Transit / Metro";
  }
  if (/\b(crowd|crowded|footfall|busy|shops\s+open|eateries\s+open|lively|active)\b/.test(txt)) {
    return "Active Crowd";
  }

  return COMMUNITY_CATEGORIES.includes(fallback) ? fallback : "Route Advisory";
}

/**
 * Non-blocking background Gemini tagger: confirms or corrects a post category
 * asynchronously so UI publishing remains instantaneous and spam-resistant.
 */
export async function verifyPostTagWithGemini(body, currentTag, apiKeyOverride = "") {
  const key = (apiKeyOverride || getStoredGeminiKey() || "").trim();
  const cleanBody = String(body || "").trim();
  if (!key || cleanBody.length < 8) return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: [
                    "Classify this Bengaluru street safety community post into EXACTLY ONE category from this list:",
                    COMMUNITY_CATEGORIES.join(", "),
                    "",
                    "Rules:",
                    "- Advice suggesting a road/route or avoiding a shortcut -> Route Advisory",
                    "- Reporting a personal safe arrival -> Safe Check-in",
                    "- Describing busy shops/crowd -> Active Crowd",
                    "- Warning about dark/empty/quiet lanes or broken lights -> Quiet / Dark Stretch",
                    "- Reporting BMTC bus / Namma Metro schedules or stops -> Transit / Metro",
                    "- Looking for someone to walk with -> Companion / Escort",
                    "",
                    `Post: "${cleanBody}"`,
                    "Reply with ONLY the exact category name.",
                  ].join("\n"),
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 16,
          },
        }),
      },
    );
    if (!res.ok) return null;
    const data = await res.json();
    const raw = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const matched = COMMUNITY_CATEGORIES.find(
      (c) => c.toLowerCase() === raw.toLowerCase() || raw.toLowerCase().includes(c.toLowerCase()),
    );
    if (matched && matched !== currentTag) return matched;
    return null;
  } catch {
    return null;
  }
}
