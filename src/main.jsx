import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  Home,
  LogOut,
  Map,
  Menu,
  Moon,
  Settings,
  Sparkles,
  ShieldCheck,
  Sun,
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
const GeminiVoiceAssistant = React.lazy(() =>
  import("./explore/GeminiVoiceAssistant").then((m) => ({ default: m.GeminiVoiceAssistant })),
);
import { DemoLanding } from "./DemoLanding";
const AnimatedDemoLanding = React.lazy(() =>
  import("./AnimatedDemoLanding").then((m) => ({ default: m.AnimatedDemoLanding })),
);
const RemoteDemoPage = React.lazy(() =>
  import("./RemoteDemoPage").then((m) => ({ default: m.RemoteDemoPage })),
);
import {
  connectRemoteDemoChannel,
  DEMO_TRIGGER_EVENT,
} from "./explore/remoteDemoBridge";
import {
  createLiveTrackBroadcaster,
  getOrCreateSafetySessionId,
} from "./explore/liveTracking";
import { loadSafetyConfig, saveSafetyConfig } from "./explore/safetyAlerts";
import { loadFeatureSettings, saveFeatureSettings } from "./explore/featureSettings";
import { SettingsModal } from "./SettingsModal";
import { WavyDropMascot } from "./components/WavyDropMascot";
import { WavyAppSplash, WavyRouteLoader } from "./components/WavyAppSplash";
import { openAskWavy, useGlobalWavyState } from "./lib/wavyStateBus";
import { startAccountDevicePresence } from "./lib/connectedDevices";
import { readDeviceBatteryStatus } from "./explore/batteryStatus";
import {
  cacheGoogleProviderToken,
  DRIVE_AUTH_PENDING_KEY,
  getOrCreateWayoraDriveFolder,
  verifyGoogleDriveTokenScope,
} from "./explore/googleDriveSos";
import { LiquidNavbar, NimbusIcons } from "./components/ui/liquid-glass-navbar.tsx";
import { supabase } from "./supabase";
import { useWayoraTheme } from "./theme";
import "./styles.css";
import "./mobile-ui.css";
class RouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <main style={{ maxWidth: 520, margin: "120px auto 40px", padding: 24, color: "#e6edf3", textAlign: "center" }}>
          <h2 style={{ marginBottom: 8 }}>Something tripped this view</h2>
          <p style={{ opacity: 0.75, fontSize: 14, marginBottom: 18 }}>
            {this.state.error?.message || "Unexpected interface error"}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" className="primary compact" onClick={() => window.location.reload()}>
              Reload View
            </button>
            <a className="secondary" href="/explore">Return to Explore</a>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

const nav = [
  ["Core idea", "discover"],
  ["Scoring", "formula"],
  ["How it works", "how"],
  ["Honest evidence", "community"],
];

const HOME_NAV_ITEMS = [
  { label: "Overview", href: "#top", icon: NimbusIcons.home, fx: "glow" },
  { label: "Features", href: "#launch-film", icon: NimbusIcons.drop, fx: "drop" },
  { label: "Scoring", href: "#formula", icon: NimbusIcons.globe, fx: "spin" },
  { label: "Community", href: "/community", icon: NimbusIcons.user, fx: "wave" },
  { label: "Safety", href: "/safety", icon: NimbusIcons.shield, fx: "pop" },
];

const ROUTE_NAV_ITEMS = [
  { label: "Overview", href: "/#top", icon: NimbusIcons.home, fx: "glow" },
  { label: "Features", href: "/#launch-film", icon: NimbusIcons.drop, fx: "drop" },
  { label: "Scoring", href: "/#formula", icon: NimbusIcons.globe, fx: "spin" },
  { label: "Community", href: "/community", icon: NimbusIcons.user, fx: "wave" },
  { label: "Safety", href: "/safety", icon: NimbusIcons.shield, fx: "pop" },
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
    [authMode, setAuthMode] = useState("signin"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [status, message] = useState(""),
    [user, setUser] = useState(null),
    [busy, working] = useState(false),
    [profileOpen, setProfileOpen] = useState(false),
    [profileSaved, setProfileSaved] = useState(false),
    [safetyConfig, setSafetyConfig] = useState(() => loadSafetyConfig("")),
    [profileEditorOpen, setProfileEditorOpen] = useState(false),
    wavyGlobalState = useGlobalWavyState(),
    [profileDraft, setProfileDraft] = useState(null),
    [enableSafeTrackAfterSave, setEnableSafeTrackAfterSave] = useState(false),
    [profileError, setProfileError] = useState(""),
    [profileSaving, setProfileSaving] = useState(false),
    [profileFocusGuardian, setProfileFocusGuardian] = useState(false),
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
  const [homeNavIdx, setHomeNavIdx] = useState(0);
  const [theme, setTheme] = useWayoraTheme();
  const [homeScrolled, setHomeScrolled] = useState(false);
  const homeNavLockUntilRef = useRef(0);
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
    const sync = () => setSafetyConfig(loadSafetyConfig(user?.id || ""));
    sync();
    window.addEventListener("wayora-safety-config-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("wayora-safety-config-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, [user?.id]);

  const backStateRef = useRef({});
  backStateRef.current = {
    profileEditorOpen,
    profileOpen,
    open,
    modal,
  };
  useEffect(() => {
    window.WAYORA_HANDLE_ANDROID_BACK = () => {
      const s = backStateRef.current;
      if (s.profileEditorOpen) {
        setProfileEditorOpen(false);
        setEnableSafeTrackAfterSave(false);
        return true;
      }
      if (s.profileOpen) {
        setProfileOpen(false);
        return true;
      }
      if (s.open) {
        menu(false);
        return true;
      }
      if (s.modal) {
        show("");
        dialog.current?.close?.();
        return true;
      }
      const ev = new CustomEvent("wayora:android-back", { cancelable: true });
      window.dispatchEvent(ev);
      if (ev.defaultPrevented) return true;
      const openPopupClose = document.querySelector(".maplibregl-popup-close-button");
      if (openPopupClose && typeof openPopupClose.click === "function") {
        openPopupClose.click();
        return true;
      }
      return false;
    };
    return () => {
      delete window.WAYORA_HANDLE_ANDROID_BACK;
    };
  }, []);

  useEffect(() => {
    const onOpenEditor = (event) => openProfileEditor({ tab: "profile", ...(event.detail || {}) });
    const onOpenSettings = (event) => openProfileEditor({ tab: "profile", ...(event.detail || {}) });
    window.addEventListener("wayora:open-profile-editor", onOpenEditor);
    window.addEventListener("wayora:open-settings", onOpenSettings);
    return () => {
      window.removeEventListener("wayora:open-profile-editor", onOpenEditor);
      window.removeEventListener("wayora:open-settings", onOpenSettings);
    };
  }, [user?.id, profile]);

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
  const safetyEnabled = Boolean(
    safetyConfig.enabled &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(safetyConfig.guardianEmail || "").trim()),
  );

  const [profileSettingsTab, setProfileSettingsTab] = useState("profile");

  function openProfileEditor(options = {}) {
    const config = loadSafetyConfig(user?.id || "");
    setSafetyConfig(config);
    setProfileDraft({
      ...profile,
      fullName: profile.fullName || profileDisplayName,
      email: user?.email || profile.email || "",
      guardianName: config.guardianName || "",
      guardianEmail: config.guardianEmail || "",
      senderName: config.senderName || "",
    });
    setProfileSettingsTab(options.tab || (options.focusGuardian ? "safetrack" : "profile"));
    setEnableSafeTrackAfterSave(Boolean(options.enableSafeTrack));
    setProfileFocusGuardian(Boolean(options.focusGuardian));
    setProfileError(options.message || "");
    setProfileEditorOpen(true);
    setProfileOpen(false);
  }

  function toggleSafeTrack() {
    if (!user?.id) return;
    const config = loadSafetyConfig(user.id);
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(config.guardianEmail || "").trim());
    if (!safetyEnabled && !valid) {
      openProfileEditor({
        enableSafeTrack: true,
        focusGuardian: true,
        message: "Add a valid guardian email before turning SafeTrack on.",
      });
      return;
    }
    const saved = saveSafetyConfig({ ...config, enabled: !safetyEnabled }, user.id);
    setSafetyConfig(saved);
  }

  async function submitProfileEditor(event) {
    event.preventDefault();
    if (!profileDraft) return;
    const guardianEmail = String(profileDraft.guardianEmail || "").trim();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail);
    if (enableSafeTrackAfterSave && !valid) {
      setProfileError("Enter a valid guardian email to turn SafeTrack on.");
      setProfileFocusGuardian(true);
      return;
    }
    setProfileSaving(true);
    try {
      const nextProfile = {
        ...profile,
        fullName: String(profileDraft.fullName || "").trim() || profileDisplayName,
        email: user?.email || profile.email || "",
        gender: profileDraft.gender || "Prefer not to say",
        commuterTag: profileDraft.commuterTag || "Daily Commuter",
      };
      const currentSafety = loadSafetyConfig(user?.id || "");
      const nextSafety = saveSafetyConfig(
        {
          ...currentSafety,
          guardianName: String(profileDraft.guardianName || "").trim(),
          guardianEmail,
          senderName: String(profileDraft.senderName || "").trim(),
          enabled: valid && (enableSafeTrackAfterSave || currentSafety.enabled),
        },
        user?.id || "",
      );
      setProfile(nextProfile);
      setSafetyConfig(nextSafety);
      localStorage.setItem("wayora_comm_profile_v1", JSON.stringify(nextProfile));
      if (supabase && user) {
        try {
          await supabase
            .from("community_profiles")
            .upsert({
              user_id: user.id,
              full_name: nextProfile.fullName,
              email: nextProfile.email,
              avatar_url: profileAvatar,
              gender: nextProfile.gender,
              commuter_tag: nextProfile.commuterTag,
              updated_at: new Date().toISOString(),
            });
        } catch {
          /* ignore */
        }
      }
      setProfileEditorOpen(false);
      setEnableSafeTrackAfterSave(false);
      setProfileError("");
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2200);
    } finally {
      setProfileSaving(false);
    }
  }
  useEffect(() => {
    const sub = supabase?.auth.onAuthStateChange(async (_, s) => {
      try {
        setUser(s?.user);
        if (s?.provider_token) {
          cacheGoogleProviderToken(s);
          let pendingRaw = null;
          try {
            pendingRaw = localStorage.getItem(DRIVE_AUTH_PENDING_KEY);
          } catch {
            pendingRaw = null;
          }
          if (pendingRaw) {
            try {
              localStorage.removeItem(DRIVE_AUTH_PENDING_KEY);
            } catch {
              /* ignore */
            }
            const ok = await verifyGoogleDriveTokenScope(s.provider_token);
            if (ok) {
              try {
                await getOrCreateWayoraDriveFolder(s.provider_token, { shareWithLink: true });
              } catch {
                /* folder will be ensured on first upload */
              }
              const curr = loadFeatureSettings(s.user?.id || "");
              saveFeatureSettings({ ...curr, enableGoogleDriveSosRecording: true }, s.user?.id || "");
              setRemoteToast("Google Drive connected & WAYORA SOS folder linked.");
            }
          }
        }
      } catch (err) {
        console.warn("[Auth] Handled state sync error safely:", err?.message || err);
      }
    });
    const onUnhandledRejection = (ev) => {
      const msg = String(ev?.reason?.message || ev?.reason || "");
      if (/AbortError|Failed to fetch|NetworkError|ChunkLoadError|ResizeObserver/i.test(msg)) {
        ev.preventDefault();
      }
    };
    const onVisibility = () => {
      document.documentElement.classList.toggle("wayora-hidden", Boolean(document.hidden));
    };
    onVisibility();
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    document.addEventListener("visibilitychange", onVisibility);
    // Register persistent tile-caching Service Worker on mobile/desktop web browsers only
    // (Android native WebView uses MapTileCache.java L1 RAM + L2 Flash instead).
    if (
      typeof window !== "undefined" &&
      !window.WayoraNative &&
      "serviceWorker" in navigator &&
      (window.location.protocol === "https:" || window.location.hostname === "localhost")
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onScroll = () =>
      document.body.classList.toggle("scrolled", scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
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
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      document.removeEventListener("visibilitychange", onVisibility);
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

        const flowId =
          callback.searchParams.get("sb_flow_id") ||
          localStorage.getItem("wayora_native_oauth_flow_id_v1") ||
          undefined;
        const { error } = await supabase.auth.exchangeCodeForSession(
          code,
          flowId ? { flowId } : undefined,
        );
        if (error) throw error;
        localStorage.removeItem("wayora_native_oauth_flow_id_v1");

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
        localStorage.removeItem("wayora_native_oauth_flow_id_v1");
        show("Log in");
        message(
          error instanceof Error
            ? error.message
            : "Google sign-in could not be completed.",
        );
      }
    };

    window.WAYORA_COMPLETE_NATIVE_GOOGLE = async (token, nonce) => {
      try {
        const { error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token,
          nonce,
        });
        if (error) throw error;
        const savedPath = localStorage.getItem("wayora_native_oauth_return_path_v1");
        localStorage.removeItem("wayora_native_oauth_return_path_v1");
        localStorage.removeItem("wayora_native_oauth_flow_id_v1");
        if (savedPath && savedPath !== window.location.pathname) {
          window.location.replace(savedPath);
        } else {
          dialog.current?.close();
        }
      } catch (error) {
        localStorage.removeItem("wayora_native_oauth_return_path_v1");
        message(
          error instanceof Error
            ? error.message
            : "Google sign-in could not be completed.",
        );
      } finally {
        working(false);
      }
    };

    window.WAYORA_NATIVE_GOOGLE_ERROR = (errText) => {
      working(false);
      message(errText || "Google sign-in could not be completed.");
    };

    return () => {
      delete window.WAYORA_COMPLETE_NATIVE_AUTH;
      delete window.WAYORA_COMPLETE_NATIVE_GOOGLE;
      delete window.WAYORA_NATIVE_GOOGLE_ERROR;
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
        if (!pos?.coords) return;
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
      // Use low-power network/fused positioning for ambient SafeTrack presence.
      // High-accuracy hardware GNSS is reserved exclusively for active navigation or SOS.
      const nativeNavActive = Boolean(window.WayoraNative?.isNavigationTrackingActive?.());
      if (!nativeNavActive) {
        navigator.geolocation.getCurrentPosition(
          pushPos,
          () => {},
          { enableHighAccuracy: false, maximumAge: 60000, timeout: 7000 },
        );
        heartbeatId = setInterval(() => {
          if (document.hidden || window.WayoraNative?.isNavigationTrackingActive?.()) return;
          navigator.geolocation.getCurrentPosition(
            pushPos,
            () => {
              if (lastPos) pushPos(lastPos);
            },
            { enableHighAccuracy: false, maximumAge: 90000, timeout: 9000 },
          );
        }, 3 * 60 * 1000);
      }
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
  const [remoteGpsBanner, setRemoteGpsBanner] = useState(null);
  const stopRemoteGpsRef = useRef(null);
  useEffect(() => {
    if (!user?.id || !user?.email || window.location.pathname === "/lab-remote") {
      return undefined;
    }
    let watchId = null;
    let broadcaster = null;
    let activeSid = "";
    let activeNative = false;
    let lastBattery = { level: null, charging: false };
    let lastCoords = null;
    let presenceHandle = null;

    const refreshBattery = async () => {
      try {
        lastBattery = await readDeviceBatteryStatus();
      } catch {
        /* ignore */
      }
    };
    refreshBattery();

    const stopRemoteGps = () => {
      if (watchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      broadcaster?.stop();
      broadcaster = null;
      if (activeNative && typeof window !== "undefined" && window.WayoraNative?.stopNativeDistressStream) {
        try {
          window.WayoraNative.stopNativeDistressStream();
        } catch {
          /* ignore */
        }
      }
      activeNative = false;
      activeSid = "";
      setRemoteGpsBanner(null);
      presenceHandle?.updateState({ gpsActive: false, remoteGpsActive: false });
    };
    stopRemoteGpsRef.current = stopRemoteGps;

    const startRemoteGps = async (requestedSid = "") => {
      const sid = requestedSid || getOrCreateSafetySessionId(user.id);
      activeSid = sid;
      await refreshBattery();
      const travelerName =
        loadSafetyConfig(user.id).senderName?.trim() ||
        user.user_metadata?.full_name ||
        user.email.split("@")[0] ||
        "Wayora Commuter";
      setRemoteGpsBanner({ sid, startedAt: Date.now() });
      presenceHandle?.updateState({
        gpsActive: true,
        remoteGpsActive: true,
        activeSid: sid,
        batteryPct: lastBattery.level,
        isCharging: lastBattery.charging,
      });

      // On Android native app, spin up GPS-only foreground service so tracking stays alive in background
      const sbUrl = import.meta.env?.VITE_SUPABASE_URL || "";
      const sbKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || "";
      if (
        !activeNative &&
        sbUrl &&
        sbKey &&
        typeof window !== "undefined" &&
        typeof window.WayoraNative?.startNativeDistressStream === "function"
      ) {
        try {
          window.WayoraNative.startNativeDistressStream(
            sid,
            sbUrl,
            sbKey,
            false,
            false,
            true,
            "battery",
          );
          activeNative = true;
        } catch {
          activeNative = false;
        }
      }

      if (!broadcaster) {
        broadcaster = createLiveTrackBroadcaster(sid);
      }
      if (typeof navigator !== "undefined" && navigator.geolocation && watchId === null) {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            if (!pos?.coords) return;
            const coords = [pos.coords.longitude, pos.coords.latitude];
            lastCoords = coords;
            broadcaster?.push({
              travelerName,
              destinationLabel: "Remote GPS Activated",
              ownerEmail: user.email,
              coords,
              offRouteMetres: 0,
              thresholdMeters: loadSafetyConfig(user.id).deviationMeters || 500,
              speedMs: pos.coords.speed,
              accuracyM: pos.coords.accuracy,
              batteryPct: lastBattery.level,
              isCharging: lastBattery.charging,
            });
            presenceHandle?.updateState({
              gpsActive: true,
              remoteGpsActive: true,
              activeSid: sid,
              lastCoords: coords,
              batteryPct: lastBattery.level,
              isCharging: lastBattery.charging,
            });
          },
          () => {},
          { enableHighAccuracy: !lastBattery.isCritical, maximumAge: lastBattery.isCritical ? 15000 : 5000, timeout: 15000 },
        );
      }
    };

    presenceHandle = startAccountDevicePresence({
      user,
      getState: () => {
        const cfg = loadSafetyConfig(user.id);
        return {
          travelerName:
            cfg.senderName?.trim() ||
            user.user_metadata?.full_name ||
            user.email.split("@")[0] ||
            "Wayora Commuter",
          activeSid: activeSid || getOrCreateSafetySessionId(user.id),
          gpsActive: Boolean(watchId !== null || (cfg.enabled && cfg.includeLiveLocation)),
          remoteGpsActive: Boolean(watchId !== null),
          batteryPct: lastBattery.level,
          isCharging: lastBattery.charging,
          lastCoords,
        };
      },
      onCommand: (cmd) => {
        if (cmd?.action === "start_gps") {
          startRemoteGps(cmd.sessionId || "");
        } else if (cmd?.action === "stop_gps") {
          stopRemoteGps();
        }
      },
    });

    const batInterval = setInterval(async () => {
      if (typeof document !== "undefined" && document.hidden && watchId === null) return;
      await refreshBattery();
      presenceHandle?.updateState({
        batteryPct: lastBattery.level,
        isCharging: lastBattery.charging,
      });
    }, 120_000);

    return () => {
      clearInterval(batInterval);
      stopRemoteGpsRef.current = null;
      stopRemoteGps();
      presenceHandle?.stop();
    };
  }, [user?.id, user?.email]);
  const [bootReady, setBootReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setBootReady(true), 240);
    return () => window.clearTimeout(id);
  }, []);
  const [remoteToast, setRemoteToast] = useState(null);
  useEffect(() => {
    if (!user?.id || window.location.pathname === "/lab-remote" || window.location.pathname === "/track") {
      return undefined;
    }
    const conn = connectRemoteDemoChannel(user.id, {
      role: "receiver",
      onTrigger: (payload) => {
        const action = payload?.action;
        const label = payload?.params?.label || action;
        setRemoteToast({ label, at: Date.now() });
        setTimeout(() => {
          setRemoteToast((cur) => (cur && Date.now() - cur.at >= 3400 ? null : cur));
        }, 3500);

        if (action === "ping_device") {
          const native = Boolean(window.WayoraNative);
          const detail = native
            ? `Android Native OK · queue=${window.WayoraNative.getQueuedSafeTrackCount?.() ?? 0} · 2W=${window.WayoraNative.isRoadSensorRunning?.() ?? false}`
            : `Web session OK on ${window.location.pathname}`;
          conn.sendAck(payload.triggerId, action, "executed", detail);
          return;
        }
        if (action === "nav_to_explore") {
          conn.sendAck(payload.triggerId, action, "executed", "Navigating to /explore");
          if (window.location.pathname !== "/explore") {
            window.location.assign("/explore");
          }
          return;
        }
        if (action === "nav_open_settings") {
          openProfileEditor({ tab: "monitoring" });
          conn.sendAck(payload.triggerId, action, "executed", "Opened Settings (Monitoring)");
          return;
        }
        if (action === "vehicle_open_scanner" && window.WayoraNative?.launchVehiclePlateScanner) {
          window.WayoraNative.launchVehiclePlateScanner();
          conn.sendAck(payload.triggerId, action, "executed", "Launched CameraX + ML Kit scanner");
          return;
        }
        if (action === "acoustic_start_native" && window.WayoraNative?.startAcousticSensing) {
          window.WayoraNative.startAcousticSensing(true);
          conn.sendAck(payload.triggerId, action, "executed", "Started native acoustic sensing");
          return;
        }
        if (action === "road_start_native" && window.WayoraNative?.startRoadConditionSensing) {
          const started = window.WayoraNative.startRoadConditionSensing();
          conn.sendAck(payload.triggerId, action, "executed", started ? "Started 2W SensorManager" : "2W sensors unavailable");
          return;
        }
        if (action === "wake_word_simulate" || action === "wavy_wake_hindi") {
          const cmd =
            action === "wavy_wake_hindi"
              ? "mere aas paas khuli medical shop dikhao"
              : String(payload?.params?.command || "take me to nearest open shop quickly");
          window.WAYORA_WAKE_WORD_TRIGGERED?.(`Hey Wavy ${cmd}`, cmd);
          conn.sendAck(payload.triggerId, action, "executed", `Simulated "Hey Wavy ${cmd}"`);
          return;
        }
        if (action === "bring_app_foreground") {
          window.WayoraNative?.bringAppToForeground?.("/explore");
          window.dispatchEvent(new CustomEvent("wayora:resume-active-nav"));
          conn.sendAck(payload.triggerId, action, "executed", "Requested native foreground + map resume");
          return;
        }

        window.dispatchEvent(new CustomEvent(DEMO_TRIGGER_EVENT, { detail: payload }));
        const onExplore = window.location.pathname === "/explore";
        conn.sendAck(
          payload.triggerId,
          action,
          "executed",
          onExplore
            ? `Executed "${label}" on /explore`
            : `Dispatched "${label}" (open /explore for map layers)`
        );
      },
    });
    return () => conn.disconnect?.();
  }, [user?.id]);

  // Clear legacy client-side Gemini key. Wake detection uses Android speech recognition;
  // Wavy Live credentials are short-lived, one-use tokens minted server-side.
  useEffect(() => {
    try {
      localStorage.removeItem("wayora_gemini_api_key_v1");
    } catch {
      /* ignore */
    }
  }, []);

  // Global "Hey Wayora" Wake-Word Bridge (Android Native Service + Browser SpeechRecognition fallback)
  useEffect(() => {
    const handleWakeTrigger = (transcript = "", command = "") => {
      const cleanCmd = String(command || "").trim();
      setRemoteToast({ label: `Hey Wayora heard${cleanCmd ? `: "${cleanCmd}"` : " — listening"}`, at: Date.now() });
      setTimeout(() => {
        setRemoteToast((cur) => (cur && Date.now() - cur.at >= 3400 ? null : cur));
      }, 3500);

      try {
        sessionStorage.setItem("wayora_pending_wake_cmd", cleanCmd);
        sessionStorage.setItem("wayora_pending_wake_at", String(Date.now()));
      } catch {
        /* ignore */
      }
      if (window.location.pathname !== "/explore") {
        window.location.assign("/explore");
        return;
      }
      window.dispatchEvent(
        new CustomEvent("wayora:wake-word-triggered", {
          detail: { transcript: String(transcript || ""), command: cleanCmd },
        }),
      );
    };

    window.WAYORA_WAKE_WORD_TRIGGERED = handleWakeTrigger;
    window.WAYORA_WAKE_WORD_STATE = (st) => {
      if (st === "stopped_by_user" || st === "permission_denied") {
        const cur = loadFeatureSettings(user?.id || "");
        if (cur.enableWakeWordWayora) {
          saveFeatureSettings({ ...cur, enableWakeWordWayora: false }, user?.id || "");
        }
      }
    };

    let webRec = null;
    let webWakeEnabled = false;
    const syncWakeMode = () => {
      const f = loadFeatureSettings(user?.id || "");
      webWakeEnabled = Boolean(f.enableWakeWordWayora);
      if (window.WayoraNative?.startWakeWordService) {
        const running = Boolean(window.WayoraNative.isWakeWordRunning?.());
        if (webWakeEnabled && !running) window.WayoraNative.startWakeWordService();
        else if (!webWakeEnabled && running) window.WayoraNative.stopWakeWordService();
        return;
      }
      // Browser fallback when desktop/mobile browser enabled it in Settings
      if (webRec) {
        try {
          webRec.stop();
        } catch {
          /* ignore */
        }
        webRec = null;
      }
      if (webWakeEnabled && typeof window !== "undefined") {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SR) {
          try {
            webRec = new SR();
            webRec.continuous = true;
            webRec.interimResults = true;
            webRec.lang = "en-IN";
            webRec.onresult = (ev) => {
              const latest = ev.results?.[ev.results.length - 1];
              const txt = latest?.[0]?.transcript || "";
              const m = /(?:hey\s+|ok(?:ay)?\s+|hi\s+|hello\s+)?\b(?:wavy+ora|way+ora+|wavy+y*|vayora)\b(?:[,:\s]+(.*))?/i.exec(txt);
              if (m && latest?.isFinal) {
                handleWakeTrigger(txt, m[1] || "");
              }
            };
            webRec.onend = () => {
              if (webWakeEnabled) {
                setTimeout(() => {
                  try {
                    webRec?.start();
                  } catch {
                    /* ignore */
                  }
                }, 800);
              }
            };
            webRec.start();
          } catch {
            webRec = null;
          }
        }
      }
    };

    syncWakeMode();
    window.addEventListener("wayora-wake-setting-changed", syncWakeMode);
    window.addEventListener("wayora-feature-settings-changed", syncWakeMode);
    return () => {
      webWakeEnabled = false;
      window.removeEventListener("wayora-wake-setting-changed", syncWakeMode);
      window.removeEventListener("wayora-feature-settings-changed", syncWakeMode);
      if (webRec) {
        try {
          webRec.stop();
        } catch {
          /* ignore */
        }
      }
      if (window.WAYORA_WAKE_WORD_TRIGGERED === handleWakeTrigger) {
        delete window.WAYORA_WAKE_WORD_TRIGGERED;
      }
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
    const nativeBridge = window.WayoraNative;
    if (nativeBridge && typeof nativeBridge.startNativeGoogleSignIn === "function") {
      const safePath =
        redirectPath.startsWith("/") && !redirectPath.startsWith("//")
          ? redirectPath
          : "/explore";
      localStorage.setItem("wayora_native_oauth_return_path_v1", safePath);
      localStorage.removeItem("wayora_native_oauth_flow_id_v1");
      working(true);
      message("");
      try {
        if (nativeBridge.startNativeGoogleSignIn() === false) {
          working(false);
          localStorage.removeItem("wayora_native_oauth_return_path_v1");
          message("Google sign-in could not be started on this device.");
        }
      } catch (err) {
        working(false);
        localStorage.removeItem("wayora_native_oauth_return_path_v1");
        message(err?.message || "Google sign-in could not be started.");
      }
      return;
    }
    working(true);
    message("");
    try {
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

  async function submitEmailAuth(event) {
    event.preventDefault();
    if (!supabase) {
      message("Email sign-in is unavailable right now.");
      return;
    }
    const cleanEmail = email.trim();
    working(true);
    message("");
    try {
      if (authMode === "signup") {
        const redirectTo = isNativeApp
          ? "wayora://auth/callback"
          : window.location.origin + window.location.pathname;
        if (isNativeApp) {
          localStorage.removeItem("wayora_native_oauth_flow_id_v1");
          localStorage.setItem("wayora_native_oauth_return_path_v1", "/explore");
        }
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { emailRedirectTo: redirectTo },
        });
        if (error) throw error;
        setPassword("");
        if (data?.session) {
          dialog.current?.close();
        } else {
          setAuthMode("signin");
          message("Check your email to confirm your account, then sign in here.");
        }
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) throw error;
      setPassword("");
      dialog.current?.close();
    } catch (error) {
      message(error?.message || "Email sign-in could not be completed.");
    } finally {
      working(false);
    }
  }
  const path = window.location.pathname;
  const isExplore = path === "/explore";
  React.useLayoutEffect(() => {
    if (!isExplore) {
      document.documentElement.classList.remove("wayora-native-map-active");
      try {
        window.WayoraNative?.setNativeMapEnabled?.(false);
      } catch {
        /* ignore */
      }
    }
  }, [isExplore]);
  const isTrafficDemo = path === "/traffic-demo";
  const isCommunity = path === "/community";
  const isSafety = path === "/safety";
  const isTrack = path === "/track";
  const isLandingTest = path === "/landing-test";
  const isLabRemote = path === "/lab-remote";
  const isHome = !isExplore && !isTrafficDemo && !isCommunity && !isSafety && !isTrack && !isLandingTest && !isLabRemote;

  useEffect(() => {
    const cls = document.body.classList;
    cls.toggle("route-explore", isExplore);
    cls.toggle("route-track", isTrack);
    cls.toggle("route-community", isCommunity);
    cls.toggle("route-safety", isSafety);
    cls.toggle("route-home", isHome);
    cls.toggle("route-traffic", isTrafficDemo);
    cls.toggle("nav-locked", open);
  }, [isExplore, isTrack, isCommunity, isSafety, isHome, isTrafficDemo, open]);

  useEffect(() => {
    if (!isHome || typeof window === "undefined") {
      setHomeScrolled(false);
      return undefined;
    }
    let raf = 0;
    const syncHomeNav = () => {
      raf = 0;
      const scrolledNow = window.scrollY > 48;
      setHomeScrolled((cur) => (cur === scrolledNow ? cur : scrolledNow));
      if (Date.now() < homeNavLockUntilRef.current) return;
      const mid = window.innerHeight * 0.42;
      const formulaTrack = document.querySelector(".ci-scroll-track");
      const launchTrack = document.getElementById("launch-film");
      let next = 0;
      if (formulaTrack && formulaTrack.getBoundingClientRect().top <= mid) {
        next = 2;
      } else if (launchTrack && launchTrack.getBoundingClientRect().top <= mid) {
        next = 1;
      }
      setHomeNavIdx((cur) => (cur === next ? cur : next));
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(syncHomeNav);
    };
    syncHomeNav();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, [isHome]);

  const activeNavItems = isHome ? HOME_NAV_ITEMS : ROUTE_NAV_ITEMS;
  const activeNavIdx = isHome ? homeNavIdx : isCommunity ? 3 : isSafety ? 4 : -1;
  const useFloatingChrome = isExplore || isCommunity || isSafety || (isHome && homeScrolled);
  const logoHref = isHome ? "#top" : isNativeApp ? "/explore" : "/#top";

  const navLogoLink = (extraClass = "") => (
    <a
      className={`nav__logo wl-header-logo${extraClass}`}
      href={logoHref}
      aria-label="WAYORA home"
      onClick={() => {
        if (isHome) setHomeNavIdx(0);
        menu(false);
      }}
    >
      <svg width="24" height="24" viewBox="0 0 36 36" aria-hidden="true">
        <path fill="#c5f36a" d="M2 6h7l3 15 5-10h6L12 32H7zm19 18L30 5h6L22 32h-6z" />
      </svg>
      WAYORA
    </a>
  );

  const navActionsContent = (pillClass = "") => (
    <div className="nav__actions wl-header-actions">
      <button
        type="button"
        className={`wl-theme-toggle${pillClass}`}
        aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
        title={theme === "light" ? "Dark mode" : "Light mode"}
        onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      >
        {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
      </button>
      {user ? (
        <div className="top-profile-wrap" ref={profileWrapRef}>
          <button
            type="button"
            className={`top-profile-pill${pillClass}`}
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
            <div className="top-profile-popover">
              <div className="top-pop-head">
                <div>
                  <strong>{profileDisplayName}</strong>
                  <small>{profile.email || user.email}</small>
                </div>
                <span className="top-verified-pill">
                  <CheckCircle2 size={12} />{" "}
                  {user.app_metadata?.provider === "google" ? "Google" : "Email"}
                </span>
              </div>
              <div className="profile-readonly-summary">
                <span>{profile.gender || "Prefer not to say"}</span>
                <span>{profile.commuterTag || "Daily Commuter"}</span>
              </div>
              <div className="profile-action-row">
                <button
                  type="button"
                  className="profile-edit-action"
                  onClick={() => openProfileEditor({ tab: "profile" })}
                >
                  {profileSaved ? "Saved ✓" : "Edit profile"}
                </button>
                <button
                  type="button"
                  className="profile-edit-action"
                  onClick={() => openProfileEditor({ tab: "monitoring" })}
                >
                  Settings
                </button>
              </div>
              <div className="profile-safety-control">
                <span>SafeTrack</span>
                <button
                  type="button"
                  className={`profile-safety-toggle${safetyEnabled ? " is-on" : ""}`}
                  aria-pressed={safetyEnabled}
                  onClick={toggleSafeTrack}
                >
                  {safetyEnabled ? "On" : "Off"}
                </button>
              </div>
              <div className="profile-theme-control" role="group" aria-label="Appearance mode">
                <span>Appearance</span>
                <div className="profile-theme-segmented">
                  <button
                    type="button"
                    className={`profile-theme-opt${theme === "light" ? " is-active" : ""}`}
                    aria-pressed={theme === "light"}
                    onClick={() => setTheme("light")}
                  >
                    <Sun size={12} /> Light
                  </button>
                  <button
                    type="button"
                    className={`profile-theme-opt${theme === "dark" ? " is-active" : ""}`}
                    aria-pressed={theme === "dark"}
                    onClick={() => setTheme("dark")}
                  >
                    <Moon size={12} /> Dark
                  </button>
                </div>
              </div>
              <div className="top-pop-footer">
                <span className="profile-safety-caption">
                  {safetyEnabled ? "Guardian alerts enabled" : "Guardian alerts paused"}
                </span>
                <button
                  type="button"
                  className="top-signout-btn"
                  onClick={() => supabase?.auth.signOut().then(() => window.location.reload())}
                >
                  <LogOut size={13} /> Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          className={`wl-signin-btn${pillClass}`}
          onClick={() => show("Log in")}
        >
          Sign in
        </button>
      )}
      {!isExplore && (
        <a
          className={`btn btn--primary wl-home-cta${pillClass}`}
          href="/explore"
        >
          Route map
        </a>
      )}
      {useFloatingChrome && (
        <button
          type="button"
          className="wl-mobile-toggle wl-explore-glass-pill"
          aria-expanded={open}
          aria-label={open ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => menu((v) => !v)}
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
      )}
    </div>
  );

  return (
    <>
      {!isTrack && <WavyAppSplash />}
      {useFloatingChrome ? (
        <div
          className={`explore-floating-chrome${isHome ? " is-home-scrolled" : ""}${open ? " is-open" : ""}`}
          role="navigation"
          aria-label={isExplore ? "Route map primary navigation" : "WAYORA floating navigation"}
        >
          {navLogoLink(" wl-explore-glass-pill")}
          <div className="wl-home-nav-center">
            <LiquidNavbar
              items={activeNavItems}
              active={activeNavIdx}
              tone="dark"
              onChange={(idx) => {
                if (isHome) {
                  homeNavLockUntilRef.current = Date.now() + 900;
                  setHomeNavIdx(idx);
                }
              }}
            />
          </div>
          {navActionsContent(" wl-explore-glass-pill")}
        </div>
      ) : (
        <header className={`nav wl-home-header wl-unified-header${open ? " is-open" : ""}`}>
          <div className="wrap nav__bar wl-home-bar">
            {isHome && <a className="skip-link" href="#top">Skip to content</a>}
            {navLogoLink()}
            <div className="wl-home-nav-center">
              <LiquidNavbar
                items={activeNavItems}
                active={activeNavIdx}
                tone="dark"
                onChange={(idx) => {
                  if (isHome) {
                    homeNavLockUntilRef.current = Date.now() + 900;
                    setHomeNavIdx(idx);
                  }
                }}
              />
            </div>
            {navActionsContent()}
            <button
              type="button"
              className="wl-mobile-toggle"
              aria-expanded={open}
              aria-label={open ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => menu((v) => !v)}
            >
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </header>
      )}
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
              <button
                type="button"
                className="mobile-drawer-link-btn"
                onClick={() => {
                  menu(false);
                  if (user) openProfileEditor({ tab: "permissions" });
                  else show("Log in");
                }}
              >
                <ShieldCheck size={16} /> Settings &amp; App Permissions
              </button>
              <a href="/traffic-demo" aria-current={isTrafficDemo ? "page" : undefined} onClick={() => menu(false)}>
                <ArrowUpRight size={16} /> Live Traffic Sandbox
              </a>
            </div>
            {!isNativeApp && (
              <div className="mobile-drawer-section">
                <small>{isHome ? "On This Page" : "Platform Overview"}</small>
                {(isHome
                  ? [
                      ["Overview", "#top", 0],
                      ["Features & Launch Film", "#launch-film", 1],
                      ["Scoring Rubric", "#formula", 2],
                      ["Core Corridor Engine", "#discover", 2],
                      ["FAQs", "#faq", 2],
                    ]
                  : nav.map(([label, id], i) => [label, "/#" + id, i])
                ).map(([label, href, idx]) => (
                  <a
                    key={href}
                    href={href}
                    onClick={() => {
                      if (isHome && idx <= 2) {
                        homeNavLockUntilRef.current = Date.now() + 900;
                        setHomeNavIdx(idx);
                      }
                      menu(false);
                    }}
                  >
                    {label}
                  </a>
                ))}
              </div>
            )}
            <div className="mobile-drawer-section">
              <small>Account</small>
              {user ? (
                <>
                  <button
                    type="button"
                    className="mobile-drawer-link-btn"
                    onClick={() => {
                      menu(false);
                      openProfileEditor({ tab: "profile" });
                    }}
                  >
                    <Sparkles size={16} /> {profileDisplayName} · Profile
                  </button>
                  <button
                    type="button"
                    className="mobile-drawer-link-btn"
                    onClick={() => {
                      menu(false);
                      supabase?.auth.signOut().then(() => window.location.reload());
                    }}
                  >
                    <LogOut size={16} /> Sign out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="mobile-drawer-link-btn"
                  onClick={() => {
                    menu(false);
                    show("Log in");
                  }}
                >
                  <Sparkles size={16} /> Sign in / Create account
                </button>
              )}
            </div>
            <div className="mobile-drawer-section">
              <small>Appearance</small>
              <div className="mobile-drawer-theme-row" role="group" aria-label="Appearance mode">
                <button
                  type="button"
                  className={`mobile-drawer-theme-btn${theme === "light" ? " is-active" : ""}`}
                  aria-pressed={theme === "light"}
                  onClick={() => setTheme("light")}
                >
                  <Sun size={14} /> Light
                </button>
                <button
                  type="button"
                  className={`mobile-drawer-theme-btn${theme === "dark" ? " is-active" : ""}`}
                  aria-pressed={theme === "dark"}
                  onClick={() => setTheme("dark")}
                >
                  <Moon size={14} /> Dark
                </button>
              </div>
            </div>
          </aside>
        </>
      )}
      <RouteErrorBoundary>
        {!bootReady ? null : isExplore ? (
          <React.Suspense fallback={<WavyRouteLoader state="routing" />}>
            <Explorer user={user} login={() => show("Log in")} />
          </React.Suspense>
        ) : isTrafficDemo ? (
          <React.Suspense fallback={<WavyRouteLoader state="comparing" />}>
            <TrafficDemo />
          </React.Suspense>
        ) : isCommunity ? (
          <React.Suspense fallback={<WavyRouteLoader state="community" />}>
            <CommunityHub
              user={user}
              sharedProfile={profile}
              onSharedProfileChange={setProfile}
              onSignIn={() => show("Log in")}
            />
          </React.Suspense>
        ) : isSafety ? (
          <React.Suspense fallback={<WavyRouteLoader state="safe" />}>
            <SafetyGuard
              user={user}
              sharedProfile={profile}
              onSignIn={() => show("Log in")}
            />
          </React.Suspense>
        ) : isTrack ? (
          <React.Suspense fallback={<WavyRouteLoader state="navigating" />}>
            <LiveTrackView />
          </React.Suspense>
        ) : isLabRemote ? (
          <React.Suspense fallback={<WavyRouteLoader state="analyzing" />}>
            <RemoteDemoPage
              user={user}
              onSignIn={() => show("Log in")}
            />
          </React.Suspense>
        ) : isLandingTest ? (
          <React.Suspense fallback={<WavyRouteLoader state="searching" />}>
            <AnimatedDemoLanding
              user={user}
              theme={theme}
              onOpenDialog={(name) => show(name)}
            />
          </React.Suspense>
        ) : (
          <DemoLanding
            user={user}
            theme={theme}
            onOpenDialog={(name) => show(name)}
            onCommunityGoogleSignIn={() => signWithGoogle("/community")}
          />
        )}
      </RouteErrorBoundary>
      {isSafety && (
        <React.Suspense fallback={null}>
          <GeminiVoiceAssistant
            isMobile={typeof window !== "undefined" && window.innerWidth < 768}
            bottomOffset={78}
            wakeEnabled={Boolean(loadFeatureSettings(user?.id || "").enableWakeWordWayora)}
            getContext={() => ({
              activePage: isCommunity ? "community" : "safetrack",
              user: user?.email || null,
            })}
            onToolCall={async (name, args = {}) => {
              if (name === "open_navigation_screen" || name === "plan_route") {
                if (typeof window !== "undefined") window.location.assign("/explore");
                return { navigatingTo: "/explore" };
              }
              return { page: isCommunity ? "community" : "safetrack", args };
            }}
          />
        </React.Suspense>
      )}
      {remoteGpsBanner && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9998,
            display: "flex",
            alignItems: "center",
            gap: 10,
            background: "rgba(10, 24, 18, 0.94)",
            backdropFilter: "blur(10px)",
            border: "1px solid rgba(34, 197, 94, 0.55)",
            color: "#dcfce7",
            padding: "7px 12px",
            borderRadius: 999,
            fontSize: 12,
            fontWeight: 600,
            boxShadow: "0 10px 26px rgba(0,0,0,0.42)",
          }}
        >
          <span>● Live GPS sharing active (same-account request)</span>
          <button
            type="button"
            onClick={() => stopRemoteGpsRef.current?.()}
            style={{
              background: "rgba(239, 68, 68, 0.2)",
              color: "#fecaca",
              border: "1px solid rgba(239, 68, 68, 0.45)",
              borderRadius: 999,
              padding: "2px 9px",
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Stop
          </button>
        </div>
      )}
      {remoteToast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 84,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9999,
            background: "rgba(13, 21, 27, 0.92)",
            backdropFilter: "blur(10px)",
            border: "1px solid rgba(197, 251, 75, 0.45)",
            color: "#e6edf3",
            padding: "10px 16px",
            borderRadius: 999,
            fontSize: 13,
            boxShadow: "0 10px 28px rgba(0,0,0,0.4)",
            pointerEvents: "none",
          }}
        >
          {typeof remoteToast === "string" ? (
            remoteToast
          ) : (
            <>
              <strong style={{ color: "#c5fb4b" }}>Remote Demo Trigger:</strong>{" "}
              {remoteToast.label}
            </>
          )}
        </div>
      )}
      <SettingsModal
        open={Boolean(profileEditorOpen && profileDraft)}
        initialTab={profileSettingsTab}
        theme={theme}
        onChangeTheme={setTheme}
        onClose={() => {
          setProfileEditorOpen(false);
          setEnableSafeTrackAfterSave(false);
        }}
        user={user}
        profile={profile}
        profileDraft={profileDraft}
        setProfileDraft={setProfileDraft}
        profileFocusGuardian={profileFocusGuardian}
        enableSafeTrackAfterSave={enableSafeTrackAfterSave}
        profileSaving={profileSaving}
        profileError={profileError}
        onSubmitProfile={submitProfileEditor}
      />
      <dialog
        aria-label={modal}
        ref={dialog}
        className={!user && (modal === "Log in" || modal === "Join the community") ? "native-auth" : undefined}
        onClick={(e) => {
          if (!user && e.target === dialog.current) dialog.current?.close();
        }}
        onClose={() => {
          show("");
          setAuthMode("signin");
          setPassword("");
          message("");
        }}
      >
        <button
          aria-label="Close dialog"
          className="close"
          onClick={() => dialog.current.close()}
        >
          <X />
        </button>
        {!( !user && (modal === "Log in" || modal === "Join the community") ) && (
          <h3>
            {user && ["Log in", "Join the community"].includes(modal)
              ? "Your account"
              : modal}
          </h3>
        )}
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
        ) : modal === "Log in" || modal === "Join the community" ? (
          <section className="native-auth-shell">
            <div className="native-auth-brand">
              <span className="native-auth-mark" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 36 36">
                  <path fill="#c5f36a" d="M2 6h7l3 15 5-10h6L12 32H7zm19 18L30 5h6L22 32h-6z" />
                </svg>
              </span>
              <span>WAYORA</span>
            </div>
            <p className="native-auth-kicker">YOUR NEXT JOURNEY STARTS HERE</p>
            <h2>{authMode === "signup" ? "Create your account" : "Welcome back"}</h2>
            <p className="native-auth-intro">
              Sign in to save journeys and stay connected to your Wayora tools.
            </p>
            <button
              className="secondary google-login native-google-login"
              disabled={busy}
              onClick={() => signWithGoogle()}
            >
              Continue with Google
            </button>
            <div className="native-auth-divider">
              <span>or continue with email</span>
            </div>
            <form className="native-auth-form" onSubmit={submitEmailAuth}>
              <label htmlFor="wayora-auth-email">Email address</label>
              <input
                id="wayora-auth-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <label htmlFor="wayora-auth-password">Password</label>
              <input
                id="wayora-auth-password"
                type="password"
                autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                placeholder={authMode === "signup" ? "At least 6 characters" : "Your password"}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button className="primary native-email-submit" type="submit" disabled={busy}>
                {busy ? "Please wait…" : authMode === "signup" ? "Create account" : "Sign in with email"}
              </button>
            </form>
            <button
              className="native-auth-switch"
              type="button"
              disabled={busy}
              onClick={() => {
                setAuthMode((m) => (m === "signup" ? "signin" : "signup"));
                message("");
              }}
            >
              {authMode === "signup"
                ? "Already have an account? Sign in"
                : "New to Wayora? Create an account"}
            </button>
            <p className="native-auth-status" role="status" aria-live="polite">
              {status}
            </p>
          </section>
        ) : (
          <button
            className="secondary google-login"
            disabled={busy}
            onClick={() => signWithGoogle()}
          >
            Continue with Google
          </button>
        )}
        {!(modal === "Log in" || modal === "Join the community") && <p role="status">{status}</p>}
      </dialog>
      <nav className={`mobile-bottom-nav${isNativeApp ? " native-app-nav" : ""}`} aria-label="Mobile bottom navigation">
        <a href="/explore" aria-current={isExplore ? "page" : undefined}>
          <Map size={18} />
          <span>Map</span>
        </a>
        <a href="/community" aria-current={isCommunity ? "page" : undefined}>
          <Users size={18} />
          <span>Community</span>
        </a>
        <div className="mobile-wavy-orb-slot">
          <button
            type="button"
            className={`mobile-wavy-orb-btn state-${wavyGlobalState}`}
            onClick={() => openAskWavy({})}
            aria-label="Ask Wavy AI companion"
          >
            <span className="mobile-wavy-orb-ring" aria-hidden="true">
              <WavyDropMascot size={30} state={wavyGlobalState} fullBody withHalo />
            </span>
            <span>Wavy</span>
          </button>
        </div>
        <a href="/safety" aria-current={isSafety || isTrack ? "page" : undefined}>
          <ShieldCheck size={18} />
          <span>SafeTrack</span>
        </a>
        <button
          type="button"
          className={`mobile-bnav-btn${profileEditorOpen ? " is-active" : ""}`}
          aria-pressed={profileEditorOpen}
          onClick={() => openProfileEditor({ tab: "all" })}
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
      </nav>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
