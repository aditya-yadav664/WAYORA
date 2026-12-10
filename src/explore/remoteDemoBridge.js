import { supabase } from "../supabase";

/**
 * Remote Demo Control Bridge (unlisted /lab-remote page <-> Android App / Web).
 * Uses Supabase Realtime Broadcast + Presence scoped to `user.id` so only
 * devices signed into the exact same WAYORA account can communicate.
 */

export const DEMO_TRIGGER_EVENT = "wayora:demo-trigger";

export const DEMO_TRIGGER_CATALOG = [
  {
    group: "Device & App Controls",
    items: [
      {
        id: "ping_device",
        label: "Ping Linked Device",
        desc: "Checks round-trip latency and native Android bridge capabilities.",
        badge: "Sync",
      },
      {
        id: "nav_to_explore",
        label: "Open Explore Map",
        desc: "Navigates the linked device straight to /explore.",
        badge: "Route",
      },
      {
        id: "nav_open_settings",
        label: "Open Glassy Settings (Monitoring)",
        desc: "Opens the split-pane Settings modal on the Voice & Sensors tab.",
        badge: "UI",
      },
      {
        id: "bring_app_foreground",
        label: "Bring Phone App to Map Directions",
        desc: "Tests Wavy / notification resume bringing Android WAYORA onto /explore with live directions.",
        badge: "Android",
      },
      {
        id: "sos_start_hd",
        label: "Start Background SOS (HD Video + Mic + GPS)",
        desc: "Starts native background Guardian stream in 480p smooth video mode (works minimized/screen off).",
        badge: "SOS HD",
      },
      {
        id: "sos_gps_only_battery",
        label: "Switch Guardian to GPS Only (Battery Saver)",
        desc: "Turns off Camera & Mic mid-stream while keeping background GPS tracking active.",
        badge: "Battery",
      },
      {
        id: "sos_stop_all",
        label: "Stop Active Guardian Stream",
        desc: "Stops DistressStreamService and restores normal standby mode.",
        badge: "SOS Stop",
      },
    ],
  },
  {
    group: "Phase 1 · Environmental Hazard & Weather",
    items: [
      {
        id: "hazard_waterlogging",
        label: "Inject Waterlogging Hazard",
        desc: "Places a corroborated waterlogging marker near the active route/map center.",
        badge: "Phase 1",
      },
      {
        id: "hazard_pothole",
        label: "Inject Severe Pothole Hazard",
        desc: "Places a verified pothole hazard & turns on the Hazards intel layer.",
        badge: "Phase 1",
      },
      {
        id: "weather_storm_alert",
        label: "Simulate Heavy Rain & Flood Dip",
        desc: "Updates the Map Weather HUD to heavy rain (18 mm/h) + low-lying flood alert.",
        badge: "Weather",
      },
    ],
  },
  {
    group: "Phase 2 · SafeTrack Offline & Keystore Vault",
    items: [
      {
        id: "safetrack_offline_drop",
        label: "Simulate Network Drop + Queue GPS",
        desc: "Queues an offline GPS fix into Android Keystore / SafeTrack queue.",
        badge: "Offline",
      },
      {
        id: "safetrack_offline_recover",
        label: "Simulate Recovery & Flush Queue",
        desc: "Logs network recovery and syncs queued SafeTrack events.",
        badge: "Sync",
      },
      {
        id: "vault_incident_marker",
        label: "Record Encrypted Vault Incident",
        desc: "Appends a user-triggered encrypted incident marker to the Vault.",
        badge: "Keystore",
      },
    ],
  },
  {
    group: "Phase 3 · Vehicle Verification & Deviation",
    items: [
      {
        id: "vehicle_open_scanner",
        label: "Launch CameraX Plate Scanner",
        desc: "Opens native CameraX + ML Kit OCR on Android (or Verify modal on web).",
        badge: "CameraX",
      },
      {
        id: "vehicle_confirm_demo_cab",
        label: "Associate Demo Cab (KA-03-MW-4821)",
        desc: "Links a confirmed demo auto/cab plate to the active journey.",
        badge: "Phase 3",
      },
      {
        id: "vehicle_route_deviation",
        label: "Trigger Vehicle Route Deviation",
        desc: "Fires a 340m off-route deviation alert on the map & SafeTrack HUD.",
        badge: "Alert",
      },
    ],
  },
  {
    group: "Phase 4 · Acoustic Street Activity",
    items: [
      {
        id: "acoustic_start_native",
        label: "Start On-Device Acoustic Sensing",
        desc: "Starts Android AudioRecord / acoustic classifier on the phone.",
        badge: "Mic",
      },
      {
        id: "acoustic_burst_crowd",
        label: "Send Crowd Ambience Observation",
        desc: "Dispatches a 0.86-confidence crowd ambience reading & opens Acoustic layer.",
        badge: "Phase 4",
      },
      {
        id: "acoustic_burst_loud",
        label: "Send Unusually Loud Alert",
        desc: "Dispatches a 0.91-confidence unusually loud acoustic reading.",
        badge: "Alert",
      },
    ],
  },
  {
    group: "Phase 5 · Passive 2W Road-Condition",
    items: [
      {
        id: "road_start_native",
        label: "Start 2W Motion Sensor Monitor",
        desc: "Starts Android Accelerometer + Gyroscope road-anomaly monitoring.",
        badge: "Sensors",
      },
      {
        id: "road_pothole_anomaly",
        label: "Inject Corroborated 2W Pothole",
        desc: "Dispatches a 2.9G pothole anomaly & enables Road-Condition layer.",
        badge: "Phase 5",
      },
      {
        id: "road_speed_breaker",
        label: "Inject Speed Breaker Anomaly",
        desc: "Dispatches an unmarked speed breaker sensor detection.",
        badge: "Phase 5",
      },
    ],
  },
  {
    group: "Phase 6 · Co-Ride Protection",
    items: [
      {
        id: "coride_open_modal",
        label: "Open Co-Ride Protection Modal",
        desc: "Opens the shared auto/cab session & QR invite screen.",
        badge: "Phase 6",
      },
      {
        id: "coride_arrival_event",
        label: "Simulate Co-Rider Arrival",
        desc: "Shows a Co-Ride arrival update (other passenger arrived; your trip continues).",
        badge: "Co-Ride",
      },
    ],
  },
  {
    group: "Wavy AI Co-Pilot & Route Warnings",
    items: [
      {
        id: "gemini_welfare_dark_offroute",
        label: "Wavy Suspicion Check-In + SOS Escalation",
        desc: "Wavy asks aloud if you're okay in a dark off-route zone; auto-emails Guardian + starts SOS stream if unanswered in 25s.",
        badge: "Wavy Safety",
      },
      {
        id: "speed_breaker_ahead",
        label: "Test Speed-Breaker Ahead Voice Warning",
        desc: "Triggers a spoken 'Caution: suspected speed breaker 100 m ahead' alert & adds route anomaly marker.",
        badge: "Ahead AI",
      },
      {
        id: "gemini_weather_hazard_brief",
        label: "Wavy Hazard & Weather Briefing",
        desc: "Prompts Wavy to warn aloud about active hazards, rain, and 2W bumps ahead.",
        badge: "Wavy Voice",
      },
      {
        id: "wake_word_simulate",
        label: "Simulate 'Hey Wavy' Voice Wake",
        desc: "Simulates saying 'Hey Wavy take me to nearest open shop' and wakes Wavy AI.",
        badge: "Wake Wavy",
      },
      {
        id: "wavy_wake_hindi",
        label: "Simulate Hindi 'Hey Wavy' Command",
        desc: "Tests multilingual speed: 'Mere aas paas open medical shop dikhao'.",
        badge: "Hindi",
      },
    ],
  },
];

export function getDeviceDescriptor() {
  const isNative = Boolean(window.WayoraNative);
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  return {
    deviceId: getStableDeviceId(),
    platform: isNative ? "android-app" : isMobile ? "web-mobile" : "web-desktop",
    label: isNative
      ? "WAYORA Android App"
      : isMobile
        ? "Mobile Browser"
        : "Desktop Browser",
    nativeBridge: isNative,
    path: typeof window !== "undefined" ? window.location.pathname : "/",
    updatedAt: Date.now(),
  };
}

function getStableDeviceId() {
  try {
    const key = "wayora_remote_device_id";
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = `dev-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `dev-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * Connects to the per-user Supabase Realtime channel for sending or receiving
 * remote demo triggers.
 */
export function connectRemoteDemoChannel(userId, { onTrigger, onAck, onPresence, role = "receiver" } = {}) {
  if (!userId) return () => {};
  const channelName = `wayora-demo-remote-${userId}`;
  const descriptor = { ...getDeviceDescriptor(), role };
  let bc = null;
  let channel = null;

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(channelName);
      bc.onmessage = (ev) => {
        const data = ev.data;
        if (!data || data.senderId === descriptor.deviceId) return;
        if (data.kind === "trigger") onTrigger?.(data);
        if (data.kind === "ack") onAck?.(data);
      };
    } catch {
      bc = null;
    }
  }

  if (supabase) {
    channel = supabase.channel(channelName, {
      config: {
        broadcast: { self: false },
        presence: { key: descriptor.deviceId },
      },
    });

    channel
      .on("broadcast", { event: "demo_trigger" }, ({ payload }) => {
        if (payload && payload.senderId !== descriptor.deviceId) {
          onTrigger?.(payload);
        }
      })
      .on("broadcast", { event: "demo_ack" }, ({ payload }) => {
        if (payload && payload.senderId !== descriptor.deviceId) {
          onAck?.(payload);
        }
      })
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const peers = [];
        Object.values(state).forEach((entries) => {
          (entries || []).forEach((entry) => {
            if (entry.deviceId !== descriptor.deviceId) peers.push(entry);
          });
        });
        onPresence?.(peers);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          try {
            await channel.track({ ...descriptor, path: window.location.pathname, updatedAt: Date.now() });
          } catch {
            // Presence tracking is best-effort
          }
        }
      });
  }

  return {
    deviceId: descriptor.deviceId,
    async sendTrigger(action, params = {}) {
      const payload = {
        kind: "trigger",
        triggerId: `trg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: descriptor.deviceId,
        senderLabel: descriptor.label,
        action,
        params,
        sentAt: Date.now(),
      };
      if (bc) {
        try {
          bc.postMessage(payload);
        } catch {
          // ignore
        }
      }
      if (channel) {
        await channel.send({ type: "broadcast", event: "demo_trigger", payload });
      }
      return payload;
    },
    async sendAck(triggerId, action, status, detail) {
      const payload = {
        kind: "ack",
        triggerId,
        action,
        status,
        detail,
        senderId: descriptor.deviceId,
        deviceLabel: descriptor.label,
        nativeBridge: Boolean(window.WayoraNative),
        path: window.location.pathname,
        ackAt: Date.now(),
      };
      if (bc) {
        try {
          bc.postMessage(payload);
        } catch {
          // ignore
        }
      }
      if (channel) {
        await channel.send({ type: "broadcast", event: "demo_ack", payload });
      }
    },
    disconnect() {
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
      if (channel && supabase) {
        supabase.removeChannel(channel).catch(() => {});
      }
    },
  };
}
