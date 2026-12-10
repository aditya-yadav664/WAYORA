import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import { mapStyle } from "./explore/style";
import { reverse, resolveSearchItem, search as searchPlaces } from "./explore/api";
import {
  COMMUNITY_CATEGORIES,
  COOLDOWN_CATEGORIES,
  checkPostCooldown,
  classifyCommunityPost,
  recordPostCooldown,
  verifyPostTagWithGemini,
} from "./explore/communityTagging";
import { supabase } from "./supabase";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  LocateFixed,
  MapPin,
  MessageSquare,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trash2,
  Users,
} from "lucide-react";
import { DateTime } from "luxon";
import "./community-hub.css";

const CATEGORIES = ["All", ...COMMUNITY_CATEGORIES];
const ONE_HOUR_MS = 60 * 60 * 1000;
const LOCAL_LIVE_GPS_KEY = "wayora_live_gps_v1";
const LOCAL_COOLDOWN_KEY = "wayora_crowd_cooldown_v1";
const DURATION_OPTIONS = [
  { mins: 30, label: "30 mins" },
  { mins: 60, label: "1 hour (60 mins)" },
  { mins: 90, label: "1 hr 30 mins" },
  { mins: 120, label: "2 hours" },
  { mins: 150, label: "2 hr 30 mins" },
  { mins: 180, label: "3 hours" },
  { mins: 240, label: "4 hours" },
];

const SEED_PRESENCE = [
  {
    id: "seed-1",
    displayName: "Ananya R.",
    genderBadge: "Woman",
    areaName: "Indiranagar",
    coords: [77.6408, 12.9781],
    note: "100 Ft Rd cafes & metro exit busy",
    intensity: 3,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
  {
    id: "seed-2",
    displayName: "Rohan K.",
    genderBadge: "Man",
    areaName: "Koramangala",
    coords: [77.6246, 12.9355],
    note: "80 Ft Rd active evening footfall",
    intensity: 3,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
  {
    id: "seed-3",
    displayName: "Commuter",
    genderBadge: "Woman",
    areaName: "Domlur",
    coords: [77.6386, 12.9611],
    note: "Bus bay well populated near flyover",
    intensity: 2,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
  {
    id: "seed-4",
    displayName: "Meera S.",
    genderBadge: "Woman",
    areaName: "Whitefield",
    coords: [77.7365, 12.9852],
    note: "ITPL Main Rd steady crowd till 10:30 PM",
    intensity: 2,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
];

const SEED_POSTS = [
  {
    id: "post-1",
    authorName: "Ananya R.",
    authorGender: "Woman",
    areaName: "Indiranagar",
    category: "Active Crowd",
    body: "100 Feet Road from CMH Junction toward 12th Main has most medical shops and eateries open right now with steady pedestrian crowd.",
    helpfulCount: 14,
    replies: [
      {
        author: "Karthik V.",
        text: "Thanks! Also verified 201 & 335E buses running regularly at Domlur stop.",
      },
    ],
    createdAt: Date.now() - 18 * 60000,
  },
  {
    id: "post-2",
    authorName: "Divya M.",
    authorGender: "Woman",
    areaName: "Koramangala",
    category: "Route Advisory",
    body: "Preferring 80 Feet Road over the inner 4th Cross shortcut after 9:30 PM — much more footfall and well-occupied corners.",
    helpfulCount: 9,
    replies: [],
    createdAt: Date.now() - 42 * 60000,
  },
  {
    id: "post-3",
    authorName: "Pranav G.",
    authorGender: "Man",
    areaName: "HSR / Bellandur",
    category: "Quiet / Dark Stretch",
    body: "Inner sector lanes behind 27th Main turn quiet early past 10 PM; stick to 27th Main commercial stretch for walking.",
    helpfulCount: 11,
    replies: [],
    createdAt: Date.now() - 75 * 60000,
  },
];

const LOCAL_POSTS_KEY = "wayora_comm_posts_v2";

function normalizePostCategory(post) {
  if (!post) return post;
  const legacyMap = {
    "Quiet Advisory": "Quiet / Dark Stretch",
  };
  const base = legacyMap[post.category] || post.category || "Route Advisory";
  return {
    ...post,
    category: classifyCommunityPost(post.body, base),
  };
}

function loadInitialPosts() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_POSTS_KEY) || "null");
    if (Array.isArray(saved) && saved.length) {
      return saved.map(normalizePostCategory);
    }
  } catch {
    /* ignore */
  }
  return SEED_POSTS.map(normalizePostCategory);
}

function formatShortPlaceName(rawLabel = "") {
  const parts = String(rawLabel || "")
    .split(",")
    .map((p) => p.trim())
    .filter(
      (p) =>
        p &&
        !/^(bengaluru|bangalore|karnataka|india|\d{6})$/i.test(p) &&
        !/urban|district/i.test(p),
    );
  if (parts.length >= 2) return `${parts[0]}, ${parts[1]}`;
  return parts[0] || String(rawLabel || "").trim();
}

function LocationSearchInput({
  value,
  onChange,
  onSelectPlace,
  placeholder = "Type any road, metro, college, or area…",
  biasCoords,
  id,
}) {
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);
  const abortRef = useRef(null);

  useEffect(() => {
    return () => {
      clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  function handleInput(val) {
    onChange(val);
    clearTimeout(timerRef.current);
    abortRef.current?.abort();
    const q = val.trim();
    if (q.length < 2) {
      setHits([]);
      setOpen(false);
      return;
    }
    timerRef.current = setTimeout(async () => {
      const ac = new AbortController();
      abortRef.current = ac;
      setLoading(true);
      try {
        const res = await searchPlaces(q, ac.signal, false, biasCoords);
        if (!ac.signal.aborted) {
          setHits((res || []).slice(0, 6));
          setOpen(true);
        }
      } catch {
        if (!ac.signal.aborted) setHits([]);
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }, 240);
  }

  async function pickSuggestion(item) {
    setOpen(false);
    setHits([]);
    const shortName = formatShortPlaceName(item.label) || item.label;
    onChange(shortName);
    try {
      const resolved = await resolveSearchItem(item);
      onSelectPlace?.({
        name: shortName,
        coords: resolved?.coords || item.coords || null,
      });
    } catch {
      onSelectPlace?.({
        name: shortName,
        coords: item.coords || null,
      });
    }
  }

  return (
    <div className="ch-loc-search">
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => handleInput(e.target.value)}
        onFocus={() => hits.length > 0 && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        placeholder={placeholder}
        autoComplete="off"
      />
      {loading && <span className="ch-loc-spinner">…</span>}
      {open && hits.length > 0 && (
        <ul className="ch-loc-suggest" role="listbox">
          {hits.map((item, idx) => (
            <li key={`${item.label}-${idx}`}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickSuggestion(item);
                }}
              >
                <MapPin size={12} />
                <span>{item.label}</span>
                {item.source && <em>{item.source}</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Fuzz coordinates to a ~120 m street grid cell so voluntary presence never exposes exact home addresses. */
function fuzzStreetCoords([lng, lat]) {
  const step = 0.0011;
  return [
    Math.round(lng / step) * step + step * 0.5,
    Math.round(lat / step) * step + step * 0.5,
  ];
}

export function CommunityHub({
  user,
  sharedProfile,
  onSharedProfileChange,
  onSignIn,
}) {
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [communityPopup, setCommunityPopup] = useState("");

  const [localProfile, setLocalProfile] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("wayora_comm_profile_v1") || "null");
      if (saved) return saved;
    } catch {
      /* ignore */
    }
    return {
      fullName: user?.user_metadata?.full_name || user?.email?.split("@")[0] || "",
      email: user?.email || "",
      gender: user?.user_metadata?.gender || "Prefer not to say",
      commuterTag: user?.user_metadata?.commuter_tag || "Daily Commuter",
    };
  });
  const profile = sharedProfile || localProfile;

  const initialLiveGps = useMemo(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_LIVE_GPS_KEY) || "null");
      if (raw && raw.expiresAt > Date.now()) return raw;
      if (raw) localStorage.removeItem(LOCAL_LIVE_GPS_KEY);
    } catch {
      /* ignore */
    }
    return null;
  }, []);

  const [presenceList, setPresenceList] = useState(() =>
    initialLiveGps?.entry ? [initialLiveGps.entry, ...SEED_PRESENCE] : SEED_PRESENCE,
  );
  const [posts, setPosts] = useState(loadInitialPosts);

  // Box 1: Big Main Live GPS Activity Box (GPS-only on approval, 30-min interval expiry)
  const [liveGpsActive, setLiveGpsActive] = useState(Boolean(initialLiveGps));
  const [liveGpsDurationMin, setLiveGpsDurationMin] = useState(
    initialLiveGps?.durationMin || 60,
  );
  const [liveGpsExpiresAt, setLiveGpsExpiresAt] = useState(
    initialLiveGps?.expiresAt || null,
  );
  const [liveGpsCoords, setLiveGpsCoords] = useState(
    initialLiveGps?.coords || null,
  );
  const [liveGpsArea, setLiveGpsArea] = useState(initialLiveGps?.areaName || "");
  const [liveGpsIntensity, setLiveGpsIntensity] = useState(
    initialLiveGps?.intensity || 3,
  );
  const [liveGpsNote, setLiveGpsNote] = useState(
    initialLiveGps?.note || "Live street activity nearby",
  );
  const [liveGpsAnon, setLiveGpsAnon] = useState(Boolean(initialLiveGps?.anon));
  const [liveGpsLoading, setLiveGpsLoading] = useState(false);
  const [liveGpsError, setLiveGpsError] = useState("");
  const [liveGpsExpiredNotice, setLiveGpsExpiredNotice] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [presencePostText, setPresencePostText] = useState("");
  const [presencePostSent, setPresencePostSent] = useState(false);

  // Box 2: Street Pulse & Intensity Report Box (custom/map/GPS, NO time limit)
  const [reportPulseShared, setReportPulseShared] = useState(false);
  const [shareCoords, setShareCoords] = useState([77.6384, 12.9784]);
  const [shareArea, setShareArea] = useState("Indiranagar");
  const [shareNote, setShareNote] = useState("Active evening street presence");
  const [shareIntensity, setShareIntensity] = useState(3);
  const [shareAnon, setShareAnon] = useState(false);
  const [pickingOnMap, setPickingOnMap] = useState(false);

  useEffect(() => {
    const onBack = (ev) => {
      if (ev.defaultPrevented) return;
      if (communityPopup) {
        setCommunityPopup("");
        ev.preventDefault();
        return;
      }
      if (pickingOnMap) {
        setPickingOnMap(false);
        ev.preventDefault();
      }
    };
    window.addEventListener("wayora:android-back", onBack);
    return () => window.removeEventListener("wayora:android-back", onBack);
  }, [communityPopup, pickingOnMap]);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locError, setLocError] = useState("");

  // 2-hour cooldown for Active Crowd & Quiet / Dark Stretch posts per spot
  const [cooldowns, setCooldowns] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_COOLDOWN_KEY) || "{}") || {};
    } catch {
      return {};
    }
  });
  const [cooldownError, setCooldownError] = useState("");

  // Permanent feed filters & composer
  const [searchQuery, setSearchQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState("All");
  const [catFilter, setCatFilter] = useState("All");
  const [newPostArea, setNewPostArea] = useState(
    initialLiveGps?.areaName || "Indiranagar",
  );
  const [newPostCat, setNewPostCat] = useState("Auto");
  const [newPostText, setNewPostText] = useState("");
  const [replyDrafts, setReplyDrafts] = useState({});
  const [likedIds, setLikedIds] = useState({});

  const displayName =
    profile.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  // Auto-sync Google profile metadata
  useEffect(() => {
    if (!user) return;
    const updater = (prev) => ({
      ...prev,
      fullName: prev.fullName || user.user_metadata?.full_name || user.email?.split("@")[0] || "",
      email: user.email || prev.email || "",
      gender: user.user_metadata?.gender || prev.gender || "Prefer not to say",
      commuterTag: prev.commuterTag || user.user_metadata?.commuter_tag || "Daily Commuter",
    });
    if (onSharedProfileChange) onSharedProfileChange(updater);
    else setLocalProfile(updater);
  }, [user, onSharedProfileChange]);

  // Tick countdown & enforce chosen 30-min interval expiry on Live GPS Activity
  useEffect(() => {
    if (!liveGpsActive || !liveGpsExpiresAt) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= liveGpsExpiresAt) {
        setLiveGpsActive(false);
        setLiveGpsExpiresAt(null);
        setLiveGpsExpiredNotice(true);
        setPresenceList((curr) => curr.filter((p) => p.id !== "me-live"));
        try {
          localStorage.removeItem(LOCAL_LIVE_GPS_KEY);
        } catch {
          /* ignore */
        }
        if (supabase && user) {
          Promise.resolve(
            supabase.from("community_presence").delete().eq("user_id", user.id),
          ).catch(() => {});
        }
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [liveGpsActive, liveGpsExpiresAt, user]);

  // Keep feed synced with street reports submitted from /explore
  useEffect(() => {
    function syncFromStorage() {
      setPosts(loadInitialPosts());
    }
    window.addEventListener("storage", syncFromStorage);
    window.addEventListener("focus", syncFromStorage);
    return () => {
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener("focus", syncFromStorage);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_COOLDOWN_KEY, JSON.stringify(cooldowns));
    } catch {
      /* ignore */
    }
  }, [cooldowns]);

  // Persist user-created posts locally so they remain permanently with zero time limit
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_POSTS_KEY, JSON.stringify(posts.slice(0, 80)));
    } catch {
      /* ignore */
    }
  }, [posts]);

  // Load persisted posts & presence from Supabase when available (permanent posts: no expiry filter)
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      try {
        const { data: pData } = await supabase
          .from("community_presence")
          .select("*")
          .gt("expires_at", new Date().toISOString())
          .limit(80);
        if (pData?.length) {
          setPresenceList((curr) => [
            ...pData.map((r) => ({
              id: `db-${r.user_id}`,
              displayName: r.display_name,
              genderBadge: r.gender_badge,
              areaName: r.area_name,
              coords: [r.longitude, r.latitude],
              note: r.activity_note,
              intensity: r.intensity,
              expiresAt: Date.parse(r.expires_at),
            })),
            ...curr.filter((x) => !String(x.id).startsWith("db-")),
          ]);
        }
      } catch {
        /* fallback cleanly */
      }
      try {
        const { data: feedData } = await supabase
          .from("community_posts")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(60);
        if (feedData?.length) {
          setPosts((curr) => {
            const dbPosts = feedData.map((p) =>
              normalizePostCategory({
                id: `db-post-${p.id}`,
                dbId: p.id,
                userId: p.user_id,
                authorName: p.author_name,
                authorGender: p.author_gender,
                areaName: p.area_name,
                category: p.category,
                body: p.body,
                helpfulCount: p.helpful_count || 0,
                replies: [],
                createdAt: Date.parse(p.created_at),
              }),
            );
            const merged = [...dbPosts];
            for (const item of curr) {
              if (!merged.some((d) => d.id === item.id)) merged.push(item);
            }
            return merged;
          });
        }
      } catch {
        /* fallback cleanly */
      }
    })();
  }, []);

  // Init MapLibre intensity map when signed in
  useEffect(() => {
    if (!user || !mapEl.current) return;
    const c = new AbortController();
    let m;
    let resizeObs;
    (async () => {
      try {
        const style = await mapStyle(c.signal);
        if (c.signal.aborted) return;
        m = new maplibregl.Map({
          container: mapEl.current,
          style,
          center: [77.624, 12.968],
          zoom: 12,
          attributionControl: false,
        });
        mapRef.current = m;
        m.addControl(new maplibregl.NavigationControl());
        resizeObs = new ResizeObserver(() => m.resize());
        resizeObs.observe(mapEl.current);
        m.on("click", (ev) => {
          setPickingOnMap((picking) => {
            if (!picking) return false;
            const rawCoords = [ev.lngLat.wrap().lng, ev.lngLat.lat];
            const fuzzed = fuzzStreetCoords(rawCoords);
            setShareCoords(fuzzed);
            reverse(fuzzed)
              .then((label) => {
                const name = formatShortPlaceName(label);
                if (name) {
                  setShareArea(name);
                  setNewPostArea(name);
                }
              })
              .catch(() => {
                setShareArea(
                  `Near ${fuzzed[1].toFixed(3)}, ${fuzzed[0].toFixed(3)}`,
                );
              });
            return false;
          });
        });
        m.on("load", () => {
          m.addSource("human-intensity", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          m.addLayer({
            id: "intensity-halo",
            type: "circle",
            source: "human-intensity",
            paint: {
              "circle-radius": ["*", ["get", "intensity"], 16],
              "circle-color": ["get", "color"],
              "circle-opacity": 0.24,
            },
          });
          m.addLayer({
            id: "intensity-dot",
            type: "circle",
            source: "human-intensity",
            paint: {
              "circle-radius": 7,
              "circle-color": ["get", "color"],
              "circle-stroke-width": 2,
              "circle-stroke-color": "#0b1113",
            },
          });
          m.on("click", "intensity-dot", (ev) => {
            const props = ev.features?.[0]?.properties;
            if (!props) return;
            new maplibregl.Popup({ maxWidth: "240px" })
              .setLngLat(ev.features[0].geometry.coordinates)
              .setHTML(
                `<div class="ch-map-pop"><strong>${props.displayName}</strong><span>${props.genderBadge ? props.genderBadge + " · " : ""}${props.areaName}</span><p>${props.note}</p></div>`,
              )
              .addTo(m);
          });
          setMapReady(true);
        });
      } catch {
        /* ignore init abort */
      }
    })();
    return () => {
      c.abort();
      resizeObs?.disconnect();
      setMapReady(false);
      m?.remove();
    };
  }, [user]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const active = presenceList.filter((p) => p.expiresAt > Date.now());
    const features = active.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: p.coords },
      properties: {
        displayName: p.displayName,
        genderBadge: p.genderBadge || "",
        areaName: p.areaName,
        note: p.note,
        intensity: p.intensity || 2,
        color:
          p.intensity >= 3 ? "#c5f36a" : p.intensity === 2 ? "#38bdf8" : "#f59e0b",
      },
    }));
    mapRef.current
      .getSource("human-intensity")
      ?.setData({ type: "FeatureCollection", features });
  }, [mapReady, presenceList]);

  function readCurrentGpsPosition(onSuccess, onFailure) {
    if (!navigator.geolocation) {
      onFailure("Device GPS is unavailable on this browser.");
      return;
    }
    let settled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        settled = true;
        onSuccess([pos.coords.longitude, pos.coords.latitude]);
      },
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!settled) onSuccess([pos.coords.longitude, pos.coords.latitude]);
          },
          () => onFailure("Location permission denied or GPS unavailable."),
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 9000 },
        );
      },
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 6000 },
    );
  }

  async function toggleLiveGpsShare() {
    if (!user) return;
    if (liveGpsActive) {
      setLiveGpsActive(false);
      setLiveGpsExpiresAt(null);
      setPresenceList((curr) => curr.filter((p) => p.id !== "me-live"));
      try {
        localStorage.removeItem(LOCAL_LIVE_GPS_KEY);
      } catch {
        /* ignore */
      }
      if (supabase && user) {
        Promise.resolve(
          supabase.from("community_presence").delete().eq("user_id", user.id),
        ).catch(() => {});
      }
      return;
    }
    setLiveGpsError("");
    setLiveGpsExpiredNotice(false);
    setLiveGpsLoading(true);
    readCurrentGpsPosition(
      async (rawCoords) => {
        const fuzzed = fuzzStreetCoords(rawCoords);
        let detectedName = `Near ${fuzzed[1].toFixed(3)}, ${fuzzed[0].toFixed(3)}`;
        try {
          const label = await reverse(fuzzed);
          const clean = formatShortPlaceName(label);
          if (clean) detectedName = clean;
        } catch {
          /* keep fallback */
        }
        const expiresAt = Date.now() + liveGpsDurationMin * 60000;
        const expIso = new Date(expiresAt).toISOString();
        const shortName = liveGpsAnon
          ? "Commuter"
          : displayName.split(" ")[0] +
            (displayName.split(" ")[1] ? " " + displayName.split(" ")[1][0] + "." : "");
        const genderLabel =
          profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
        const myLiveEntry = {
          id: "me-live",
          displayName: shortName,
          genderBadge: genderLabel,
          areaName: detectedName,
          coords: fuzzed,
          note: liveGpsNote.trim() || "Live GPS street activity",
          intensity: liveGpsIntensity,
          expiresAt,
        };
        setLiveGpsLoading(false);
        setLiveGpsCoords(fuzzed);
        setLiveGpsArea(detectedName);
        setNewPostArea(detectedName);
        setLiveGpsActive(true);
        setLiveGpsExpiresAt(expiresAt);
        setNowTick(Date.now());
        setPresenceList((curr) => [
          myLiveEntry,
          ...curr.filter((p) => p.id !== "me-live"),
        ]);
        try {
          localStorage.setItem(
            LOCAL_LIVE_GPS_KEY,
            JSON.stringify({
              areaName: detectedName,
              coords: fuzzed,
              note: myLiveEntry.note,
              intensity: liveGpsIntensity,
              anon: liveGpsAnon,
              durationMin: liveGpsDurationMin,
              expiresAt,
              entry: myLiveEntry,
            }),
          );
        } catch {
          /* ignore */
        }
        mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
        if (supabase && user) {
          Promise.resolve(
            supabase
              .from("community_presence")
              .upsert({
                user_id: user.id,
                display_name: shortName,
                gender_badge: genderLabel || "Commuter",
                area_name: detectedName,
                longitude: fuzzed[0],
                latitude: fuzzed[1],
                activity_note: myLiveEntry.note,
                intensity: liveGpsIntensity,
                expires_at: expIso,
                updated_at: new Date().toISOString(),
              }),
          ).catch(() => {});
        }
      },
      (errMsg) => {
        setLiveGpsLoading(false);
        setLiveGpsError(errMsg);
      },
    );
  }

  function detectMyApproximateStreet() {
    setLocError("");
    setLocatingGps(true);
    readCurrentGpsPosition(
      (rawCoords) => {
        setLocatingGps(false);
        const fuzzed = fuzzStreetCoords(rawCoords);
        setShareCoords(fuzzed);
        mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
        reverse(fuzzed)
          .then((label) => {
            const clean = formatShortPlaceName(label);
            if (clean) {
              setShareArea(clean);
              setNewPostArea(clean);
            }
          })
          .catch(() => {});
      },
      () => {
        setLocatingGps(false);
        setLocError("Could not read GPS — search any place or click Pick on map.");
      },
    );
  }

  async function toggleVoluntaryShare() {
    if (!user) return;
    if (reportPulseShared) {
      setReportPulseShared(false);
      setPresenceList((curr) => curr.filter((p) => p.id !== "me-report"));
      return;
    }
    const cleanArea = shareArea.trim() || "Bengaluru Street";
    const fuzzed = fuzzStreetCoords(shareCoords);
    const shortName = shareAnon
      ? "Commuter"
      : displayName.split(" ")[0] +
        (displayName.split(" ")[1] ? " " + displayName.split(" ")[1][0] + "." : "");
    const genderLabel =
      profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
    const myEntry = {
      id: "me-report",
      displayName: shortName,
      genderBadge: genderLabel,
      areaName: cleanArea,
      coords: fuzzed,
      note: shareNote.trim() || "Street intensity report",
      intensity: shareIntensity,
      expiresAt: Date.now() + 365 * 24 * ONE_HOUR_MS,
    };
    setReportPulseShared(true);
    setNewPostArea(cleanArea);
    setPresenceList((curr) => [myEntry, ...curr.filter((p) => p.id !== "me-report")]);
    mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
  }

  async function submitPost(e, overrideBody, overrideCat, overrideArea) {
    if (e) e.preventDefault();
    setCooldownError("");
    const text = (overrideBody ?? newPostText).trim();
    const requestedCat = overrideCat ?? newPostCat;
    const areaName = (overrideArea ?? newPostArea).trim() || "Bengaluru";
    if (!user || !text) return false;

    const initialTag = classifyCommunityPost(
      text,
      requestedCat === "Auto" ? "Route Advisory" : requestedCat,
    );
    const cd = checkPostCooldown(areaName, initialTag, cooldowns);
    if (cd.blocked) {
      const h = Math.floor(cd.remainingMin / 60);
      const m = cd.remainingMin % 60;
      const leftLabel = h > 0 ? `${h}h ${m}m` : `${m}m`;
      setCooldownError(
        `2-hour cooldown active for ${areaName} (${leftLabel} left) — ${initialTag} updates change over time at a spot.`,
      );
      return false;
    }

    const postId = `local-${Date.now()}`;
    const genderLabel =
      profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
    const entry = {
      id: postId,
      userId: user.id,
      authorName: displayName,
      authorGender: genderLabel,
      areaName,
      category: initialTag,
      body: text,
      helpfulCount: 1,
      replies: [],
      createdAt: Date.now(),
    };
    setPosts((curr) => [entry, ...curr]);
    if (COOLDOWN_CATEGORIES.has(initialTag)) {
      setCooldowns((prev) => recordPostCooldown(areaName, initialTag, prev));
    }
    if (!overrideBody) setNewPostText("");

    // Background Gemini verification: keeps posting instant & spam-free
    verifyPostTagWithGemini(text, initialTag).then((refinedTag) => {
      if (!refinedTag) return;
      setPosts((curr) =>
        curr.map((item) =>
          item.id === postId
            ? { ...item, category: refinedTag, aiVerified: true }
            : item,
        ),
      );
      if (COOLDOWN_CATEGORIES.has(refinedTag)) {
        setCooldowns((prev) => recordPostCooldown(areaName, refinedTag, prev));
      }
      if (supabase && user) {
        Promise.resolve(
          supabase
            .from("community_posts")
            .update({ category: refinedTag })
            .eq("user_id", user.id)
            .eq("body", text),
        ).catch(() => {});
      }
    });

    if (supabase && user) {
      Promise.resolve(
        supabase
          .from("community_posts")
          .insert({
            user_id: user.id,
            author_name: entry.authorName,
            author_gender: entry.authorGender || "Commuter",
            area_name: entry.areaName,
            category: entry.category,
            body: entry.body,
            helpful_count: 1,
          }),
      ).catch(() => {});
    }
    return true;
  }

  function toggleHelpful(postId) {
    const already = !!likedIds[postId];
    setLikedIds((curr) => ({ ...curr, [postId]: !already }));
    setPosts((curr) =>
      curr.map((item) =>
        item.id === postId
          ? { ...item, helpfulCount: Math.max(0, (item.helpfulCount || 0) + (already ? -1 : 1)) }
          : item,
      ),
    );
  }

  function deletePost(post) {
    setPosts((curr) => curr.filter((item) => item.id !== post.id));
    if (supabase && post.dbId && user) {
      Promise.resolve(
        supabase.from("community_posts").delete().eq("id", post.dbId),
      ).catch(() => {});
    }
  }

  function addReply(postId) {
    const txt = (replyDrafts[postId] || "").trim();
    if (!txt || !user) return;
    setPosts((curr) =>
      curr.map((p) =>
        p.id === postId
          ? {
              ...p,
              replies: [...(p.replies || []), { author: displayName, text: txt }],
            }
          : p,
      ),
    );
    setReplyDrafts((curr) => ({ ...curr, [postId]: "" }));
  }

  const postLocations = useMemo(() => {
    const counts = new Map();
    for (const p of posts) {
      const loc = String(p.areaName || "").trim();
      if (!loc) continue;
      counts.set(loc, (counts.get(loc) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([area, count]) => ({ area, count }));
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (areaFilter !== "All" && p.areaName !== areaFilter) return false;
      if (catFilter !== "All" && p.category !== catFilter) return false;
      if (
        q &&
        !p.body.toLowerCase().includes(q) &&
        !p.areaName.toLowerCase().includes(q) &&
        !p.authorName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [posts, areaFilter, catFilter, searchQuery]);

  const liveMinsLeft =
    liveGpsActive && liveGpsExpiresAt
      ? Math.max(1, Math.ceil((liveGpsExpiresAt - nowTick) / 60000))
      : 0;
  const liveTimeText =
    liveMinsLeft >= 60
      ? `${Math.floor(liveMinsLeft / 60)}h ${liveMinsLeft % 60}m left`
      : `${liveMinsLeft}m left`;

  const areaDensity = useMemo(() => {
    const counts = {};
    for (const p of presenceList) {
      if (String(p.id).startsWith("seed-")) continue;
      const key = String(p.areaName || "").trim();
      if (!key) continue;
      counts[key] = (counts[key] || 0) + (p.intensity || 1);
    }
    for (const post of posts) {
      if (["post-1", "post-2", "post-3"].includes(post.id)) continue;
      const key = String(post.areaName || "").trim();
      if (!key) continue;
      counts[key] = (counts[key] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
  }, [presenceList, posts]);

  return (
    <main className="ch-shell">
      {/* HEADER BAR */}
      <header className="ch-header">
        <div className="wrap ch-header-inner">
          <div className="ch-brand-title">
            <small className="kicker">WAYORA COMMUNITY CIRCLE</small>
            <h1>Community Street Live Pulse &amp; Reports</h1>
          </div>

          <div className="ch-header-actions">
            {user && (
              <>
                <button
                  type="button"
                  className="ch-action-launch"
                  onClick={() => setCommunityPopup("live")}
                >
                  <LocateFixed size={15} />
                  Live location
                </button>
                <button
                  type="button"
                  className="ch-action-launch pulse"
                  onClick={() => setCommunityPopup("pulse")}
                >
                  <Radio size={15} />
                  Street pulse
                </button>
              </>
            )}
            <a className="ch-explore-link" href="/explore">
              <Compass size={15} /> Safe Route Explorer
            </a>
            {!user && (
              <button type="button" className="primary compact" onClick={onSignIn}>
                Sign in with Google <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* IMPRESSIVE ENTRANCE WHEN NOT SIGNED IN */}
      {!user ? (
        <section className="wrap ch-entrance">
          <div className="ch-entrance-hero">
            <div className="ch-entrance-copy">
              <span className="ch-eyebrow">
                <Sparkles size={14} /> BENGALURU NIGHT SAFETY NETWORK
              </span>
              <h2>Walk, ride, and commute with real human presence around you.</h2>
              <p>
                Join verified Bengaluru commuters sharing live ~120 m street footfall,
                permanent street-safety advisories, metro/bus updates, and safe-arrival
                check-ins.
              </p>

              <div className="ch-entrance-cta">
                <button type="button" className="primary ch-google-hero-btn" onClick={onSignIn}>
                  Continue with Google — Enter Community <ArrowRight size={17} />
                </button>
                <small>
                  <ShieldCheck size={14} /> 1-click Google Sign-In · No tedious forms · 120 m
                  fuzzed location privacy
                </small>
              </div>

              <div className="ch-entrance-metrics">
                <div>
                  <strong>{presenceList.length}</strong>
                  <span>Active street check-ins</span>
                </div>
                <div>
                  <strong>{posts.length}</strong>
                  <span>Permanent safety reports</span>
                </div>
                <div>
                  <strong>~120 m</strong>
                  <span>Fuzzed privacy grid</span>
                </div>
              </div>
            </div>

            <div className="ch-entrance-preview">
              <div className="ch-preview-grid">
                <div className="ch-feature-tile">
                  <Radio size={18} />
                  <strong>Live Human-Intensity Map</strong>
                  <p>See which corridors actually have people walking and shops open right now.</p>
                </div>
                <div className="ch-feature-tile">
                  <MessageSquare size={18} />
                  <strong>Permanent Street Threads</strong>
                  <p>Community reports stay saved permanently — no disappearing advisories.</p>
                </div>
                <div className="ch-feature-tile">
                  <Users size={18} />
                  <strong>Companion &amp; Escort Pings</strong>
                  <p>Find nearby commuters heading toward the same Metro or BMTC hub.</p>
                </div>
                <div className="ch-feature-tile">
                  <CheckCircle2 size={18} />
                  <strong>Safe-Arrival Check-Ins</strong>
                  <p>Share one-tap arrival confirmations and verified corridor updates.</p>
                </div>
              </div>

              <div className="ch-preview-feed">
                <small>RECENT VERIFIED UPDATES</small>
                {SEED_POSTS.slice(0, 2).map((p) => (
                  <div key={p.id} className="ch-preview-post">
                    <div>
                      <strong>{p.areaName}</strong> · <span>{p.category}</span>
                    </div>
                    <p>{p.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className={`wrap ch-workspace ${communityPopup ? `ch-popup-${communityPopup}` : ""}`}>
          {communityPopup && (
            <button
              type="button"
              className="ch-modal-backdrop"
              aria-label="Close community popup"
              onClick={() => setCommunityPopup("")}
            />
          )}
          {/* BIG MAIN BOX: LIVE GPS STREET ACTIVITY (GPS-ONLY ON USER APPROVAL + 30-MIN INTERVALS) */}
          <div className="ch-card ch-live-activity-hero">
            <button
              type="button"
              className="ch-live-modal-close"
              aria-label="Close live location popup"
              onClick={() => setCommunityPopup("")}
            >
              ×
            </button>
            <div className="ch-card-head">
              <div className="ch-hero-title-group">
                <span>
                  <LocateFixed size={18} /> Live Location Street Activity
                </span>
                <small className="ch-hero-sub">
                  Broadcasts your real device GPS (~120 m fuzzed cell, never custom) so
                  nearby commuters see live street presence.
                </small>
              </div>
              <span className={`ch-live-badge ${liveGpsActive ? "on" : ""}`}>
                {liveGpsActive ? (
                  <>
                    <Clock size={12} /> Live · {liveTimeText}
                  </>
                ) : (
                  "GPS-only"
                )}
              </span>
            </div>

            <div className="ch-live-hero-grid ch-live-hero-grid-2">
              <label>
                Share duration (30-min intervals)
                <select
                  value={liveGpsDurationMin}
                  disabled={liveGpsActive}
                  onChange={(e) => setLiveGpsDurationMin(Number(e.target.value))}
                >
                  {DURATION_OPTIONS.map((opt) => (
                    <option key={opt.mins} value={opt.mins}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Detected live street (traffic telemetry)
                <input
                  type="text"
                  readOnly
                  className="ch-readonly-gps"
                  value={
                    liveGpsActive && liveGpsArea
                      ? liveGpsArea
                      : "Detected automatically from live GPS on approval"
                  }
                />
              </label>
            </div>

            <div className="ch-live-hero-footer">
              <label className="ch-anon-check">
                <input
                  type="checkbox"
                  checked={liveGpsAnon}
                  onChange={(e) => setLiveGpsAnon(e.target.checked)}
                />
                Share anonymously
              </label>

              <button
                type="button"
                className={`primary ch-share-cta ${liveGpsActive ? "active" : ""}`}
                disabled={liveGpsLoading}
                onClick={toggleLiveGpsShare}
              >
                <LocateFixed size={15} />
                {liveGpsLoading
                  ? "Verifying device GPS…"
                  : liveGpsActive
                    ? `Stop Live Location (${liveTimeText})`
                    : `Approve & Share Live Location (${DURATION_OPTIONS.find((d) => d.mins === liveGpsDurationMin)?.label || `${liveGpsDurationMin}m`})`}
              </button>
            </div>

            {liveGpsError && <small className="ch-warn">{liveGpsError}</small>}
            {liveGpsExpiredNotice && (
              <div className="ch-expired-notice">
                Your selected live GPS sharing window ended automatically. Approve again
                above whenever you want to resume sharing live street activity.
              </div>
            )}

            {liveGpsActive && liveGpsArea && (
              <div className="ch-presence-post-box">
                <div className="ch-presence-post-head">
                  <strong>Post about your live GPS activity at {liveGpsArea}</strong>
                  <span className="ch-timer-pill">GPS Verified · {liveTimeText}</span>
                </div>
                <textarea
                  rows={2}
                  value={presencePostText}
                  onChange={(e) => setPresencePostText(e.target.value)}
                  placeholder={`Share live lighting, shops, or crowd level at ${liveGpsArea}…`}
                />
                <div className="ch-presence-post-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      setPresencePostText(
                        `Live from ${liveGpsArea}: ${
                          liveGpsIntensity >= 3
                            ? "steady evening footfall and open shops right now."
                            : liveGpsIntensity === 2
                              ? "moderate street movement and active main road traffic."
                              : "stretch feels quiet right now — stay on main road."
                        }${liveGpsNote.trim() ? ` (${liveGpsNote.trim()})` : ""}`,
                      )
                    }
                  >
                    Use presence summary
                  </button>
                  <button
                    type="button"
                    className="primary compact"
                    disabled={!presencePostText.trim()}
                    onClick={async () => {
                      const ok = await submitPost(
                        null,
                        presencePostText,
                        "Auto",
                        liveGpsArea,
                      );
                      if (ok) {
                        setPresencePostText("");
                        setPresencePostSent(true);
                        setTimeout(() => setPresencePostSent(false), 3000);
                      }
                    }}
                  >
                    <Send size={13} />{" "}
                    {presencePostSent ? "Posted to feed ✓" : "Publish to feed"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="ch-main-grid">
          {/* LEFT: UNLIMITED REPORT-SHARING STREET PULSE & INTENSITY + MAP */}
          <div className="ch-left-col">
            <div className="ch-card ch-live-hero">
              <button
                type="button"
                className="ch-live-modal-close"
                aria-label="Close street pulse popup"
                onClick={() => setCommunityPopup("")}
              >
                ×
              </button>
              <div className="ch-card-head">
                <span>
                  <Radio size={17} /> Live Street Pulse &amp; Intensity
                </span>
                <span className={`ch-live-badge ${reportPulseShared ? "on" : ""}`}>
                  {reportPulseShared ? "● Reported" : "Street Pulse"}
                </span>
              </div>
              <p className="ch-muted">
                Share street intensity observations for any place. Crowd &amp;
                dark-stretch posts carry a 2-hour cooldown per spot.
              </p>

              <div className="ch-share-controls">
                <label>
                  Street / place
                  <LocationSearchInput
                    value={shareArea}
                    biasCoords={shareCoords}
                    onChange={(val) => setShareArea(val)}
                    onSelectPlace={({ name, coords }) => {
                      setShareArea(name);
                      setNewPostArea(name);
                      if (coords) {
                        const fuzzed = fuzzStreetCoords(coords);
                        setShareCoords(fuzzed);
                        mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
                      }
                    }}
                    placeholder="Search any road, metro, college…"
                  />
                </label>
                <label>
                  Voluntary street intensity
                  <select
                    value={shareIntensity}
                    onChange={(e) => setShareIntensity(Number(e.target.value))}
                  >
                    <option value={3}>High human presence</option>
                    <option value={2}>Steady footfall</option>
                    <option value={1}>Quiet stretch</option>
                  </select>
                </label>
              </div>

              <input
                type="text"
                className="ch-note-input"
                maxLength={90}
                value={shareNote}
                onChange={(e) => setShareNote(e.target.value)}
                placeholder="e.g. Shops open, active metro crowd"
              />

              <div className="ch-btn-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={locatingGps}
                  onClick={detectMyApproximateStreet}
                >
                  <LocateFixed size={14} /> {locatingGps ? "Locating…" : "Use GPS"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={pickingOnMap}
                  onClick={() => setPickingOnMap((v) => !v)}
                >
                  <MapPin size={14} /> {pickingOnMap ? "Click map…" : "Pick on map"}
                </button>
                <label className="ch-anon-check">
                  <input
                    type="checkbox"
                    checked={shareAnon}
                    onChange={(e) => setShareAnon(e.target.checked)}
                  />
                  Anonymous
                </label>
              </div>

              {locError && <small className="ch-warn">{locError}</small>}

              <button
                type="button"
                className={`primary ch-share-cta ${reportPulseShared ? "active" : ""}`}
                onClick={toggleVoluntaryShare}
              >
                {reportPulseShared
                  ? "Remove street intensity report"
                  : "Share street intensity report"}
              </button>

              <div className="ch-map-frame">
                <div ref={mapEl} className="ch-map-canvas" />
                <div className="ch-map-legend">
                  <span>
                    <i style={{ background: "#c5f36a" }} /> High crowd
                  </span>
                  <span>
                    <i style={{ background: "#38bdf8" }} /> Steady
                  </span>
                  <span>
                    <i style={{ background: "#f59e0b" }} /> Quiet
                  </span>
                </div>
              </div>

              <div className="ch-density-strip">
                {areaDensity.length > 0 ? (
                  areaDensity.map(([area, score]) => (
                    <div key={area}>
                      <strong>{area}</strong>
                      <small>Intensity {score}</small>
                    </div>
                  ))
                ) : (
                  <div style={{ gridColumn: "1 / -1", justifyContent: "center", color: "#93a8a2" }}>
                    No live reports yet — reported areas will appear here.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: STREET FEED, SEARCH & QUICK SAFETY PINGS */}
          <div className="ch-right-col">
            <form className="ch-card ch-composer" onSubmit={submitPost}>
              <div className="ch-card-head">
                <span>
                  <MessageSquare size={17} /> Post Street Update
                </span>
              </div>

              <div className="ch-quick-pings">
                <button
                  type="button"
                  onClick={() =>
                    submitPost(
                      null,
                      `Reached ${newPostArea} safely — main street shops & streetlights are active.`,
                      "Safe Check-in",
                    )
                  }
                >
                  <CheckCircle2 size={13} /> Safe-Arrival Ping
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewPostCat("Companion / Escort");
                    setNewPostText(
                      `Walking near ${newPostArea} toward the main bus/metro stop — happy to walk alongside nearby commuters.`,
                    );
                  }}
                >
                  <Users size={13} /> Companion Ping
                </button>
              </div>

              <div className="ch-post-meta">
                <LocationSearchInput
                  value={newPostArea}
                  biasCoords={shareCoords}
                  onChange={setNewPostArea}
                  onSelectPlace={({ name }) => setNewPostArea(name)}
                  placeholder="Enter any street, metro, or area…"
                />
                <select value={newPostCat} onChange={(e) => setNewPostCat(e.target.value)}>
                  <option value="Auto">Auto-tag (AI verified)</option>
                  {COMMUNITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={3}
                value={newPostText}
                onChange={(e) => setNewPostText(e.target.value)}
                placeholder="Share route advisories, open shops, metro/bus frequency, or quiet stretches…"
              />

              <button type="submit" className="primary" disabled={!newPostText.trim()}>
                <Send size={14} /> Publish update
              </button>
              {cooldownError && (
                <div className="ch-expired-notice">{cooldownError}</div>
              )}
            </form>

            <div className="ch-feed-toolbar">
              <div className="ch-search-box">
                <Search size={14} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search streets, metro stops, or reports…"
                />
              </div>
              <select
                aria-label="Filter posts by location"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
              >
                <option value="All">All live locations ({posts.length})</option>
                {postLocations.map(({ area, count }) => (
                  <option key={area} value={area}>
                    {area} ({count})
                  </option>
                ))}
              </select>
            </div>

            {postLocations.length > 0 && (
              <div className="ch-loc-filter-pills" aria-label="Filter comments by live post location">
                <button
                  type="button"
                  aria-pressed={areaFilter === "All"}
                  onClick={() => setAreaFilter("All")}
                >
                  All locations ({posts.length})
                </button>
                {postLocations.map(({ area, count }) => (
                  <button
                    key={area}
                    type="button"
                    aria-pressed={areaFilter === area}
                    onClick={() => setAreaFilter((curr) => (curr === area ? "All" : area))}
                  >
                    {area} ({count})
                  </button>
                ))}
              </div>
            )}

            <div className="ch-cat-pills">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={catFilter === c}
                  onClick={() => setCatFilter(c)}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="ch-feed-list">
              {filteredPosts.length === 0 ? (
                <div className="ch-card ch-empty">
                  No street updates match this filter yet.
                </div>
              ) : (
                filteredPosts.map((p) => {
                  const isMine =
                    p.userId === user.id || p.authorName === displayName;
                  return (
                    <article className="ch-post-card" key={p.id}>
                      <div className="ch-post-head">
                        <div>
                          <strong>{p.authorName}</strong>
                          {p.authorGender && (
                            <span className="ch-gender-tag">{p.authorGender}</span>
                          )}
                          <small>
                            {p.areaName} ·{" "}
                            {DateTime.fromMillis(p.createdAt)
                              .setZone("Asia/Kolkata")
                              .toFormat("d LLL, h:mm a")}
                          </small>
                        </div>
                        <span
                          className="ch-cat-badge"
                          title={p.aiVerified ? "Verified by Gemini AI" : "Smart street tag"}
                        >
                          {p.category}
                        </span>
                      </div>
                      <p>{p.body}</p>
                      <div className="ch-post-actions">
                        <button
                          type="button"
                          className={likedIds[p.id] ? "liked" : ""}
                          onClick={() => toggleHelpful(p.id)}
                        >
                          <ThumbsUp size={13} /> Helpful ({p.helpfulCount})
                        </button>
                        {isMine && (
                          <button
                            type="button"
                            className="ch-del-btn"
                            onClick={() => deletePost(p)}
                            title="Delete your post"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>

                      {p.replies?.length > 0 && (
                        <div className="ch-replies">
                          {p.replies.map((rep, idx) => (
                            <div key={idx}>
                              <strong>{rep.author}:</strong> {rep.text}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="ch-reply-box">
                        <input
                          type="text"
                          placeholder="Reply to thread…"
                          value={replyDrafts[p.id] || ""}
                          onChange={(e) =>
                            setReplyDrafts((curr) => ({ ...curr, [p.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addReply(p.id);
                            }
                          }}
                        />
                        <button type="button" onClick={() => addReply(p.id)}>
                          Reply
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>
          </div>
        </section>
      )}
    </main>
  );
}
