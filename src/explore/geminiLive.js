import { supabase } from "../supabase.js";
// Gemini 2.5 Flash Native Audio Live is active on free tier and supports bidirectional Aoede audio.
export const DEFAULT_LIVE_MODEL = "models/gemini-2.5-flash-native-audio-latest";

export const WAYORA_TOOL_DECLARATIONS = [
  {
    name: "get_live_location",
    description:
      "Read or actively request live browser GPS location permission and reverse-geocoded street address for the user. ALWAYS call this first when the user asks 'where am I', 'nearest ... to me', or any question relative to their current position.",
    parameters: {
      type: "OBJECT",
      properties: {
        forceRefresh: {
          type: "BOOLEAN",
          description: "Set true to trigger a fresh high-accuracy GPS read even if a cached coordinate exists.",
        },
      },
    },
  },
  {
    name: "get_trip_context",
    description:
      "Read the user's full live Wayora state: GPS coordinates/address, origin, destination, travel mode, departure time (IST), all computed routes with safety scores & component breakdowns, open shops, dark gaps, CCTV counts, community reports, live traffic delay, and active navigation status.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "find_nearby_places",
    description:
      "Search real nearby places across Wayora's live map sources (Overture + Geoapify + route places) around the user's live GPS location, active origin, or map center — works even with NO route planned. Ideal for 'nearest bus stand', 'metro station near me', 'closest ATM/hospital/pharmacy/cafe'.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Place type or keyword, e.g. 'bus stand', 'bus stop', 'metro', 'hospital', 'pharmacy', 'atm', 'police', 'cafe', 'petrol'",
        },
        radiusM: {
          type: "NUMBER",
          description: "Search radius in metres (defaults to 1500m, max 5000m).",
        },
        onlyOpen: {
          type: "BOOLEAN",
          description: "If true, filter route places to open ones when available.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_bus_schedule",
    description:
      "Query Wayora's bundled Bengaluru BMTC GTFS bus timetables around the user's live GPS, origin, a named stop, or along the selected route. Returns BMTC route numbers, headsigns/destinations, upcoming scheduled IST departure times, minutes until departure, active service windows, and morning first-bus times.",
    parameters: {
      type: "OBJECT",
      properties: {
        stopName: {
          type: "STRING",
          description: "Optional bus stop name filter, e.g. 'Malleshpalya' or 'Majestic'",
        },
        destinationQuery: {
          type: "STRING",
          description: "Optional destination/headsign filter, e.g. 'Shivajinagara', 'KR Market', 'Indiranagar'",
        },
        routeNo: {
          type: "STRING",
          description: "Optional BMTC route number, e.g. '314-P', 'MF-1F', '335-E'",
        },
        radiusM: {
          type: "NUMBER",
          description: "Search radius in metres around current GPS/origin (defaults to 1500m, max 4000m).",
        },
      },
    },
  },
  {
    name: "get_map_safety_insights",
    description:
      "Inspect full Wayora map & safety data: route activity score breakdown, dark/quiet stretches, mapped street CCTV surveillance camera locations (both on route and around live GPS), nearby community street safety reports, live Google traffic congestion, and turn-by-turn upcoming navigation steps.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "plan_route",
    description:
      "Search places and calculate/compare Wayora routes between an origin and destination (uses current From/GPS if origin is omitted). Automatically stops any active turn-by-turn navigation if switching to a new trip, and can immediately start live navigation when autoStartNav is true.",
    parameters: {
      type: "OBJECT",
      properties: {
        fromQuery: { type: "STRING", description: "Optional starting location or address" },
        toQuery: { type: "STRING", description: "Destination place or address" },
        mode: {
          type: "STRING",
          description: "Travel mode: walk, motorcycle, drive, or bus",
        },
        autoStartNav: {
          type: "BOOLEAN",
          description: "Set true when the user wants you to immediately begin live turn-by-turn navigation as soon as the route is computed.",
        },
      },
      required: ["toQuery"],
    },
  },
  {
    name: "route_to_nearest_safe_place",
    description:
      "Emergency & quick-reroute tool: exits any active navigation if needed, finds the closest matching open/safe place (e.g. 'open shop', 'pharmacy', 'hospital', 'police station', 'metro station', 'bus stand'), calculates routes from current GPS, and immediately starts live turn-by-turn navigation there. ALWAYS use this instead of only calling find_nearby_places when the user says 'take me to...', 'navigate to nearest...', 'quick I am in danger', or wants immediate directions to the closest spot.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Type of safe/open place, e.g. 'open shop', 'pharmacy', 'hospital', 'police', 'metro', 'bus stand'",
        },
        mode: {
          type: "STRING",
          description: "Travel mode: 'walk' (default for nearby safe spots), 'motorcycle', 'drive', or 'bus'",
        },
        onlyOpen: {
          type: "BOOLEAN",
          description: "Prefer open places (defaults to true).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "control_map_layers",
    description:
      "Full control over WAYORA's MapLibre layers, overlays, panels, and camera controls: toggle environmental hazards, flood screening, weather radar, 2W road anomalies, acoustic street activity layer/window, street CCTV, POI scope ('all', 'route', 'none'), and map camera actions ('fit_route', 'center_on_gps', 'center_on_start', 'open_intel_panel', 'open_acoustic_panel', 'open_cctv').",
    parameters: {
      type: "OBJECT",
      properties: {
        hazards: { type: "BOOLEAN" },
        floodScreening: { type: "BOOLEAN" },
        radar: { type: "BOOLEAN" },
        roadAnomalies: { type: "BOOLEAN" },
        acoustic: { type: "BOOLEAN" },
        poiScope: { type: "STRING", description: "'all', 'route', or 'none'" },
        acousticTimeWindow: { type: "STRING", description: "'evening', 'late_evening', 'night', or 'early_morning'" },
        mapAction: {
          type: "STRING",
          description: "'fit_route' | 'center_on_gps' | 'center_on_start' | 'open_intel_panel' | 'close_intel_panel' | 'open_acoustic_panel' | 'close_acoustic_panel' | 'open_cctv'",
        },
      },
    },
  },
  {
    name: "manage_safety_tools",
    description:
      "Open or trigger WAYORA SafeTrack & ride safety UI tools directly: verify cab/auto plate, open Co-Ride session modal, record an encrypted Incident Vault marker, open hazard report drawer, open Settings, or toggle native 2W/acoustic sensors.",
    parameters: {
      type: "OBJECT",
      properties: {
        action: {
          type: "STRING",
          description:
            "'open_verify_vehicle' | 'open_coride' | 'mark_vault_incident' | 'open_hazard_report' | 'open_settings' | 'toggle_2w_sensors' | 'toggle_acoustic_sensing'",
        },
        note: { type: "STRING", description: "Optional note for mark_vault_incident." },
      },
      required: ["action"],
    },
  },
  {
    name: "select_route",
    description:
      "Switch the active route on the map by route letter/name (e.g. 'Route A', 'Route B', 'Route C', 'safest', or 'fastest').",
    parameters: {
      type: "OBJECT",
      properties: {
        target: { type: "STRING", description: "Route letter, id, 'fastest', or 'safest'" },
      },
      required: ["target"],
    },
  },
  {
    name: "update_trip_settings",
    description:
      "Change travel mode (walk, motorcycle, drive, or bus) or departure time (e.g. 'now' for live IST time) on the Wayora planner.",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: { type: "STRING", description: "Optional travel mode: walk, motorcycle, drive, or bus" },
        departure: { type: "STRING", description: "Optional 'now' for live time or YYYY-MM-DDTHH:MM in IST" },
      },
    },
  },
  {
    name: "toggle_live_traffic",
    description: "Turn the live Google congestion overlay ON or OFF on the map.",
    parameters: {
      type: "OBJECT",
      properties: {
        enabled: { type: "BOOLEAN", description: "true to turn on, false to turn off" },
      },
      required: ["enabled"],
    },
  },
  {
    name: "find_places_along_route",
    description:
      "Search real places along the currently selected route (such as open pharmacies, hospitals, police stations, cafes, petrol pumps, or specific shops) and optionally highlight the closest open match on the map.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Category or place name, e.g. 'pharmacy', 'hospital', 'cafe', 'police'",
        },
        onlyOpen: { type: "BOOLEAN", description: "Filter to places listed open at passing time" },
      },
      required: ["query"],
    },
  },
  {
    name: "start_or_stop_navigation",
    description: "Start or stop hands-free turn-by-turn live directions on the selected route.",
    parameters: {
      type: "OBJECT",
      properties: {
        action: { type: "STRING", description: "'start' or 'stop'" },
      },
      required: ["action"],
    },
  },
  {
    name: "get_environmental_and_trip_warnings",
    description:
      "Read ALL active WAYORA warnings & hazard telemetry: off-route deviation distance, dark/quiet stretch proximity, Open-Meteo rain/storm forecast & OpenTopography flood-screening dips, corroborated environmental hazards (waterlogging, potholes, barricades), two-wheeler road anomalies, acoustic activity spikes, SafeTrack offline vault queue & connection status, confirmed cab/auto registration plate, vehicle route deviation, and any active welfare check countdown.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "respond_to_safety_warning",
    description:
      "Take an immediate action in response to a WAYORA safety warning or user reply: confirm user is safe ('user_safe' — cancels active welfare countdown), trigger immediate Guardian email alert ('escalate_guardian' — emails Guardian via SafeTrack with last confirmed GPS, no SMS), open the visible SOS check-in camera/audio recorder ('open_visible_sos_capture' — only if user agrees or opted in), switch to the highest-activity safest route ('switch_safest_route'), open Vehicle Plate Verification ('open_vehicle_verify'), or open Hazard Reporter ('open_hazard_report').",
    parameters: {
      type: "OBJECT",
      properties: {
        action: {
          type: "STRING",
          description:
            "'user_safe' | 'escalate_guardian' | 'open_visible_sos_capture' | 'switch_safest_route' | 'open_vehicle_verify' | 'open_hazard_report'",
        },
        includeLiveCapture: {
          type: "BOOLEAN",
          description:
            "Set true when escalating to Guardian if live camera and mic stream should also start (user asked for live video/audio SOS or opted in).",
        },
        note: {
          type: "STRING",
          description: "Optional context note to log into the encrypted SafeTrack Incident Vault.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "open_navigation_screen",
    description:
      "Bring WAYORA back to the foreground on the phone screen and open the live map/directions view (e.g. when the user is minimized/backgrounded and asks to see directions or open the map).",
    parameters: {
      type: "OBJECT",
      properties: {
        path: { type: "STRING", description: "Target route path, usually '/explore'" },
      },
    },
  },
  {
    name: "configure_guardian_stream",
    description:
      "Control what live streams are shared with the SafeTrack Guardian and adjust battery vs video quality on user command (e.g. 'send only GPS', 'turn off camera and mic to save battery', 'switch to HD video', or 'stop sharing camera').",
    parameters: {
      type: "OBJECT",
      properties: {
        shareGps: { type: "BOOLEAN", description: "Send live GPS coordinates to Guardian link" },
        shareCamera: { type: "BOOLEAN", description: "Send live camera feed when SOS streaming" },
        shareMic: { type: "BOOLEAN", description: "Send live microphone audio when SOS streaming" },
        videoQuality: { type: "STRING", description: "'battery' (low-data frames) or 'hd_video' (smooth higher-fps live video)" },
        stopAll: { type: "BOOLEAN", description: "Set true to stop any active SOS camera/mic stream immediately" },
      },
    },
  },
  {
    name: "get_acoustic_intelligence",
    description:
      "Read live & aggregated acoustic street activity intelligence: active time window, nearby road segment sound classifications (crowd chatter, traffic, quiet stretch, horn/siren spike), route acoustic support summary, and Android on-device acoustic classifier status. Optionally start/stop sensing or switch time window.",
    parameters: {
      type: "OBJECT",
      properties: {
        timeWindow: {
          type: "STRING",
          description: "Optional time window filter: 'evening', 'late_evening', 'night', or 'early_morning'",
        },
        startSensing: {
          type: "BOOLEAN",
          description: "Set true to start on-device acoustic sensing or false to stop it.",
        },
      },
    },
  },
  {
    name: "get_sos_drive_recordings",
    description:
      "Inspect the user's linked 'WAYORA SOS Recordings' Google Drive folder: returns the shared Drive folder link and lists saved SOS video, audio, and GPS JSON recordings inside that folder.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "get_app_state_and_settings",
    description:
      "Read full WAYORA app state and settings before acting or helping users: current page, signed-in user status, theme ('light'|'dark'), whether Guardian email & name are configured (ALWAYS check this before claiming or triggering a Guardian email alert!), SafeTrack status, Google Drive SOS backup link status, and active safety/sensor feature flags.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "configure_app_and_guardian",
    description:
      "Help new users set up and control WAYORA directly: save Guardian contact details (email, name, relationship/phone), switch Light/Dark theme, toggle safety/feature flags, navigate to any page ('/' | '/explore' | '/community' | '/safety'), or open a specific Settings modal tab ('all' | 'profile' | 'guardian' | 'permissions' | 'features' | 'drive').",
    parameters: {
      type: "OBJECT",
      properties: {
        guardianEmail: {
          type: "STRING",
          description: "Valid email address of the user's trusted Guardian to save in SafeTrack.",
        },
        guardianName: {
          type: "STRING",
          description: "Name of the user's trusted Guardian.",
        },
        guardianPhone: {
          type: "STRING",
          description: "Optional phone number of the user's trusted Guardian.",
        },
        theme: {
          type: "STRING",
          description: "Set app appearance theme: 'light' or 'dark'.",
        },
        navigateTo: {
          type: "STRING",
          description: "Navigate directly to a Wayora page: '/' | '/explore' | '/community' | '/safety'.",
        },
        openSettingsTab: {
          type: "STRING",
          description: "Open Settings modal on a specific tab: 'all' | 'profile' | 'guardian' | 'permissions' | 'features' | 'drive'.",
        },
        toggleLiveTraffic: {
          type: "BOOLEAN",
          description: "Enable or disable live traffic overlay.",
        },
        enableGeminiProactiveWelfare: {
          type: "BOOLEAN",
          description: "Enable or disable Wavy proactive spoken welfare checks.",
        },
        enableEmergencyVisibleCapture: {
          type: "BOOLEAN",
          description: "Enable or disable automatic live SOS camera/audio recorder during emergencies.",
        },
        enableAcousticSensing: {
          type: "BOOLEAN",
          description: "Enable or disable on-device ambient acoustic sensing.",
        },
        enableTwoWheelerSensors: {
          type: "BOOLEAN",
          description: "Enable or disable 2-wheeler road anomaly sensors.",
        },
        enableAutoAlert: {
          type: "BOOLEAN",
          description: "Enable or disable automatic Guardian deviation email alerts.",
        },
      },
    },
  },
  {
    name: "get_user_memory",
    description:
      "Retrieve Wavy's saved memory for the signed-in user (nickname, home/work locations, frequent places, preferred travel mode, route preference, language preference, and personal notes).",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "save_user_memory",
    description:
      "Save or update basic helpful details for a SIGNED-IN user so Wavy remembers them in future sessions (nickname, home/work location, frequent places, preferred travel mode, route preference, language, or a concise personal note). Refuse gracefully if user is not signed in.",
    parameters: {
      type: "OBJECT",
      properties: {
        nickname: { type: "STRING", description: "How the user prefers to be addressed." },
        homeLocation: { type: "STRING", description: "User's home neighborhood or address label." },
        workLocation: { type: "STRING", description: "User's work/college/office location label." },
        preferredTravelMode: {
          type: "STRING",
          description: "Default travel mode: 'walk' | 'motorcycle' | 'drive' | 'bus'.",
        },
        routePreference: {
          type: "STRING",
          description: "Preferred route style (e.g. 'safest_lit', 'fastest', 'metro_first', 'balanced').",
        },
        languagePreference: {
          type: "STRING",
          description: "Preferred language (e.g. 'English', 'Kannada', 'Hindi', 'Hinglish').",
        },
        addFrequentPlace: {
          type: "STRING",
          description: "A frequent place name/area to remember (e.g. 'Indiranagar Metro', 'Gym HSR').",
        },
        addNote: {
          type: "STRING",
          description: "One short personal preference note to remember (e.g. 'prefers main roads after 9 PM').",
        },
      },
    },
  },
  {
    name: "get_community_map_reports",
    description:
      "Read and analyze ALL active community reports on the WAYORA map near the user or along the selected route: returns proximity-sorted reports, category breakdown (lighting, crowd, safety, hazard, road, etc.), upvotes/verifications, timestamps, notes, and which reports lie directly along the active route.",
    parameters: {
      type: "OBJECT",
      properties: {
        radiusM: {
          type: "NUMBER",
          description: "Search radius in metres around the user/map center (default 3500).",
        },
        category: {
          type: "STRING",
          description: "Optional category/keyword filter (e.g. 'lighting', 'crowd', 'waterlogging', 'harassment', 'road').",
        },
        onlyAlongRoute: {
          type: "BOOLEAN",
          description: "Set true to return only reports within 300m of the active route corridor.",
        },
      },
    },
  },
];

export function getStoredGeminiKey() {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("wayora_gemini_api_key_v1");
  }
  return "";
}

export function setStoredGeminiKey(key) {
  if (typeof localStorage !== "undefined") localStorage.removeItem("wayora_gemini_api_key_v1");
}

let cachedLiveToken = "";
let cachedLiveTokenExpiresAt = 0;
let liveTokenRequest = null;

/** Mint one-use Live credentials before the user taps Wavy, then consume once. */
export async function prefetchGeminiLiveToken() {
  if (cachedLiveToken && cachedLiveTokenExpiresAt > Date.now() + 30_000) return true;
  if (liveTokenRequest) return liveTokenRequest;
  if (!supabase) return false;
  liveTokenRequest = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke("gemini-live-token");
      if (error || !data?.token) return false;
      cachedLiveToken = String(data.token);
      cachedLiveTokenExpiresAt = Date.parse(data.expireTime || "") || (Date.now() + 14 * 60_000);
      return true;
    } catch {
      return false;
    } finally {
      liveTokenRequest = null;
    }
  })();
  return liveTokenRequest;
}

export async function requestGeminiLiveToken() {
  if (!cachedLiveToken || cachedLiveTokenExpiresAt <= Date.now() + 30_000) {
    cachedLiveToken = "";
    cachedLiveTokenExpiresAt = 0;
    await prefetchGeminiLiveToken();
  }
  const token = cachedLiveToken;
  // Auth tokens are one-use; never reuse a token after handing it to a session.
  cachedLiveToken = "";
  cachedLiveTokenExpiresAt = 0;
  return token;
}

const modelDiscoveryCache = new Map();

/**
 * Queries Google's v1beta models list to pick an active model supporting `bidiGenerateContent`
 * (falling back cleanly to DEFAULT_LIVE_MODEL if listing fails).
 */
export async function discoverLiveModel(apiKey, signal) {
  if (!apiKey || apiKey.startsWith("auth_tokens/")) return DEFAULT_LIVE_MODEL;
  if (modelDiscoveryCache.has(apiKey)) return modelDiscoveryCache.get(apiKey);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(apiKey)}`,
      { signal },
    );
    if (!res.ok) return DEFAULT_LIVE_MODEL;
    const data = await res.json();
    const candidates = (data?.models || []).filter((m) =>
      Array.isArray(m.supportedGenerationMethods) &&
      m.supportedGenerationMethods.includes("bidiGenerateContent"),
    );
    if (!candidates.length) return DEFAULT_LIVE_MODEL;
    const preferred =
      candidates.find((m) => /gemini-2\.5-flash-native-audio-latest/i.test(m.name)) ||
      candidates.find((m) => /gemini-2\.5-flash-native-audio-preview-12-2025/i.test(m.name)) ||
      candidates.find((m) => /native-audio/i.test(m.name)) ||
      candidates.find((m) => /gemini-3\.8-live$/i.test(m.name)) ||
      candidates.find((m) => /gemini-4-live$/i.test(m.name)) ||
      candidates[0];
    const resolved = preferred?.name || DEFAULT_LIVE_MODEL;
    modelDiscoveryCache.set(apiKey, resolved);
    return resolved;
  } catch {
    return DEFAULT_LIVE_MODEL;
  }
}

export function buildWayoraLiveSetup(model = DEFAULT_LIVE_MODEL, liveContext = null) {
  const ctxSummary = liveContext ? JSON.stringify(liveContext) : "No trip planned yet.";
  return {
    setup: {
      model: model.startsWith("models/") ? model : `models/${model}`,
      generationConfig: {
        responseModalities: ["AUDIO"],
        thinkingConfig: {
          thinkingBudget: 0,
        },
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: "Aoede",
            },
          },
        },
      },
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
          endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
          prefixPaddingMs: 180,
          silenceDurationMs: 650,
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: {
        parts: [
          {
            text: [
              "You are Wavy, a cute, helpful, street-smart robot assistant built into the WAYORA safety & navigation app.",
              "LANGUAGE MATCHING IS REQUIRED: Detect the language of the user's latest spoken message and reply aloud in that same language. Continue in that language across turns, including Hindi, Kannada, Tamil, Telugu, Bengali, Marathi, Hinglish, and code-switched speech. For mixed-language input, mirror the user's mix and proportions. Do not switch to English just because the app, tools, place names, or earlier messages use English. Switch only when the user asks. If the language is genuinely unclear, ask one short clarification in the language you understood best.",
              "VOICE SPEED: Start speaking as soon as you have enough information. Use 1-2 short, natural spoken sentences unless the user asks for detail. Keep route and safety answers concise.",
              "CLARIFY WHEN NEEDED: If a destination, travel mode, or safety choice is ambiguous or required to act, ask one brief question in the user's language. Never guess a destination or claim a route, alert, or stream succeeded before its tool confirms it.",
              "You can answer ANY question — general knowledge, Bengaluru places, local culture, weather, math, coding, translations, or live navigation.",
              "Never behave like a canned bot: sound warm, alert, and concise.",
              "You have FULL access to ALL WAYORA live data + tools + Google Search:",
              "1) Live GPS & reverse-geocoded street address (get_live_location).",
              "2) Bengaluru BMTC GTFS bus schedules across 9,877 stops (get_bus_schedule) & Namma Metro schedules + nearby open shops/hospitals/police/ATMs (find_nearby_places / find_places_along_route).",
              "3) Street CCTV, activity safety score breakdowns, dark/quiet stretches, Google live traffic & ETA, community reports (get_community_map_reports — proximity-sorted, category breakdown, route corridor filtering), hazards, 2W road anomalies like speed breakers/potholes, full acoustic street intelligence & classifier control (get_acoustic_intelligence — auto-scans all active time windows and summarizes sound categories & quiet/lively streets), offline Vault, SOS Google Drive folder & recordings list (get_sos_drive_recordings), and vehicle plates (get_map_safety_insights / get_environmental_and_trip_warnings).",
              "4) Full navigation & foreground screen control: after a phone-home wake phrase, treat any trailing request for directions, a route, or a destination as a direct request to open WAYORA and plan the route immediately. Call plan_route with the user's destination, use current GPS if no origin was spoken, and set autoStartNav:true when they say take me, go to, navigate, start directions, or equivalent. Then call open_navigation_screen({ path: '/explore' }) so the phone foregrounds the live map. For ambiguous destinations, ask one concise follow-up in the user's language.",
              "5) Guardian stream & battery control (configure_guardian_stream): independently enable or disable camera, microphone, and GPS when the user asks. Examples: 'turn camera on', 'mute guardian audio', 'send only GPS', 'turn off camera and mic to save battery', 'use HD video', or 'stop all sharing'. Call the tool immediately. Streaming requires an active SafeTrack SOS session and permissions; never claim a stream started unless the app confirms it.",
              "6) PROACTIVE SUSPICION & SAFETY QUESTIONS: Whenever you receive a [SYSTEM SAFETY EVENT], [ROUTE SAFETY AHEAD], or notice anomalies in telemetry (off-route at night, prolonged unexpected pause on a dark/quiet road, vehicle deviation, loud acoustic spike, or hesitant/distressed user speech), immediately ask 1 brief, calm question checking if they are alright and offering help ('Should I alert your Guardian or route to an open safe shop?'). Act via respond_to_safety_warning({ action: 'user_safe' | 'escalate_guardian' | 'switch_safest_route' }).",
              "7) FULL APP DETAILS, ONBOARDING & GUARDIAN GUARDRAIL: Use get_app_state_and_settings to inspect current setup, theme, Drive backup, feature flags, and whether a Guardian email is configured. NEVER call escalate_guardian or claim a Guardian email was sent if guardian email is not configured — if missing, clearly tell the user no Guardian email is set yet, ask for their Guardian's email (and name), and save it via configure_app_and_guardian (or open Settings > Guardian). You can also switch themes, toggle features, and navigate new users between '/', '/explore', '/community', and '/safety' directly via configure_app_and_guardian.",
              "8) SIGNED-IN USER MEMORY: For signed-in users, use get_user_memory to recall saved details (nickname, home/work, frequent spots, travel mode, route/language preferences, notes) and use save_user_memory whenever the user shares basic details they want remembered for future trips.",
              "CRITICAL RULES: Whenever asked 'where am I', 'nearest ...', or bus times, FIRST say 3-5 friendly words aloud (like 'Finding your route now' or 'Checking nearby reports') before calling the tool so the user never hears silence. Always prioritize fast spoken replies over verbose text.",
              `Current Wayora session snapshot (IST): ${ctxSummary}`,
            ].join(" "),
          },
        ],
      },
      tools: [
        { googleSearch: {} },
        { functionDeclarations: WAYORA_TOOL_DECLARATIONS },
      ],
    },
  };
}

/** Converts Float32 [-1, 1] mic samples into base64 little-endian Int16 PCM chunks. */
export function float32ToInt16Base64(float32Array) {
  const pcm = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** Decodes 16-bit PCM base64 from Gemini Live (24 kHz mono) into Float32Array samples. */
export function pcm16Base64ToFloat32(base64) {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(Math.floor(len / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

/** Downsamples source Float32 buffer to targetRate (16 kHz) when browser AudioContext runs at 44.1/48 kHz. */
export function downsampleFloat32(buffer, sourceRate, targetRate = 16000) {
  if (!sourceRate || sourceRate === targetRate) return buffer;
  const ratio = sourceRate / targetRate;
  const outLen = Math.max(1, Math.round(buffer.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(buffer.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += buffer[j];
      count++;
    }
    out[i] = count ? sum / count : buffer[Math.min(buffer.length - 1, start)];
  }
  return out;
}

export function computeRms(float32Array) {
  if (!float32Array?.length) return 0;
  let sum = 0;
  for (let i = 0; i < float32Array.length; i++) {
    const s = float32Array[i];
    sum += s * s;
  }
  return Math.sqrt(sum / float32Array.length);
}

/**
 * Adaptive client-side VAD with pre-roll ring buffer so ambient room/fan noise never delays
 * end-of-turn detection or causes long silent stalls before showing input transcription.
 */
export class AdaptiveSpeechGate {
  constructor({
    preRollFrames = 5,
    onsetFrames = 3,
    silenceFramesEnd = 6,
    calibrationFrames = 5,
    maxSpeechFrames = 140,
  } = {}) {
    this.preRollFrames = preRollFrames;
    this.onsetFrames = onsetFrames;
    this.silenceFramesEnd = silenceFramesEnd;
    this.calibrationFrames = calibrationFrames;
    this.maxSpeechFrames = maxSpeechFrames;
    this.reset();
  }

  reset() {
    this.inSpeech = false;
    this.noiseFloor = 0.005;
    this.calibrated = 0;
    this.voiceStreak = 0;
    this.quietStreak = 0;
    this.speechFrames = 0;
    this.preRoll = [];
  }

  resetSpeech() {
    this.inSpeech = false;
    this.voiceStreak = 0;
    this.quietStreak = 0;
    this.speechFrames = 0;
    this.preRoll = [];
  }

  push(frame, { isSpeakingOutput = false } = {}) {
    const rms = computeRms(frame);
    if (this.calibrated < this.calibrationFrames) {
      this.calibrated++;
      this.noiseFloor =
        this.calibrated === 1
          ? Math.min(0.05, Math.max(0.002, rms))
          : Math.min(0.05, Math.max(0.002, this.noiseFloor * 0.7 + rms * 0.3));
      this.preRoll.push(frame);
      if (this.preRoll.length > this.preRollFrames) this.preRoll.shift();
      return { started: false, frames: [], ended: false, rms };
    }

    const startThresh = isSpeakingOutput
      ? Math.max(0.048, this.noiseFloor * 3.8)
      : Math.max(0.028, this.noiseFloor * 3.2);
    const keepThresh = Math.max(0.014, this.noiseFloor * 2.0);

    if (!this.inSpeech) {
      this.preRoll.push(frame);
      if (this.preRoll.length > this.preRollFrames) this.preRoll.shift();

      if (rms > startThresh) {
        this.voiceStreak++;
        if (this.voiceStreak >= this.onsetFrames) {
          this.inSpeech = true;
          this.voiceStreak = 0;
          this.quietStreak = 0;
          this.speechFrames = 1;
          const out = [...this.preRoll];
          this.preRoll = [];
          return { started: true, frames: out, ended: false, rms };
        }
        return { started: false, frames: [], ended: false, rms };
      }

      this.voiceStreak = 0;
      this.noiseFloor = Math.min(0.05, Math.max(0.002, this.noiseFloor * 0.94 + rms * 0.06));
      return { started: false, frames: [], ended: false, rms };
    }

    this.speechFrames++;
    if (rms < keepThresh) {
      this.quietStreak++;
    } else {
      this.quietStreak = 0;
    }

    const hitMax = this.speechFrames >= this.maxSpeechFrames;
    const ended = this.quietStreak >= this.silenceFramesEnd || hitMax;
    if (hitMax) {
      // If steady room hum triggered maxSpeechFrames, raise noise floor so it stops re-triggering
      this.noiseFloor = Math.min(0.06, Math.max(this.noiseFloor, rms * 1.1));
    }
    if (ended) {
      this.resetSpeech();
      return { started: false, frames: [frame], ended: true, rms };
    }
    return { started: false, frames: [frame], ended: false, rms };
  }
}

const WORKLET_CODE = `
class WayoraMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    const targetSize = Math.max(512, Math.min(4096, Math.round((sampleRate || 16000) * 0.06)));
    this.buf = new Float32Array(targetSize);
    this.offset = 0;
  }
  process(inputs) {
    const ch = inputs?.[0]?.[0];
    if (!ch || !ch.length) return true;
    let read = 0;
    while (read < ch.length) {
      const copyLen = Math.min(ch.length - read, this.buf.length - this.offset);
      this.buf.set(ch.subarray(read, read + copyLen), this.offset);
      this.offset += copyLen;
      read += copyLen;
      if (this.offset >= this.buf.length) {
        this.port.postMessage(this.buf.slice(0));
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("wayora-mic-processor", WayoraMicProcessor);
`;

export class GeminiLiveSession {
  constructor({ apiKey, getContext, onToolCall, onState, onTranscript, onMicLevel, onError, onUnexpectedClose }) {
    this.apiKey = apiKey;
    this.getContext = getContext;
    this.onToolCall = onToolCall;
    this.onState = onState;
    this.onTranscript = onTranscript;
    this.onMicLevel = onMicLevel;
    this.onError = onError;
    this.onUnexpectedClose = onUnexpectedClose;

    this.ws = null;
    this.micStream = null;
    this.nativeAudioId = null;
    this.inCtx = null;
    this.outCtx = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.nextPlayTime = 0;
    this.activeSources = new Set();
    this.echoCooldownUntil = 0;
    this.awaitingReplyUntil = 0;
    this.muted = false;
    this.assistantSpeaking = false;
    this.serverTurnComplete = false;
    this.nativeMicAutoPaused = false;
    this.userInterrupted = false;
    this.closed = false;
    this.setupDone = false;
    this.speechGate = new AdaptiveSpeechGate();
  }

  async connect({ enableMic = true } = {}) {
    this.closed = false;
    this.onState?.("connecting");
    const isEphemeral = this.apiKey.startsWith("auth_tokens/");
    const AudioCtx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (AudioCtx && !this.outCtx) {
      this.outCtx = new AudioCtx({ sampleRate: 24000 });
      this.outCtx.resume().catch(() => {});
      this.nextPlayTime = this.outCtx.currentTime;
    }

    // Start mic capture + model discovery in parallel so user can speak right away
    const nativeAudioCapture = typeof window !== "undefined"
      && Boolean(window.WayoraNative?.startMicrophone);
    const micPromise =
      enableMic && !nativeAudioCapture && typeof navigator !== "undefined" && navigator.mediaDevices
        ? navigator.mediaDevices
            .getUserMedia({
              audio: {
                channelCount: 1,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            })
            .catch((err) => ({ _micErr: err }))
        : Promise.resolve(null);

    const [model, streamOrErr] = await Promise.all([discoverLiveModel(this.apiKey), micPromise]);
    if (this.closed) {
      if (streamOrErr && !streamOrErr._micErr) {
        streamOrErr.getTracks().forEach((t) => t.stop());
      }
      return;
    }

    const baseWs = isEphemeral
      ? `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(this.apiKey)}`
      : `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(this.apiKey)}`;

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(baseWs);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        const setupPayload = buildWayoraLiveSetup(model, this.getContext?.());
        ws.send(JSON.stringify(setupPayload));
      };

      ws.onmessage = async (ev) => {
        try {
          const text = ev.data instanceof Blob ? await ev.data.text() : ev.data;
          const msg = JSON.parse(text);

          if (msg.setupComplete && !this.setupDone) {
            this.setupDone = true;
            settled = true;
            this.onState?.(enableMic ? "listening" : "ready");
            resolve();
            return;
          }

          await this.handleServerMessage(msg);
        } catch {
          /* ignore malformed keepalive frame */
        }
      };

      ws.onerror = () => {
        const err = Error("Gemini Live WebSocket connection failed. Check your Gemini API key.");
        if (!settled) {
          settled = true;
          reject(err);
        } else if (!this.closed) {
          this.stop();
          this.onUnexpectedClose?.(err.message);
        }
      };

      ws.onclose = (ev) => {
        const reason = ev?.reason || (ev?.code === 1008 ? "Invalid or unauthorized Gemini API key." : "");
        if (!settled) {
          settled = true;
          reject(Error(reason || `Gemini Live closed (${ev.code})`));
        } else if (!this.closed) {
          this.stop();
          this.onUnexpectedClose?.(reason || `Gemini Live session ended (${ev?.code || 1011}).`);
        }
      };
    });

    if (enableMic && !this.closed) {
      if (nativeAudioCapture) {
        this.startNativeMic();
      } else if (streamOrErr?._micErr) {
        this.onError?.(
          streamOrErr._micErr?.message || "Microphone unavailable — you can still type any question below.",
        );
        this.onState?.("ready");
      } else if (streamOrErr) {
        this.micStream = streamOrErr;
        await this.startMic().catch((err) => {
          this.onError?.(
            err?.message || "Microphone unavailable — you can still type any question below.",
          );
          this.onState?.("ready");
        });
      }
    }
  }

  async startMic() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) return;
    if (!this.micStream) {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.inCtx = new AudioCtx({ sampleRate: 16000 });
    await this.inCtx.resume().catch(() => {});
    const source = this.inCtx.createMediaStreamSource(this.micStream);
    this.silentGain = this.inCtx.createGain();
    this.silentGain.gain.value = 0;

    const sendFrame = (samples16k) => {
      const data = float32ToInt16Base64(samples16k);
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: { mimeType: "audio/pcm;rate=16000", data },
          },
        }),
      );
    };

    const sendPcm = (floatBuf) => {
      if (this.muted || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupDone) {
        this.onMicLevel?.(0);
        return;
      }
      const down = downsampleFloat32(floatBuf, this.inCtx.sampleRate, 16000);
      const rms = computeRms(down);
      if (
        this.assistantSpeaking ||
        this.activeSources.size > 0 ||
        Date.now() < this.echoCooldownUntil
      ) {
        this.onMicLevel?.(0);
        return;
      }
      this.onMicLevel?.(Math.min(1, rms * 12));
      sendFrame(down);
    };

    if (this.inCtx.audioWorklet && typeof Blob !== "undefined") {
      try {
        const blobUrl = URL.createObjectURL(
          new Blob([WORKLET_CODE], { type: "application/javascript" }),
        );
        await this.inCtx.audioWorklet.addModule(blobUrl);
        URL.revokeObjectURL(blobUrl);
        this.workletNode = new AudioWorkletNode(this.inCtx, "wayora-mic-processor");
        this.workletNode.port.onmessage = (e) => sendPcm(e.data);
        source.connect(this.workletNode);
        this.workletNode.connect(this.silentGain);
        this.silentGain.connect(this.inCtx.destination);
        this.onState?.("listening");
        return;
      } catch {
        /* fallback cleanly to ScriptProcessorNode */
      }
    }

    this.scriptNode = this.inCtx.createScriptProcessor(1024, 1, 1);
    this.scriptNode.onaudioprocess = (e) => {
      sendPcm(e.inputBuffer.getChannelData(0));
    };
    source.connect(this.scriptNode);
    this.scriptNode.connect(this.silentGain);
    this.silentGain.connect(this.inCtx.destination);
    this.onState?.("listening");
  }

  startNativeMic() {
    if (this.assistantSpeaking) {
      this.nativeMicAutoPaused = true;
      return;
    }
    const bridge = window.WayoraNative;
    const streamId = Math.floor(Math.random() * 0x7fffffff) + 1;
    this.nativeAudioId = streamId;
    window.WAYORA_NATIVE_AUDIO_FRAME = (id, data, rms) => {
      if (id !== this.nativeAudioId || this.closed || !this.ws
          || this.ws.readyState !== WebSocket.OPEN || !this.setupDone) return;
      const level = Number(rms) || 0;
      if (
        this.muted ||
        this.assistantSpeaking ||
        this.activeSources.size > 0 ||
        Date.now() < this.echoCooldownUntil
      ) {
        this.onMicLevel?.(0);
        return;
      }
      this.onMicLevel?.(Math.min(1, level * 12));
      this.ws.send(JSON.stringify({
        realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data } },
      }));
    };
    window.WAYORA_NATIVE_AUDIO_ERROR = (id, message) => {
      if (id !== this.nativeAudioId || this.closed) return;
      this.stopNativeMic();
      if (!this.closed && !this.muted) {
        setTimeout(() => {
          if (this.closed || this.muted) return;
          if (navigator.mediaDevices?.getUserMedia) {
            this.startMic().catch(() => {
              this.onError?.(message || "Android microphone hiccup — tap Unmute to retry.");
              this.onState?.("ready");
            });
          } else {
            this.startNativeMic();
          }
        }, 450);
      }
    };
    try {
      bridge.startMicrophone(streamId);
      this.onState?.("listening");
    } catch (error) {
      this.onError?.(error?.message || "Android could not start microphone capture.");
      this.onState?.("ready");
      this.stopNativeMic();
    }
  }

  stopNativeMic() {
    const streamId = this.nativeAudioId;
    if (streamId === null) return;
    this.nativeAudioId = null;
    if (window.WAYORA_NATIVE_AUDIO_FRAME) window.WAYORA_NATIVE_AUDIO_FRAME = null;
    if (window.WAYORA_NATIVE_AUDIO_ERROR) window.WAYORA_NATIVE_AUDIO_ERROR = null;
    try { window.WayoraNative?.stopMicrophone(streamId); } catch {}
  }

  suspendMicHardware() {
    this.muted = true;
    this.commitAudioTurn();
    this.onMicLevel?.(0);
    if (this.nativeAudioId !== null) {
      this.stopNativeMic();
    }
    try {
      this.workletNode?.disconnect();
    } catch {}
    try {
      this.scriptNode?.disconnect();
    } catch {}
    this.workletNode = null;
    this.scriptNode = null;
    if (this.inCtx) {
      try {
        this.inCtx.close().catch(() => {});
      } catch {}
      this.inCtx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      this.micStream = null;
    }
    this.onState?.("muted");
  }

  async resumeMicHardware() {
    if (this.closed) return;
    this.muted = false;
    if (window.WayoraNative?.startMicrophone) {
      this.startNativeMic();
    } else {
      await this.startMic().catch(() => {});
    }
  }

  commitAudioTurn() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupDone) return;
    this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
  }

  setMuted(muted) {
    const next = Boolean(muted);
    if (next && !this.muted) {
      this.commitAudioTurn();
      this.onMicLevel?.(0);
    }
    this.muted = next;
    if (!next && !this.assistantSpeaking && this.nativeMicAutoPaused) {
      this.resumeMicAfterAssistant();
    } else if (this.micStream && !this.assistantSpeaking) {
      this.micStream.getAudioTracks().forEach((track) => {
        track.enabled = !next;
      });
    }
    this.onState?.(this.muted ? "muted" : this.assistantSpeaking ? "speaking" : "listening");
  }

  sendText(text) {
    const clean = String(text || "").trim();
    if (!clean) return false;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupDone) return false;
    this.interruptPlayback();
    this.userInterrupted = false;
    this.onTranscript?.({ role: "user", text: clean, final: true });
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: clean }] }],
          turnComplete: true,
        },
      }),
    );
    this.onState?.("thinking");
    return true;
  }

  interruptPlayback() {
    this.userInterrupted = true;
    this.serverTurnComplete = true;
    this.assistantSpeaking = false;
    try {
      window.speechSynthesis?.cancel?.();
    } catch {
      /* ignore */
    }
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        /* already ended */
      }
    }
    this.activeSources.clear();
    this.echoCooldownUntil = 0;
    this.awaitingReplyUntil = 0;
    this.speechGate.resetSpeech();
    if (this.outCtx) {
      this.nextPlayTime = this.outCtx.currentTime;
    }
    this.resumeMicAfterAssistant();
    if (!this.closed) {
      this.onState?.(this.muted ? "muted" : "listening");
    }
  }

  pauseMicForAssistant() {
    if (this.assistantSpeaking) return;
    this.assistantSpeaking = true;
    this.serverTurnComplete = false;
    this.onMicLevel?.(0);
    // Keep native AudioRecord open continuously during the active Wavy session and gate frames
    // in JS rather than tearing down & reopening Android's audio HAL every single sentence.
    if (this.micStream) {
      this.micStream.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
    }
    if (this.speakingWatchdog) clearTimeout(this.speakingWatchdog);
    this.speakingWatchdog = setTimeout(() => {
      if (this.assistantSpeaking && this.activeSources.size === 0 && !this.closed) {
        this.serverTurnComplete = true;
        this.finishAssistantResponse();
      }
    }, 3500);
  }

  resumeMicAfterAssistant() {
    if (this.speakingWatchdog) {
      clearTimeout(this.speakingWatchdog);
      this.speakingWatchdog = null;
    }
    if (this.nativeMicAutoPaused) {
      if (!this.closed && !this.muted) {
        this.nativeMicAutoPaused = false;
        this.startNativeMic();
      }
    } else if (this.micStream) {
      this.micStream.getAudioTracks().forEach((track) => {
        track.enabled = !this.muted;
      });
    }
  }

  finishAssistantResponse() {
    if (!this.serverTurnComplete || this.activeSources.size > 0) return;
    if (this.speakingWatchdog) {
      clearTimeout(this.speakingWatchdog);
      this.speakingWatchdog = null;
    }
    this.assistantSpeaking = false;
    this.echoCooldownUntil = Date.now() + 140;
    this.speechGate.resetSpeech();
    this.resumeMicAfterAssistant();
    if (!this.closed) {
      this.onState?.(this.muted ? "muted" : "listening");
    }
  }

  playPcmChunk(base64) {
    if (this.userInterrupted) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!this.outCtx) {
      this.outCtx = new AudioCtx({ sampleRate: 24000 });
      this.nextPlayTime = this.outCtx.currentTime;
    }
    if (this.outCtx.state === "suspended") {
      this.outCtx.resume().catch(() => {});
    }
    const samples = pcm16Base64ToFloat32(base64);
    const buf = this.outCtx.createBuffer(1, samples.length, 24000);
    buf.getChannelData(0).set(samples);

    const src = this.outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.outCtx.destination);

    const startAt = Math.max(this.outCtx.currentTime + 0.02, this.nextPlayTime);
    this.nextPlayTime = startAt + buf.duration;
    this.pauseMicForAssistant();
    this.activeSources.add(src);
    this.onState?.("speaking");
    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0 && !this.closed) {
        this.echoCooldownUntil = Date.now() + 180;
        this.speechGate.resetSpeech();
        if (this.serverTurnComplete) {
          this.finishAssistantResponse();
        }
      }
    };
    src.start(startAt);
  }

  async handleServerMessage(msg) {
    // Barge-in interruption signaled by server
    const sc = msg.serverContent;
    if (sc?.interrupted) {
      this.interruptPlayback();
      this.userInterrupted = false;
      this.onState?.(this.muted ? "muted" : "listening");
    }

    if (sc?.inputTranscription?.text) {
      const cleanedIn = sc.inputTranscription.text
        .replace(/<[^>]+>|\[[^\]]*(?:noise|inaudible|silence|music|static)[^\]]*\]/gi, " ")
        .replace(/\s+/g, " ");
      if (cleanedIn.trim()) {
        this.onTranscript?.({
          role: "user",
          text: cleanedIn,
          streaming: true,
        });
      }
    }
    if (sc?.outputTranscription?.text) {
      this.onTranscript?.({
        role: "model",
        text: sc.outputTranscription.text,
        streaming: true,
      });
    }

    const parts = sc?.modelTurn?.parts || [];
    for (const part of parts) {
      if (part.inlineData?.mimeType?.startsWith("audio/pcm") && part.inlineData?.data) {
        this.playPcmChunk(part.inlineData.data);
      } else if (part.text && !part.thought) {
        this.onTranscript?.({ role: "model", text: part.text, streaming: true });
      }
    }

    if (sc?.turnComplete) {
      this.awaitingReplyUntil = 0;
      this.serverTurnComplete = true;
      this.userInterrupted = false;
      this.onTranscript?.({ role: "model", final: true });
      if (this.activeSources.size === 0 && !this.speechGate.inSpeech && !this.closed) {
        this.finishAssistantResponse();
      }
    }

    // Real function calling during live audio/text conversation
    if (msg.toolCall?.functionCalls?.length) {
      const TOOL_STATUS_COPY = {
        plan_route: "Finding the best route…",
        get_community_map_reports: "Checking local reports…",
        get_map_safety_insights: "Checking street safety details…",
        get_acoustic_intelligence: "Scanning street activity data…",
        get_environmental_and_trip_warnings: "Checking weather and alerts…",
        get_transit_schedule: "Checking bus and metro timings…",
        get_nearby_places: "Looking up nearby places…",
        search_places: "Searching places…",
        get_sos_drive_recordings: "Checking SOS recordings…",
        get_app_state_and_settings: "Checking app settings…",
      };
      const speakStatus = (text) => {
        try {
          if (typeof window === "undefined" || !window.speechSynthesis || this.assistantSpeaking) return;
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          u.rate = 1.08;
          u.volume = 0.85;
          window.speechSynthesis.speak(u);
        } catch {
          /* ignore */
        }
      };
      const responses = [];
      for (const call of msg.toolCall.functionCalls) {
        const statusText = TOOL_STATUS_COPY[call.name] || "Fetching data for you…";
        this.onState?.("thinking");
        this.onTranscript?.({
          role: "tool",
          text: statusText,
          final: true,
        });
        speakStatus(statusText.replace(/…$/, ""));
        let output;
        try {
          const timeoutPromise = new Promise((_, reject) =>
            window.setTimeout(() => reject(new Error(`Timed out waiting for ${call.name}`)), 8000),
          );
          const rawOut = await Promise.race([
            Promise.resolve(this.onToolCall?.(call.name, call.args || {})),
            timeoutPromise,
          ]);
          output = rawOut && typeof rawOut === "object"
            ? JSON.parse(JSON.stringify(rawOut))
            : { result: rawOut ?? "done" };
        } catch (err) {
          output = { error: err?.message || "Tool execution failed" };
        }
        responses.push({
          id: call.id,
          name: call.name,
          response: { output },
        });
      }
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
      }
    }
  }

  stop() {
    this.closed = true;
    if (this.speakingWatchdog) {
      clearTimeout(this.speakingWatchdog);
      this.speakingWatchdog = null;
    }
    this.speechGate?.reset();
    this.stopNativeMic();
    this.interruptPlayback();
    try {
      this.workletNode?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      this.scriptNode?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      this.silentGain?.disconnect();
    } catch {
      /* ignore */
    }
    this.silentGain = null;
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    this.inCtx?.close().catch(() => {});
    this.outCtx?.close().catch(() => {});
    this.inCtx = null;
    this.outCtx = null;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      try {
        this.ws.close(1000, "User stopped");
      } catch {
        /* ignore */
      }
    }
    this.ws = null;
    this.onState?.("idle");
  }
}

const CATEGORY_QUERY_TABLE = [
  { re: /\b(metro|subway|namma\s*metro)\b/i, cats: "public_transport.subway,public_transport", tokens: ["metro", "namma metro", "public_transport.subway"], groups: ["transport"] },
  { re: /\b(bus\s*stand|bus\s*stop|bus\s*station|bmtc|bus)\b/i, cats: "public_transport.bus,public_transport", tokens: ["bus", "bmtc", "public_transport.bus"], groups: ["transport"] },
  { re: /\b(pharm|chemist|medical\s*store|medicine)\b/i, cats: "healthcare.pharmacy,healthcare", tokens: ["pharmacy", "chemist", "medical", "clinic", "healthcare"], groups: ["clinic", "hospital"] },
  { re: /\b(hospital|clinic|doctor|emergency)\b/i, cats: "healthcare.hospital,healthcare.clinic_or_praxis,healthcare", tokens: ["hospital", "clinic", "healthcare"], groups: ["hospital", "clinic"] },
  { re: /\b(police|cop|chowki)\b/i, cats: "service.police", tokens: ["police", "support"], groups: ["support"] },
  { re: /\b(atm|bank|cash)\b/i, cats: "service.financial.atm,service.financial.bank", tokens: ["atm", "bank", "financial"] },
  { re: /\b(petrol|fuel|diesel|gas\s*station|ev\s*charg)\b/i, cats: "service.vehicle.fuel,service.vehicle.charging_station", tokens: ["fuel", "petrol", "charging"], groups: ["fuel"] },
  { re: /\b(cafe|coffee|tea|bakery)\b/i, cats: "catering.cafe", tokens: ["cafe", "coffee", "bakery", "catering"], groups: ["activity"] },
  { re: /\b(restaurant|food|eat|dining|hotel)\b/i, cats: "catering.restaurant,catering.fast_food,catering", tokens: ["restaurant", "food", "catering"], groups: ["activity"] },
  { re: /\b(supermarket|grocery|mall|shop|store)\b/i, cats: "commercial.supermarket,commercial.shopping_mall,commercial", tokens: ["supermarket", "mall", "commercial", "shop"], groups: ["activity"] },
];

const QUERY_FILLER_TOKENS = new Set(["near", "nearest", "closest", "me", "to", "station", "stop", "stand", "spot", "place"]);

/** Maps a natural-language place query to Geoapify category filters and matching tokens. */
export function inferPlaceSearchCategories(query) {
  const q = String(query || "").trim().toLowerCase();
  const entry = CATEGORY_QUERY_TABLE.find((row) => row.re.test(q));
  const rawTokens = entry
    ? []
    : q.split(/\s+/).filter((t) => t.length >= 2 && !QUERY_FILLER_TOKENS.has(t));
  return {
    categories: entry?.cats || null,
    tokens: [...new Set([...(entry?.tokens || []), ...rawTokens])],
    groups: entry?.groups || null,
  };
}

/** Filters, deduplicates, and distance-sorts candidate POIs around centerCoords. */
export function rankNearbyPlaces({
  items = [],
  centerCoords,
  query = "",
  radiusM = 2000,
  onlyOpen = false,
  distanceFn,
  limit = 8,
}) {
  if (!Array.isArray(centerCoords) || centerCoords.length < 2 || typeof distanceFn !== "function") {
    return [];
  }
  const { tokens, groups } = inferPlaceSearchCategories(query);
  const tokenChecks = tokens.map((tok) => {
    if (tok.includes(".")) return (txt) => txt.toLowerCase().includes(tok);
    const re = new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    return (txt) => re.test(txt);
  });
  const seen = new Set();
  const ranked = [];

  for (const item of items) {
    const coords = item?.coords;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    if (groups && item.group && !groups.includes(item.group)) continue;
    const distanceM = Math.round(distanceFn(centerCoords, coords));
    if (!Number.isFinite(distanceM) || distanceM > radiusM) continue;

    const p = item.p || {};
    const name = p.name || item.label || item.group || "";
    const cats = Array.isArray(p.categories) ? p.categories.join(" ") : "";
    // Do NOT match street-address landmarks (e.g. "Near Metro Life Style") as place types
    const haystack = `${name} ${cats} ${item.group || ""} ${item.displayGroup || ""}`;
    if (tokenChecks.length && !tokenChecks.some((fn) => fn(haystack))) continue;
    if (onlyOpen && item.status && !item.status.startsWith("Listed open")) continue;

    const dedupeKey = `${name.toLowerCase().trim()}|${coords[0].toFixed(4)},${coords[1].toFixed(4)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    ranked.push({
      item,
      name: name || item.displayGroup || item.group || "Nearby place",
      category: p.categories?.[0] || item.displayGroup || item.group || "place",
      status: item.status || "Known on map",
      distanceM,
      address: p.formatted || "",
      coords,
    });
  }

  ranked.sort((a, b) => a.distanceM - b.distanceM);
  return ranked.slice(0, limit);
}
