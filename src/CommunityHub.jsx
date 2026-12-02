import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import { mapStyle } from "./explore/style";
import { supabase } from "./supabase";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  LocateFixed,
  LogOut,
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

const AREAS = [
  "All Bengaluru",
  "Indiranagar",
  "Koramangala",
  "HSR / Bellandur",
  "Whitefield",
  "Majestic / Central",
  "Yelahanka",
];

const CATEGORIES = [
  "All",
  "Active Crowd",
  "Safe Check-in",
  "Companion / Escort",
  "Transit / Metro",
  "Quiet Advisory",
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
    expiresAt: Date.now() + 3600000,
  },
  {
    id: "seed-2",
    displayName: "Rohan K.",
    genderBadge: "Man",
    areaName: "Koramangala",
    coords: [77.6246, 12.9355],
    note: "80 Ft Rd active evening footfall",
    intensity: 3,
    expiresAt: Date.now() + 3600000,
  },
  {
    id: "seed-3",
    displayName: "Commuter",
    genderBadge: "Woman",
    areaName: "Domlur",
    coords: [77.6386, 12.9611],
    note: "Bus bay well populated near flyover",
    intensity: 2,
    expiresAt: Date.now() + 3600000,
  },
  {
    id: "seed-4",
    displayName: "Meera S.",
    genderBadge: "Woman",
    areaName: "Whitefield",
    coords: [77.7365, 12.9852],
    note: "ITPL Main Rd steady crowd till 10:30 PM",
    intensity: 2,
    expiresAt: Date.now() + 3600000,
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
    category: "Safe Check-in",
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
    category: "Quiet Advisory",
    body: "Inner sector lanes behind 27th Main turn quiet early past 10 PM; stick to 27th Main commercial stretch for walking.",
    helpfulCount: 11,
    replies: [],
    createdAt: Date.now() - 75 * 60000,
  },
];

const LOCAL_POSTS_KEY = "wayora_comm_posts_v2";

function loadInitialPosts() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_POSTS_KEY) || "null");
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {
    /* ignore */
  }
  return SEED_POSTS;
}

/** Fuzz coordinates to a ~120 m street grid cell so voluntary presence never exposes exact home addresses. */
function fuzzStreetCoords([lng, lat]) {
  const step = 0.0011;
  return [
    Math.round(lng / step) * step + step * 0.5,
    Math.round(lat / step) * step + step * 0.5,
  ];
}

export function CommunityHub({ user, onSignIn }) {
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const [profile, setProfile] = useState(() => {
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
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [presenceList, setPresenceList] = useState(SEED_PRESENCE);
  const [posts, setPosts] = useState(loadInitialPosts);
  const [sharing, setSharing] = useState(false);
  const [shareCoords, setShareCoords] = useState([77.6384, 12.9784]);
  const [shareArea, setShareArea] = useState("Indiranagar");
  const [shareNote, setShareNote] = useState("Active evening street presence");
  const [shareIntensity, setShareIntensity] = useState(3);
  const [shareAnon, setShareAnon] = useState(false);
  const [pickingOnMap, setPickingOnMap] = useState(false);
  const [locError, setLocError] = useState("");

  // Permanent feed filters & composer
  const [searchQuery, setSearchQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState("All Bengaluru");
  const [catFilter, setCatFilter] = useState("All");
  const [newPostArea, setNewPostArea] = useState("Indiranagar");
  const [newPostCat, setNewPostCat] = useState("Active Crowd");
  const [newPostText, setNewPostText] = useState("");
  const [replyDrafts, setReplyDrafts] = useState({});
  const [likedIds, setLikedIds] = useState({});

  const displayName =
    profile.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  const avatarUrl = user?.user_metadata?.avatar_url || user?.user_metadata?.picture || "";

  // Auto-sync Google profile metadata (including gender if Google OAuth/People claims expose it)
  useEffect(() => {
    if (!user) return;
    setProfile((prev) => ({
      ...prev,
      fullName: prev.fullName || user.user_metadata?.full_name || user.email?.split("@")[0] || "",
      email: user.email || prev.email || "",
      gender: user.user_metadata?.gender || prev.gender || "Prefer not to say",
      commuterTag: prev.commuterTag || user.user_metadata?.commuter_tag || "Daily Commuter",
    }));
  }, [user]);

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
            const dbPosts = feedData.map((p) => ({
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
            }));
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
        m.on("click", (ev) => {
          setPickingOnMap((picking) => {
            if (!picking) return false;
            const fuzzed = fuzzStreetCoords([ev.lngLat.wrap().lng, ev.lngLat.lat]);
            setShareCoords(fuzzed);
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

  async function saveProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const next = { ...profile, fullName: displayName };
      localStorage.setItem("wayora_comm_profile_v1", JSON.stringify(next));
      if (supabase && user) {
        await supabase.auth
          .updateUser({
            data: {
              full_name: next.fullName,
              gender: next.gender,
              commuter_tag: next.commuterTag,
            },
          })
          .catch(() => {});
        await supabase
          .from("community_profiles")
          .upsert({
            user_id: user.id,
            full_name: next.fullName,
            email: next.email,
            gender: next.gender,
            commuter_tag: next.commuterTag,
            updated_at: new Date().toISOString(),
          })
          .catch(() => {});
      }
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2500);
    } finally {
      setSavingProfile(false);
    }
  }

  function detectMyApproximateStreet() {
    setLocError("");
    if (!navigator.geolocation) {
      setLocError("Geolocation unavailable — click Pick on map instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fuzzed = fuzzStreetCoords([pos.coords.longitude, pos.coords.latitude]);
        setShareCoords(fuzzed);
        mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
      },
      () => setLocError("Could not read GPS — click Pick on map instead."),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 },
    );
  }

  async function toggleVoluntaryShare() {
    if (!user) return;
    if (sharing) {
      setSharing(false);
      setPresenceList((curr) => curr.filter((p) => p.id !== "me"));
      if (supabase && user) {
        supabase.from("community_presence").delete().eq("user_id", user.id).catch(() => {});
      }
      return;
    }
    const fuzzed = fuzzStreetCoords(shareCoords);
    const shortName = shareAnon
      ? "Commuter"
      : displayName.split(" ")[0] +
        (displayName.split(" ")[1] ? " " + displayName.split(" ")[1][0] + "." : "");
    const expIso = new Date(Date.now() + 60 * 60000).toISOString();
    const genderLabel =
      profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
    const myEntry = {
      id: "me",
      displayName: shortName,
      genderBadge: genderLabel,
      areaName: shareArea,
      coords: fuzzed,
      note: shareNote.trim() || "Active street presence",
      intensity: shareIntensity,
      expiresAt: Date.now() + 60 * 60000,
    };
    setSharing(true);
    setPresenceList((curr) => [myEntry, ...curr.filter((p) => p.id !== "me")]);
    mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });

    if (supabase && user) {
      supabase
        .from("community_presence")
        .upsert({
          user_id: user.id,
          display_name: shortName,
          gender_badge: genderLabel || "Commuter",
          area_name: shareArea,
          longitude: fuzzed[0],
          latitude: fuzzed[1],
          activity_note: myEntry.note,
          intensity: shareIntensity,
          expires_at: expIso,
          updated_at: new Date().toISOString(),
        })
        .catch(() => {});
    }
  }

  async function submitPost(e, overrideBody, overrideCat) {
    if (e) e.preventDefault();
    const text = (overrideBody ?? newPostText).trim();
    const cat = overrideCat ?? newPostCat;
    if (!user || !text) return;
    const genderLabel =
      profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
    const entry = {
      id: `local-${Date.now()}`,
      userId: user.id,
      authorName: displayName,
      authorGender: genderLabel,
      areaName: newPostArea,
      category: cat,
      body: text,
      helpfulCount: 1,
      replies: [],
      createdAt: Date.now(),
    };
    setPosts((curr) => [entry, ...curr]);
    if (!overrideBody) setNewPostText("");
    if (supabase && user) {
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
        })
        .catch(() => {});
    }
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
      supabase.from("community_posts").delete().eq("id", post.dbId).catch(() => {});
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

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (areaFilter !== "All Bengaluru" && p.areaName !== areaFilter) return false;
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

  const areaDensity = useMemo(() => {
    const counts = {};
    for (const p of presenceList) {
      counts[p.areaName] = (counts[p.areaName] || 0) + (p.intensity || 1);
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
  }, [presenceList]);

  return (
    <main className="ch-shell">
      {/* HEADER BAR WITH TOP-RIGHT PROFILE PILL */}
      <header className="ch-header">
        <div className="wrap ch-header-inner">
          <div className="ch-brand-title">
            <small className="kicker">WAYORA COMMUNITY CIRCLE</small>
            <h1>Live Street Intensity &amp; Permanent Reports</h1>
          </div>

          <div className="ch-header-actions">
            <a className="ch-explore-link" href="/explore">
              <Compass size={15} /> Safe Route Explorer
            </a>

            {user ? (
              <div className="ch-top-profile">
                <button
                  type="button"
                  className="ch-profile-pill"
                  aria-expanded={profileMenuOpen}
                  onClick={() => setProfileMenuOpen((v) => !v)}
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt={displayName} className="ch-avatar" />
                  ) : (
                    <span className="ch-avatar-fallback">{displayName[0]?.toUpperCase()}</span>
                  )}
                  <span className="ch-pill-meta">
                    <strong>{displayName}</strong>
                    <small>{profile.commuterTag}</small>
                  </span>
                  <ChevronDown size={14} />
                </button>

                {profileMenuOpen && (
                  <form className="ch-profile-popover" onSubmit={saveProfile}>
                    <div className="ch-pop-head">
                      <div>
                        <strong>{displayName}</strong>
                        <small>{profile.email || user.email}</small>
                      </div>
                      <span className="ch-verified-pill">
                        <CheckCircle2 size={12} /> Google
                      </span>
                    </div>

                    <label>
                      Display Name
                      <input
                        type="text"
                        value={profile.fullName}
                        onChange={(e) =>
                          setProfile((p) => ({ ...p, fullName: e.target.value }))
                        }
                      />
                    </label>
                    <label>
                      Safety Circle Tag (optional)
                      <select
                        value={profile.gender}
                        onChange={(e) =>
                          setProfile((p) => ({ ...p, gender: e.target.value }))
                        }
                      >
                        <option value="Prefer not to say">Prefer not to say</option>
                        <option value="Woman">Woman</option>
                        <option value="Man">Man</option>
                        <option value="Non-binary">Non-binary</option>
                      </select>
                    </label>
                    <label>
                      Travel Style
                      <select
                        value={profile.commuterTag}
                        onChange={(e) =>
                          setProfile((p) => ({ ...p, commuterTag: e.target.value }))
                        }
                      >
                        <option value="Daily Commuter">Daily Commuter</option>
                        <option value="Evening Walker">Evening Walker</option>
                        <option value="Two-Wheeler Rider">Two-Wheeler Rider</option>
                        <option value="Student">Student</option>
                        <option value="Metro / BMTC Rider">Metro / BMTC Rider</option>
                      </select>
                    </label>

                    <div className="ch-pop-footer">
                      <button type="submit" className="primary compact" disabled={savingProfile}>
                        {savingProfile ? "Saving…" : profileSaved ? "Saved ✓" : "Save"}
                      </button>
                      <button
                        type="button"
                        className="ch-signout-btn"
                        onClick={() => supabase?.auth.signOut().then(() => window.location.reload())}
                      >
                        <LogOut size={13} /> Sign out
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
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
        <section className="wrap ch-workspace">
          {/* LEFT: LIVE HUMAN-INTENSITY MAP & VOLUNTARY CHECK-IN */}
          <div className="ch-left-col">
            <div className="ch-card">
              <div className="ch-card-head">
                <span>
                  <Radio size={17} /> Voluntary Street Intensity
                </span>
                <span className={`ch-live-badge ${sharing ? "on" : ""}`}>
                  {sharing ? "● Live" : "Opt-in"}
                </span>
              </div>
              <p className="ch-muted">
                Share your approximate street stretch (~120 m fuzzed cell) so others can
                choose lively, populated corridors.
              </p>

              <div className="ch-share-controls">
                <label>
                  Area
                  <select value={shareArea} onChange={(e) => setShareArea(e.target.value)}>
                    {AREAS.filter((a) => a !== "All Bengaluru").map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Crowd level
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
                <button type="button" className="secondary" onClick={detectMyApproximateStreet}>
                  <LocateFixed size={14} /> Use GPS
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
                className={`primary ch-share-cta ${sharing ? "active" : ""}`}
                onClick={toggleVoluntaryShare}
              >
                {sharing
                  ? "Stop sharing street presence"
                  : "Share approximate street presence"}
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
                {areaDensity.map(([area, score]) => (
                  <div key={area}>
                    <strong>{area}</strong>
                    <small>Intensity {score}</small>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT: PERMANENT STREET FEED, SEARCH & QUICK SAFETY PINGS */}
          <div className="ch-right-col">
            <form className="ch-card ch-composer" onSubmit={submitPost}>
              <div className="ch-card-head">
                <span>
                  <MessageSquare size={17} /> Post Permanent Street Update
                </span>
                <small className="ch-perm-badge">Saved permanently · no expiry</small>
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
                <select value={newPostArea} onChange={(e) => setNewPostArea(e.target.value)}>
                  {AREAS.filter((a) => a !== "All Bengaluru").map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <select value={newPostCat} onChange={(e) => setNewPostCat(e.target.value)}>
                  {CATEGORIES.filter((c) => c !== "All").map((c) => (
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
                placeholder="Share open shops, metro crowd levels, BMTC bus reliability, or dark stretches to avoid…"
              />

              <button type="submit" className="primary" disabled={!newPostText.trim()}>
                <Send size={14} /> Publish permanently
              </button>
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
              <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)}>
                {AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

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
                        <span className="ch-cat-badge">{p.category}</span>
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
                        <a href="/explore">Plan safe route →</a>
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
        </section>
      )}
    </main>
  );
}
