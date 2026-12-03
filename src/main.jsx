import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  Home,
  LogOut,
  Menu,
  Sparkles,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
const Explorer = React.lazy(() => import("./explore/Explorer"));
const TrafficDemo = React.lazy(() =>
  import("./TrafficDemo").then((m) => ({ default: m.TrafficDemo })),
);
const CommunityHub = React.lazy(() =>
  import("./CommunityHub").then((m) => ({ default: m.CommunityHub })),
);
const SafetyGuard = React.lazy(() =>
  import("./SafetyGuard").then((m) => ({ default: m.SafetyGuard })),
);
const LiveTrackView = React.lazy(() =>
  import("./LiveTrackView").then((m) => ({ default: m.LiveTrackView })),
);
const DemoLanding = React.lazy(() =>
  import("./DemoLanding").then((m) => ({ default: m.DemoLanding })),
);
import {
  createLiveTrackBroadcaster,
  getOrCreateSafetySessionId,
} from "./explore/liveTracking";
import { loadSafetyConfig } from "./explore/safetyAlerts";
import { supabase } from "./supabase";
import "./styles.css";
import "./mobile-ui.css";
const nav = [
  ["Core idea", "discover"],
  ["Scoring", "formula"],
  ["How it works", "how"],
  ["Honest evidence", "community"],
];
function Brand() {
  const href = typeof window !== "undefined" && window.WayoraNative ? "/explore" : "/#top";
  return (
    <a className="brand" href={href} aria-label="Wayora home">
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <path
          fill="#c5f36a"
          d="M2 6h7l3 15 5-10h6L12 32H7zm19 18L30 5h6L22 32h-6z"
        />
      </svg>
      WAYORA
    </a>
  );
}
function NavLinks() {
  return (
    <>
      {nav.map(([label, id]) => (
        <a key={id} href={"/#" + id}>
          {label}
        </a>
      ))}
      <a href="/community" style={{ whiteSpace: "nowrap" }}>Community</a>
      <a href="/safety" style={{ whiteSpace: "nowrap" }}>Safety</a>
    </>
  );
}
function App() {
  const isNativeApp = typeof window !== "undefined" && Boolean(window.WayoraNative);
  const [open, menu] = useState(false),
    [modal, show] = useState(""),
    [status, message] = useState(""),
    [user, setUser] = useState(null),
    [busy, working] = useState(false),
    [profileOpen, setProfileOpen] = useState(false),
    [savingProfile, setSavingProfile] = useState(false),
    [profileSaved, setProfileSaved] = useState(false),
    [profile, setProfile] = useState(() => {
      try {
        const saved = JSON.parse(localStorage.getItem("wayora_comm_profile_v1") || "null");
        if (saved) return saved;
      } catch {
        /* ignore */
      }
      return {
        fullName: "",
        email: "",
        gender: "Prefer not to say",
        commuterTag: "Daily Commuter",
      };
    });
  const dialog = useRef(null);
  const profileWrapRef = useRef(null);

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

  useEffect(() => {
    if (!profileOpen) return;
    const onDocDown = (e) => {
      if (profileWrapRef.current && !profileWrapRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [profileOpen]);

  const profileDisplayName =
    profile.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";
  const profileAvatar = user?.user_metadata?.avatar_url || user?.user_metadata?.picture || "";

  async function saveTopProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const next = { ...profile, fullName: profileDisplayName, email: user?.email || profile.email };
      setProfile(next);
      localStorage.setItem("wayora_comm_profile_v1", JSON.stringify(next));
      if (supabase && user) {
        await supabase
          .from("community_profiles")
          .upsert({
            user_id: user.id,
            full_name: next.fullName,
            email: next.email,
            avatar_url: profileAvatar,
            gender: next.gender,
            commuter_tag: next.commuterTag,
            updated_at: new Date().toISOString(),
          })
          .catch(() => {});
      }
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2200);
    } finally {
      setSavingProfile(false);
    }
  }
  useEffect(() => {
    const sub = supabase?.auth.onAuthStateChange((_, s) => setUser(s?.user));
    const onScroll = () =>
      document.body.classList.toggle("scrolled", scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll);
    const observer = new IntersectionObserver((entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("seen");
          observer.unobserve(e.target);
        }
      }),
    );
    document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
    return () => {
      sub?.data.subscription.unsubscribe();
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (!window.WayoraNative || !supabase) return;

    window.WAYORA_COMPLETE_NATIVE_AUTH = async (callbackUrl) => {
      try {
        const callback = new URL(callbackUrl);
        if (
          callback.protocol !== "wayora:" ||
          callback.hostname !== "auth" ||
          callback.pathname !== "/callback"
        ) {
          throw new Error("The Google sign-in return link was not valid.");
        }

        const code = callback.searchParams.get("code");
        if (!code) {
          throw new Error(
            callback.searchParams.get("error_description") ||
              "Google sign-in did not return an authorization code.",
          );
        }

        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;

        const savedPath = localStorage.getItem("wayora_native_oauth_return_path_v1");
        localStorage.removeItem("wayora_native_oauth_return_path_v1");
        const requestedPath = callback.searchParams.get("returnTo") || savedPath || "/explore";
        const returnPath =
          requestedPath.startsWith("/") && !requestedPath.startsWith("//")
            ? requestedPath
            : "/";
        window.location.replace(returnPath);
      } catch (error) {
        localStorage.removeItem("wayora_native_oauth_return_path_v1");
        show("Log in");
        message(
          error instanceof Error
            ? error.message
            : "Google sign-in could not be completed.",
        );
      }
    };

    return () => {
      delete window.WAYORA_COMPLETE_NATIVE_AUTH;
    };
  }, [supabase]);

  // Continuous background SafeTrack GPS streaming whenever signed in & SafeTrack is ON
  useEffect(() => {
    if (!user?.id || typeof navigator === "undefined" || !navigator.geolocation) return;
    if (window.location.pathname === "/track") return;

    let watchId = null;
    let heartbeatId = null;
    let broadcaster = null;
    let lastPos = null;

    const stopStream = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (heartbeatId !== null) {
        clearInterval(heartbeatId);
        heartbeatId = null;
      }
      broadcaster?.stop();
      broadcaster = null;
    };

    const syncStream = () => {
      const cfg = loadSafetyConfig(user.id);
      if (!cfg.enabled || !cfg.includeLiveLocation) {
        stopStream();
        return;
      }
      if (broadcaster) return;
      const sid = getOrCreateSafetySessionId(user.id);
      broadcaster = createLiveTrackBroadcaster(sid);
      const travelerName =
        cfg.senderName?.trim() ||
        user.user_metadata?.full_name ||
        user.email?.split("@")[0] ||
        "Wayora Commuter";
      const pushPos = (pos) => {
        lastPos = pos;
        broadcaster?.push({
          travelerName,
          destinationLabel: "Live Wayora Session",
          coords: [pos.coords.longitude, pos.coords.latitude],
          offRouteMetres: 0,
          thresholdMeters: cfg.deviationMeters,
          speedMs: pos.coords.speed,
          accuracyM: pos.coords.accuracy,
        });
      };
      navigator.geolocation.getCurrentPosition(
        pushPos,
        () => {},
        { enableHighAccuracy: false, maximumAge: 30000, timeout: 7000 },
      );
      watchId = navigator.geolocation.watchPosition(
        pushPos,
        () => {},
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
      );
      // Periodic 3-minute GPS refresh/heartbeat so stationary users stay live
      heartbeatId = setInterval(() => {
        navigator.geolocation.getCurrentPosition(
          pushPos,
          () => {
            if (lastPos) pushPos(lastPos);
          },
          { enableHighAccuracy: true, maximumAge: 30000, timeout: 10000 },
        );
      }, 3 * 60 * 1000);
    };

    syncStream();
    window.addEventListener("wayora-safety-config-changed", syncStream);
    window.addEventListener("storage", syncStream);
    return () => {
      window.removeEventListener("wayora-safety-config-changed", syncStream);
      window.removeEventListener("storage", syncStream);
      stopStream();
    };
  }, [user?.id]);
  useEffect(() => {
    if (modal) {
      message("");
      dialog.current.showModal();
    }
  }, [modal]);
  async function signWithGoogle(redirectPath = window.location.pathname) {
    if (!supabase) {
      message("Google sign-in is unavailable on this site.");
      return;
    }
    working(true);
    message("");
    try {
      const nativeBridge = window.WayoraNative;
      const redirectTo = nativeBridge
        ? "wayora://auth/callback"
        : window.location.origin + redirectPath;
      if (nativeBridge) {
        const safePath = redirectPath.startsWith("/") && !redirectPath.startsWith("//")
          ? redirectPath
          : "/explore";
        localStorage.setItem("wayora_native_oauth_return_path_v1", safePath);
      }
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          ...(nativeBridge ? { skipBrowserRedirect: true } : {}),
        },
      });
      if (error) throw error;
      if (nativeBridge) {
        if (!data?.url) throw new Error("Google sign-in could not be opened.");
        if (typeof nativeBridge.openAuth !== "function") {
          throw new Error("This app build cannot open the Google sign-in browser.");
        }
        const opened = nativeBridge.openAuth(data.url);
        if (opened === false) throw new Error("Android could not open a browser for Google sign-in.");
      }
    } catch (error) {
      try {
        localStorage.removeItem("wayora_native_oauth_return_path_v1");
      } catch {
        /* Keep the actionable sign-in error visible even when storage is unavailable. */
      }
      message(`Could not start Google sign-in: ${error?.message || "Unknown error."}`);
    } finally {
      working(false);
    }
  }
  const path = window.location.pathname;
  const isExplore = path === "/explore";
  const isTrafficDemo = path === "/traffic-demo";
  const isCommunity = path === "/community";
  const isSafety = path === "/safety";
  const isTrack = path === "/track";
  const isHome = !isExplore && !isTrafficDemo && !isCommunity && !isSafety && !isTrack;

  useEffect(() => {
    const cls = document.body.classList;
    cls.toggle("route-explore", isExplore);
    cls.toggle("route-track", isTrack);
    cls.toggle("route-community", isCommunity);
    cls.toggle("route-safety", isSafety);
    cls.toggle("route-home", isHome);
    cls.toggle("route-traffic", isTrafficDemo);
  }, [isExplore, isTrack, isCommunity, isSafety, isHome, isTrafficDemo]);

  return (
    <>
      <header className={isExplore ? "hdr-explore" : ""}>
        <div className="bar">
          <Brand />
          <nav className={open ? "opened" : ""} aria-label="Main navigation" onClick={() => menu(false)}>
            <NavLinks />
          </nav>
          <div className="actions">
            {!isExplore && (
              <a className="primary compact hdr-explore-cta" href="/explore">
                Explore <span className="hdr-cta-suffix">WAYORA</span> <ArrowUpRight />
              </a>
            )}
            {user ? (
              <div className="top-profile-wrap" ref={profileWrapRef}>
                <button
                  type="button"
                  className="top-profile-pill"
                  aria-expanded={profileOpen}
                  aria-label="Account profile and settings"
                  onClick={() => setProfileOpen((v) => !v)}
                >
                  {profileAvatar ? (
                    <img src={profileAvatar} alt={profileDisplayName} className="top-avatar" />
                  ) : (
                    <span className="top-avatar-fallback">{profileDisplayName[0]?.toUpperCase()}</span>
                  )}
                  <span className="top-pill-meta">
                    <strong>{profileDisplayName}</strong>
                    <small>{profile.commuterTag}</small>
                  </span>
                  <ChevronDown size={14} />
                </button>
                {profileOpen && (
                  <form className="top-profile-popover" onSubmit={saveTopProfile}>
                    <div className="top-pop-head">
                      <div>
                        <strong>{profileDisplayName}</strong>
                        <small>{profile.email || user.email}</small>
                      </div>
                      <span className="top-verified-pill">
                        <CheckCircle2 size={12} /> Google
                      </span>
                    </div>
                    <label>
                      Display Name
                      <input
                        type="text"
                        value={profile.fullName}
                        onChange={(e) => setProfile((p) => ({ ...p, fullName: e.target.value }))}
                      />
                    </label>
                    <label>
                      Safety Circle Tag (optional)
                      <select
                        value={profile.gender}
                        onChange={(e) => setProfile((p) => ({ ...p, gender: e.target.value }))}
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
                        onChange={(e) => setProfile((p) => ({ ...p, commuterTag: e.target.value }))}
                      >
                        <option value="Daily Commuter">Daily Commuter</option>
                        <option value="Evening Walker">Evening Walker</option>
                        <option value="Two-Wheeler Rider">Two-Wheeler Rider</option>
                        <option value="Student">Student</option>
                        <option value="Metro / BMTC Rider">Metro / BMTC Rider</option>
                      </select>
                    </label>
                    <div className="top-pop-footer">
                      <button type="submit" className="primary compact" disabled={savingProfile}>
                        {savingProfile ? "Saving…" : profileSaved ? "Saved ✓" : "Save"}
                      </button>
                      <button
                        type="button"
                        className="top-signout-btn"
                        onClick={() => supabase?.auth.signOut().then(() => window.location.reload())}
                      >
                        <LogOut size={13} /> Sign out
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <button className="login" onClick={() => show("Log in")}>
                Log in
              </button>
            )}
            <button
              className="hamb"
              aria-label={open ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={open}
              onClick={() => menu(!open)}
            >
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
      </header>
      {open && (
        <>
          <div className="mobile-drawer-backdrop" onClick={() => menu(false)} aria-hidden="true" />
          <aside className="mobile-drawer" aria-label="Mobile navigation menu">
            <div className="mobile-drawer-head">
              <strong>Navigate WAYORA</strong>
              <button type="button" className="mobile-drawer-close" onClick={() => menu(false)} aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            <div className="mobile-drawer-section">
              <small>App Views</small>
              <a href="/explore" aria-current={isExplore ? "page" : undefined} onClick={() => menu(false)}>
                <Compass size={16} /> Explore Map &amp; Routes
              </a>
              <a href="/community" aria-current={isCommunity ? "page" : undefined} onClick={() => menu(false)}>
                <Users size={16} /> Community Circle
              </a>
              <a href="/safety" aria-current={isSafety ? "page" : undefined} onClick={() => menu(false)}>
                <ShieldCheck size={16} /> Wayora SafeTrack
              </a>
              <a href="/traffic-demo" aria-current={isTrafficDemo ? "page" : undefined} onClick={() => menu(false)}>
                <ArrowUpRight size={16} /> Live Traffic Sandbox
              </a>
            </div>
            {!isNativeApp && (
              <div className="mobile-drawer-section">
                <small>Platform Overview</small>
                {nav.map(([label, id]) => (
                  <a key={id} href={"/#" + id} onClick={() => menu(false)}>
                    {label}
                  </a>
                ))}
              </div>
            )}
          </aside>
        </>
      )}
      {isExplore ? (
        <React.Suspense fallback={<p>Loading route explorer…</p>}>
          <Explorer user={user} login={() => show("Log in")} />
        </React.Suspense>
      ) : isTrafficDemo ? (
        <React.Suspense fallback={<p>Loading traffic sandbox…</p>}>
          <TrafficDemo />
        </React.Suspense>
      ) : isCommunity ? (
        <React.Suspense fallback={<p>Loading community hub…</p>}>
          <CommunityHub
            user={user}
            sharedProfile={profile}
            onSharedProfileChange={setProfile}
            onSignIn={() => signWithGoogle("/community")}
          />
        </React.Suspense>
      ) : isSafety ? (
        <React.Suspense fallback={<p>Loading Guardian Shield…</p>}>
          <SafetyGuard
            user={user}
            sharedProfile={profile}
            onSignIn={() => signWithGoogle("/safety")}
          />
        </React.Suspense>
      ) : isTrack ? (
        <React.Suspense fallback={<p>Connecting live map tracker…</p>}>
          <LiveTrackView />
        </React.Suspense>
      ) : (
        <React.Suspense fallback={<div className="native-startup" role="status">Opening WAYORA…</div>}>
          <DemoLanding
            user={user}
            onOpenDialog={(name) => show(name)}
            onCommunityGoogleSignIn={() => signWithGoogle("/community")}
          />
        </React.Suspense>
      )}
      <dialog aria-label={modal} ref={dialog} onClose={() => show("")}>
        <button
          aria-label="Close dialog"
          className="close"
          onClick={() => dialog.current.close()}
        >
          <X />
        </button>
        <h3>
          {user && ["Log in", "Join the community"].includes(modal)
            ? "Your account"
            : modal}
        </h3>
        {modal === "Privacy" ? (
          <p>
            Google handles sign-in through Supabase. The route explorer sends
            selected locations to Geoapify. Opening a supported business or
            Google discovery sends the selected business search or route section
            to Google Maps. The explorer requests location on entry or when you
            ask. Live Pulse shares a selected approximate route section and
            activity category. Journey searches are held in memory. Submitted
            street reports go to Supabase for moderation. Verified reports can
            show the chosen point, description and an approved photo.
          </p>
        ) : modal === "Contact" ? (
          <p>A public contact address has not been provided for WAYORA yet.</p>
        ) : user ? (
          <>
            <p>Signed in as {user.email}</p>
            <button
              className="secondary"
              onClick={async () => {
                const { error } = await supabase.auth.signOut();
                message(error?.message || "Signed out.");
              }}
            >
              Sign out
            </button>
          </>
        ) : (
          <button
            className="secondary google-login"
            disabled={busy}
            onClick={() => signWithGoogle()}
          >
            Continue with Google
          </button>
        )}
        <p role="status">{status}</p>
      </dialog>
      <nav className={`mobile-bottom-nav${isNativeApp ? " native-app-nav" : ""}${isNativeApp && isExplore ? " has-gemini" : ""}`} aria-label="Mobile bottom navigation">
        <a href="/explore" aria-current={isExplore ? "page" : undefined}>
          <Compass size={18} />
          <span>Explore</span>
        </a>
        <a href="/community" aria-current={isCommunity ? "page" : undefined}>
          <Users size={18} />
          <span>Community</span>
        </a>
        <a href="/safety" aria-current={isSafety || isTrack ? "page" : undefined}>
          <ShieldCheck size={18} />
          <span>SafeTrack</span>
        </a>
        {isNativeApp && isExplore && (
          <button
            type="button"
            className="native-gemini-nav"
            onClick={() => window.dispatchEvent(new Event("wayora:open-gemini"))}
            aria-label="Open Gemini Live assistant"
          >
            <Sparkles size={18} />
            <span>Gemini</span>
          </button>
        )}
        {!isNativeApp && (
          <a href="/" aria-current={isHome ? "page" : undefined}>
            <Home size={18} />
            <span>Overview</span>
          </a>
        )}
      </nav>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
