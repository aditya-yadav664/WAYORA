import test from "node:test";
import assert from "node:assert/strict";
import { resolveGoogleBusinessMatch as resolve } from "../src/explore/businessMatch.js";
import { representativePoint, indiaCenter } from "../src/explore/geometry.js";
import { fetchJson, sharedReads } from "../src/explore/requests.js";
import { analyse, assessPlace } from "../src/explore/analysis.js";
const center = { lng: 77.6, lat: 12.97 },
  p = { name: "MORE Shop", categories: ["commercial.supermarket"] };
const place = {
  id: "one",
  location: center,
  displayName: "MORE Supermarket",
  types: ["supermarket"],
};
test("only one compatible local MORE branch can match", () => {
  assert.equal(resolve(p, [place], center, 140).place, place);
  for (const results of [
    [],
    [{ ...place, location: { ...center, lat: 13 } }],
    [{ ...place, types: ["pharmacy"] }],
    [{ ...place, displayName: "More Than Groceries" }],
  ])
    assert.equal(resolve(p, results, center, 140).state, "none");
  assert.equal(
    resolve(p, [place, { ...place, id: "two" }], center, 140).state,
    "ambiguous",
  );
  assert.equal(resolve(p, [place], null, 140).state, "none");
});
test("restricted confirmation must agree on ID when names are unavailable", () => {
  const a = { ...place, displayName: undefined, types: undefined };
  assert.equal(resolve(p, [a], center, 140, []).state, "none");
  assert.equal(resolve(p, [a], center, 140, [{ id: "other" }]).state, "none");
  assert.equal(resolve(p, [a], center, 140, [a]).state, "matched");
});
test("polygon and multipolygon representatives and invalid coordinates", () => {
  const rings = [
    [
      [77, 12],
      [77.2, 12],
      [77.2, 12.2],
      [77, 12],
    ],
  ];
  for (const g of [
    { type: "Polygon", coordinates: rings },
    { type: "MultiPolygon", coordinates: [rings] },
  ])
    assert.ok(indiaCenter(representativePoint(g)));
  for (const pt of [null, [0, 0], [12, 77], [NaN, 77]])
    assert.equal(indiaCenter(pt), null);
});
test("two subscribers share one read and can cancel independently", async () => {
  const read = sharedReads(),
    a = new AbortController(),
    b = new AbortController();
  let n = 0,
    done;
  const start = () => {
    n++;
    return new Promise((r) => (done = r));
  };
  const first = read("q", a.signal, start),
    second = read("q", b.signal, start);
  await Promise.resolve();
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  done(123);
  assert.equal(await second, 123);
  assert.equal(n, 1);
});
test("quota and invalid credentials are not automatically retried", async (t) => {
  for (const status of [401, 403, 429]) {
    const mock = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(null, { status }),
    );
    await assert.rejects(
      fetchJson("https://example.invalid", new AbortController().signal),
    );
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.restore();
  }
});
test("score is deterministic, missing evidence stays unknown, external layers do not affect score", () => {
  const r = { steps: [], distance: 1000, time: 400 },
    d = { places: [], issues: [], failed: true };
  const a = analyse(r, d, 0);
  assert.deepEqual(
    a,
    analyse(r, { ...d, google: [place], community: [{}], filter: "shop" }, 0),
  );
  assert.equal(a.score, null);
  assert.equal(a.possible, 0);
  assert.equal(a.analysisVersion, "osm-activity-v4-multifactor");
});
test("overnight and split hours use estimated passing time in India", () => {
  const f = {
    coords: [77, 12],
    progress: 0,
    p: { opening_hours: "Mo 08:00-10:00,16:00-20:00" },
  };
  assert.equal(
    assessPlace(
      { ...f, p: { opening_hours: "Su 22:00-02:00" } },
      { steps: [], distance: 1, time: 1 },
      Date.parse("2026-11-30T01:00:00+05:30"),
    ).status,
    "Listed open",
  );
  for (const [time, expected] of [
    ["12:00", "Listed closed"],
    ["17:00", "Listed open"],
  ])
    assert.equal(
      assessPlace(
        f,
        { steps: [], distance: 1, time: 1 },
        Date.parse("2026-11-30T" + time + ":00+05:30"),
      ).status,
      expected,
    );
});

test("route discovery paginates and preserves separate branches and polygon footprints", async () => {
  const { fetchAllPlacesAlongRoute, normalisePlaces, routeSections } =
    await import("../src/explore/discovery.js");
  const line = {
    type: "LineString",
    coordinates: [
      [77.6, 12.97],
      [77.61, 12.97],
      [77.62, 12.97],
    ],
  };
  const feature = (id, lon) => ({
    properties: { place_id: id, name: "Same branch name" },
    geometry: { type: "Point", coordinates: [lon, 12.97] },
  });
  const offsets = new Set();
  const polygon = {
    ...feature("large", 77.605),
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [77.604, 12.969],
          [77.606, 12.969],
          [77.606, 12.971],
          [77.604, 12.969],
        ],
      ],
    },
  };
  const controller = new AbortController();
  const data = await fetchAllPlacesAlongRoute(
    line,
    300,
    async (body) => {
      assert.equal(body.filter.type, "polyline");
      assert.equal(body.filter.buffer, 300);
      if (!body.categories.includes("commercial.shopping_mall"))
        return { features: [] };
      offsets.add(body.offset);
      return {
        features:
          body.offset === 0
            ? Array.from({ length: 500 }, (_, i) =>
                feature("branch-" + i, 77.601 + i * 0.00001),
              )
            : [polygon, feature("branch-0", 77.601), feature("outlier", 78)],
      };
    },
    controller.signal,
  );
  assert.deepEqual([...offsets].sort((a, b) => a - b), [0, 500]);
  const result = normalisePlaces({ line, km: 2.1 }, data.records, 300);
  assert.equal(result.length, 501);
  assert.equal(result.find((p) => p.id === "large").geometry.type, "Polygon");
  assert.ok(result.filter((p) => p.p.name === "Same branch name").length > 20);
  const long = {
    type: "LineString",
    coordinates: Array.from({ length: 12 }, (_, i) => [77 + i * 0.01, 12]),
  };
  const split = routeSections(long, 5);
  assert.ok(split.length > 1);
  assert.deepEqual(split[0].coordinates.at(-1), split[1].coordinates[1]);
  const partial = await fetchAllPlacesAlongRoute(
    line,
    150,
    async (body) => {
      if (body.categories.includes("catering")) throw Error("Unavailable");
      return { features: Array(500).fill(polygon) };
    },
    controller.signal,
    1,
  );
  assert.equal(partial.coverage.find((g) => g.key === "food").state, "failed");
  assert.equal(
    partial.coverage.find((g) => g.key === "large").state,
    "limited",
  );
});

test("canonical scoring only considers everyday businesses for the gap and preserves unknown hours", async () => {
  const route = {
    distance: 1000,
    time: 600,
    steps: [
      {
        distance: 600,
        time: 360,
        road_class: "primary",
        instruction: { type: "Right" },
      },
      {
        distance: 400,
        time: 240,
        road_class: "residential",
        instruction: { type: "Continue" },
      },
    ],
  };
  const place = (id, group, progress, opening_hours) => ({
    id,
    group,
    progress,
    coords: [77.6, 12.97],
    p: { opening_hours },
  });
  const data = {
    places: [
      place("shop", "activity", 0.3, "24/7"),
      place("clinic", "clinic", 0.6, "24/7"),
      place("transport", "transport", 0.8, "24/7"),
      place("unknown", "activity", 0.7, undefined),
    ],
    cameras: { index: 75, combined: { index: 80 } },
    issues: [],
  };
  const result = analyse(route, data, Date.parse("2026-11-29T12:00:00+05:30"));
  assert.equal(result.longest, 700);
  assert.equal(result.road, 0.6);
  assert.equal(result.turns, 1);
  assert.equal(result.help.length, 1);
  assert.equal(result.known.length, 3);
  assert.equal(result.possible, 100);
  assert.equal(
    result.score,
    Math.round(
      (result.components.reduce((sum, c) => sum + c.value, 0) / 100) * 100,
    ),
  );
  assert.equal(
    analyse({ ...route, steps: route.steps.slice(0, 1) }, data, 0).road,
    null,
  );
});

test("typical street sections count a place once and pulse never displays stale or invalid categories", async () => {
  const { streetSections, activePulse } =
    await import("../src/explore/streetActivity.js");
  const route = {
    km: 0.32,
    distance: 320,
    line: {
      type: "LineString",
      coordinates: [
        [77.6, 12.97],
        [77.603, 12.97],
      ],
    },
    places: [
      {
        progress: 0.5,
        group: "activity",
        displayGroup: "retail",
        status: "Listed open",
      },
      { progress: 1, group: "activity", status: "Opening hours not listed" },
    ],
  };
  const sections = streetSections(route);
  assert.equal(sections.length, 2);
  assert.equal(
    sections.reduce((n, s) => n + s.businesses, 0),
    2,
  );
  assert.equal(sections[0].level, "Quiet stretch (no open shops)");
  assert.deepEqual(
    sections[0].geometry.coordinates.at(-1),
    sections[1].geometry.coordinates[0],
  );
  const now = Date.now();
  assert.deepEqual(
    activePulse(
      [
        { activity: 2, expires_at: new Date(now - 100).toISOString() },
        { activity: 4, expires_at: new Date(now + 100).toISOString() },
        { activity: 1, expires_at: new Date(now + 100).toISOString() },
      ],
      now,
    ).map((r) => r.activity),
    [1],
  );
});

test("Overture catalog merge deduplicates nearby same-name shops and Google periods evaluate in IST", async () => {
  const { mergeCatalogPlaces } = await import("../src/explore/supabaseCatalog.js");
  const { evaluateGoogleHoursAt } = await import("../src/explore/googlePlaces.js");

  const osm = [
    { id: "osm:1", coords: [77.674, 12.976], p: { name: "More Supermarket" } },
  ];
  const overture = [
    { id: "overture:dup", coords: [77.67405, 12.97605], p: { name: "More Supermarket" } },
    { id: "overture:new", coords: [77.675, 12.977], p: { name: "Sri Lakshmi Medicals" } },
  ];
  const merged = mergeCatalogPlaces(osm, overture);
  assert.deepEqual(
    merged.map((p) => p.id),
    ["osm:1", "overture:new"],
  );

  // Sunday 22:30 IST -> Google day 0, 22:30
  const periods = [
    { open: { day: 0, hour: 9, minute: 0 }, close: { day: 0, hour: 23, minute: 0 } },
  ];
  assert.equal(
    evaluateGoogleHoursAt({ periods }, Date.parse("2026-11-29T22:30:00+05:30")),
    true,
  );
  assert.equal(
    evaluateGoogleHoursAt({ periods }, Date.parse("2026-11-29T23:30:00+05:30")),
    false,
  );
});


test("walking and bus modes adapt activity weights and preserve 100-point total", async () => {
  const { activityWeights } = await import("../src/explore/config.js");
  assert.deepEqual(activityWeights("walk"), [24, 0, 20, 22, 4, 16, 14]);
  assert.deepEqual(activityWeights("bus"), [22, 14, 14, 14, 4, 20, 12]);
  assert.deepEqual(activityWeights("drive"), [22, 14, 14, 14, 8, 16, 12]);
  const r = {
    mode: "walk",
    km: 1,
    distance: 1000,
    time: 600,
    steps: [],
    line: { type: "LineString", coordinates: [[77.6, 12.97], [77.609, 12.97]] },
  };
  const out = analyse(r, { places: [], issues: [] }, Date.now());
  assert.equal(out.maxPoints, 100);
  assert.equal(out.score, null);
});

test("cameraEvidence counts mapped cameras within 60 m and weighs 60% density + 40% spread", async () => {
  const { cameraEvidence } = await import("../src/explore/cameraEvidence.js");
  const route = {
    km: 1.08,
    line: { type: "LineString", coordinates: [[77.65, 12.97], [77.66, 12.97]] },
  };
  const a = { id: 1, lon: 77.651, lat: 12.97 };
  const cameras = cameraEvidence(route, [
    a,
    a,
    { id: 2, lon: 77.658, lat: 12.97 },
    { id: 3, lon: 77.658, lat: 12.973 },
  ]);
  assert.deepEqual(
    [cameras.count, cameras.occupied, cameras.sections, cameras.index],
    [2, 2, 3, 67],
  );
});

test("navigation normalizes steps, tracks turn countdown, off-route, arrival, and smooths GPS", async () => {
  const {
    normalizeNavSteps,
    computeNavProgress,
    smoothGpsSample,
    maneuverKind,
  } = await import("../src/explore/navigation.js");

  const route = {
    id: "balanced",
    mode: "walk",
    time: 400,
    line: {
      type: "LineString",
      coordinates: [
        [77.64, 12.97],
        [77.644, 12.97],
        [77.644, 12.974],
      ],
    },
    steps: [
      {
        global_from_index: 0,
        global_to_index: 1,
        distance: 430,
        time: 200,
        name: "100 Feet Road",
        instruction: { type: "Right", text: "Turn right onto 100 Feet Road" },
      },
      {
        global_from_index: 1,
        global_to_index: 2,
        distance: 440,
        time: 200,
        name: "12th Main Road",
        instruction: { type: "Left", text: "Turn left onto 12th Main Road" },
      },
    ],
  };

  const steps = normalizeNavSteps(route);
  assert.equal(steps.length, 2);
  assert.equal(maneuverKind("Left", "Turn left"), "left");

  // Mid-way along first leg (~[77.642, 12.97]): upcoming turn is steps[1]
  const mid = computeNavProgress({
    route,
    steps,
    coords: [77.642, 12.97],
    accuracy: 10,
  });
  assert.equal(mid.isOffRoute, false);
  assert.equal(mid.arrived, false);
  assert.equal(mid.nextStep.index, 1);
  assert.ok(mid.distanceToNextTurnM > 150 && mid.distanceToNextTurnM < 300);
  assert.ok(mid.completedLine && mid.remainingLine);

  // Far away (> 100 m off route) must show rawCoords on puckCoords (unsnapped!)
  const offCoords = [77.642, 12.972];
  const off = computeNavProgress({
    route,
    steps,
    coords: offCoords,
    accuracy: 10,
  });
  assert.equal(off.isOffRoute, true);
  assert.deepEqual(off.puckCoords, offCoords);

  // Early turn alert lookahead even with an intervening "straight" step within 160m
  const multi = {
    id: "m",
    mode: "walk",
    time: 200,
    line: {
      type: "LineString",
      coordinates: [
        [77.64, 12.97],
        [77.6406, 12.97],
        [77.6413, 12.97],
        [77.6413, 12.971],
      ],
    },
    steps: [
      { global_from_index: 0, global_to_index: 1, distance: 65, instruction: { type: "Start", text: "Walk east" } },
      { global_from_index: 1, global_to_index: 2, distance: 75, instruction: { type: "Continue", text: "Continue straight" } },
      { global_from_index: 2, global_to_index: 3, distance: 110, instruction: { type: "Left", text: "Turn left onto Main Rd" } },
    ],
  };
  const lookahead = computeNavProgress({
    route: multi,
    steps: normalizeNavSteps(multi),
    coords: [77.6403, 12.97],
    accuracy: 8,
  });
  assert.equal(lookahead.nextStep.maneuver, "left");
  assert.equal(lookahead.turnApproaching, true);
  assert.ok(lookahead.distanceToNextTurnM <= 140);

  // Arrival within 25 m of endpoint
  const end = computeNavProgress({
    route,
    steps,
    coords: [77.644, 12.9739],
    accuracy: 8,
  });
  assert.equal(end.arrived, true);

  // GPS Kalman smoother rejects coarse single-tick spike & trusts tighter fix
  const s1 = smoothGpsSample(null, [77.64, 12.97], 12, null, null, 1000);
  const sSpike = smoothGpsSample(s1, [77.642, 12.975], 120, null, null, 2000);
  assert.deepEqual(sSpike.coords, s1.coords);
  const sGood = smoothGpsSample(s1, [77.6401, 12.97], 6, null, null, 3000);
  assert.ok(sGood.accuracy <= 10);
});

test("hasViaUturn detects out-and-back hairpin at custom via pin and allows through streets", async () => {
  const { hasViaUturn, routeHasUturn } = await import("../src/explore/api.js");
  // Out-and-back dead-end stub around [77.642, 12.971]
  const backtrack = [
    [77.64, 12.97],
    [77.641, 12.97],
    [77.641, 12.971],
    [77.64102, 12.97],
    [77.642, 12.969],
  ];
  assert.equal(hasViaUturn(backtrack, [77.641, 12.971]), true);

  // Clean smooth through corridor without U-turn
  const clean = [
    [77.64, 12.97],
    [77.641, 12.97],
    [77.642, 12.97],
    [77.642, 12.971],
    [77.643, 12.971],
  ];
  assert.equal(hasViaUturn(clean, [77.642, 12.97]), false);

  // Mid-route Geoapify U-turn instruction step
  assert.equal(
    routeHasUturn(
      {
        line: { type: "LineString", coordinates: clean },
        steps: [
          { instruction: { type: "Start", text: "Walk north" } },
          { instruction: { type: "Uturn", text: "Make a right U-turn to stay on 12th Main" } },
          { instruction: { type: "Destination", text: "Arrive" } },
        ],
      },
      [77.642, 12.97],
    ),
    true,
  );
});

test("busSchedule formats IST times cleanly", async () => {
  const { formatMinutesIst } = await import("../src/explore/busSchedule.js");
  assert.equal(formatMinutesIst(330), "5:30 AM");
  assert.equal(formatMinutesIst(1290), "9:30 PM");
});

test("googleTraffic samples via waypoints and projects speeds 1:1 onto the user's selected route", async () => {
  const { sampleRouteViaPoints, projectTrafficOntoRoute } = await import(
    "../src/explore/googleTraffic.js"
  );
  const userRoute = [
    [77.620, 12.930],
    [77.624, 12.930],
    [77.628, 12.930],
    [77.632, 12.930],
    [77.636, 12.930],
  ];
  const vias = sampleRouteViaPoints(userRoute, 6);
  assert.ok(vias.length >= 2);
  assert.ok(vias.every((pt) => pt[0] > 77.620 && pt[0] < 77.636));

  // Google polyline matches first half closely (~10m away) and second half on a different road (> 200m north)
  const googlePoly = [
    [77.620, 12.93005],
    [77.624, 12.93005],
    [77.628, 12.93005],
    [77.632, 12.935],
    [77.636, 12.935],
  ];
  const intervals = [
    { startPolylinePointIndex: 0, endPolylinePointIndex: 2, speed: "TRAFFIC_JAM" },
    { startPolylinePointIndex: 2, endPolylinePointIndex: 4, speed: "NORMAL" },
  ];
  const features = projectTrafficOntoRoute(userRoute, googlePoly, intervals, 85);
  assert.equal(features.length, 1);
  assert.equal(features[0].properties.speed, "TRAFFIC_JAM");
  assert.deepEqual(features[0].geometry.coordinates, [
    [77.620, 12.930],
    [77.624, 12.930],
    [77.628, 12.930],
  ]);
});

test("geminiLive builds open-ended tool setup and round-trips 16-bit PCM audio cleanly", async () => {
  const {
    buildWayoraLiveSetup,
    WAYORA_TOOL_DECLARATIONS,
    float32ToInt16Base64,
    pcm16Base64ToFloat32,
    downsampleFloat32,
  } = await import("../src/explore/geminiLive.js");

  const payload = buildWayoraLiveSetup("models/gemini-2.5-flash-native-audio-preview-12-2025", {
    from: "Koramangala",
    to: "Indiranagar",
    routes: [{ letter: "Route A", minutes: 87, km: 5.63, score: 68 }],
  });
  assert.equal(payload.setup.generationConfig.responseModalities[0], "AUDIO");
  assert.equal(payload.setup.realtimeInputConfig?.automaticActivityDetection?.disabled, false);
  assert.equal(payload.setup.realtimeInputConfig?.automaticActivityDetection?.silenceDurationMs, 650);
  assert.ok(WAYORA_TOOL_DECLARATIONS.some((t) => t.name === "open_navigation_screen"));
  assert.ok(WAYORA_TOOL_DECLARATIONS.some((t) => t.name === "configure_guardian_stream"));
  assert.equal(payload.setup.generationConfig.thinkingConfig?.thinkingBudget, 0);
  assert.ok(payload.setup.outputAudioTranscription);
  assert.ok(payload.setup.inputAudioTranscription);
  assert.ok(payload.setup.tools.some((t) => "googleSearch" in t));
  assert.equal(payload.setup.tools[1].functionDeclarations.length, WAYORA_TOOL_DECLARATIONS.length);

  const { AdaptiveSpeechGate } = await import("../src/explore/geminiLive.js");
  const gate = new AdaptiveSpeechGate({
    preRollFrames: 3,
    onsetFrames: 2,
    silenceFramesEnd: 3,
    calibrationFrames: 2,
  });
  const quiet = new Float32Array(960).fill(0.003);
  const loud = new Float32Array(960).fill(0.08);
  assert.equal(gate.push(quiet).started, false); // cal 1
  assert.equal(gate.push(quiet).started, false); // cal 2
  assert.equal(gate.push(loud).started, false); // single transient click ignored
  assert.equal(gate.push(quiet).started, false);
  assert.equal(gate.push(loud).started, false);
  const onVoice = gate.push(loud); // 2nd consecutive voice frame activates with pre-roll
  assert.equal(onVoice.started, true);
  assert.equal(onVoice.frames.length, 3);
  assert.equal(gate.push(quiet).ended, false);
  assert.equal(gate.push(quiet).ended, false);
  assert.equal(gate.push(quiet).ended, true);
  assert.equal(gate.inSpeech, false);

  const src = new Float32Array([0, 0.5, -0.5, 0.9, -0.9]);
  const b64 = float32ToInt16Base64(src);
  const decoded = pcm16Base64ToFloat32(b64);
  assert.equal(decoded.length, src.length);
  for (let i = 0; i < src.length; i++) {
    assert.ok(Math.abs(decoded[i] - src[i]) < 0.002);
  }

  const down = downsampleFloat32(new Float32Array(480).fill(0.25), 48000, 16000);
  assert.equal(down.length, 160);

  const { inferPlaceSearchCategories, rankNearbyPlaces } = await import(
    "../src/explore/geminiLive.js"
  );
  const { haversineMetres } = await import("../src/explore/navigation.js");

  const toolNames = WAYORA_TOOL_DECLARATIONS.map((t) => t.name);
  for (const requiredTool of [
    "get_live_location",
    "get_bus_schedule",
    "find_nearby_places",
    "get_map_safety_insights",
    "update_trip_settings",
  ]) {
    assert.ok(toolNames.includes(requiredTool), `Missing tool ${requiredTool}`);
  }

  const busMeta = inferPlaceSearchCategories("nearest bus stand");
  assert.equal(busMeta.categories, "public_transport.bus,public_transport");
  assert.ok(busMeta.tokens.includes("bus"));

  const ranked = rankNearbyPlaces({
    centerCoords: [77.6245, 12.9352],
    query: "bus stand",
    radiusM: 2000,
    distanceFn: haversineMetres,
    items: [
      {
        id: "far",
        coords: [77.6384, 12.945],
        p: { name: "Far Bus Stop", categories: ["public_transport.bus"] },
      },
      {
        id: "near",
        coords: [77.6252, 12.9356],
        p: { name: "Koramangala BDA Complex Bus Stop", categories: ["public_transport.bus"] },
      },
      {
        id: "near_dup",
        coords: [77.62521, 12.93561],
        p: { name: "Koramangala BDA Complex Bus Stop", categories: ["public_transport.bus"] },
      },
      {
        id: "out_of_range",
        coords: [77.7, 12.99],
        p: { name: "Too Far Bus Stand", categories: ["public_transport.bus"] },
      },
    ],
  });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].name, "Koramangala BDA Complex Bus Stop");
  assert.ok(ranked[0].distanceM < ranked[1].distanceM);
});

test("findNearbyBusSchedules reads real tiled Bengaluru BMTC GTFS data cleanly", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  globalThis.window = {};
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\/+/, "");
    try {
      const text = await fs.readFile(path.join(process.cwd(), "public", rel), "utf8");
      return { ok: true, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, json: async () => null };
    }
  };
  try {
    const { findNearbyBusSchedules } = await import("../src/explore/busSchedule.js");
    // Malleshpalya / G.M Palya coordinates at 10:00 AM IST
    const morningMs = Date.parse("2026-12-01T10:00:00+05:30");
    const stops = await findNearbyBusSchedules({
      coords: [77.67213, 12.97673],
      radiusM: 1200,
      passMillis: morningMs,
      limit: 5,
    });
    assert.ok(stops.length >= 1, "Expected nearby BMTC stops in Malleshpalya");
    assert.ok(stops[0].routes.length >= 1);
    assert.ok(stops[0].upcoming.length >= 1);
    assert.ok(stops[0].firstMorning.length >= 1);

    // Filter by destination headsign (e.g. Shivajinagara)
    const filtered = await findNearbyBusSchedules({
      coords: [77.67213, 12.97673],
      destinationQuery: "Shivajinagara",
      radiusM: 1500,
      passMillis: morningMs,
      limit: 3,
    });
    assert.ok(filtered.length >= 1);
    assert.ok(
      filtered[0].routes.some((rt) =>
        rt.headsign.toLowerCase().includes("shivajinagara"),
      ),
    );
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    if (origFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = origFetch;
  }
});

test("navVoice formats natural spoken directions and selects clearest neural voice", async () => {
  const { formatSpokenDirection, pickBestBrowserVoice } = await import(
    "../src/explore/navVoice.js"
  );

  assert.equal(
    formatSpokenDirection({ arrived: true }),
    "You have arrived at your destination.",
  );
  assert.equal(
    formatSpokenDirection({ instruction: "Turn left onto CMH Rd", distanceM: 123 }),
    "In 120 metres, turn left onto CMH Road",
  );
  assert.equal(
    formatSpokenDirection({ instruction: "Turn right onto 100 Ft Rd", isNow: true }),
    "Turn right onto 100 Feet Road",
  );

  const best = pickBestBrowserVoice([
    { name: "Microsoft David Desktop", lang: "en-US", localService: true },
    { name: "Google UK English Female", lang: "en-GB", localService: false },
    { name: "Microsoft Neerja Online (Natural)", lang: "en-IN", localService: false },
  ]);
  assert.equal(best.name, "Microsoft Neerja Online (Natural)");
});

test("hasRouteSpur and routeHasUturn catch dead-end U-turn spurs while keeping normal city routes", async () => {
  const { hasRouteSpur, routeHasUturn } = await import("../src/explore/api.js");

  // Main street -> detours ~150 m up a side street and backtracks to same junction -> continues
  const spurCoords = [
    [77.670, 12.976],
    [77.672, 12.976], // junction
    [77.672, 12.9775], // dead-end U-turn ~167 m north
    [77.67205, 12.97605], // returns within 7 m of junction
    [77.672, 12.974], // continues south
  ];
  assert.equal(hasRouteSpur(spurCoords), true);
  assert.equal(routeHasUturn({ line: { coordinates: spurCoords }, steps: [] }), true);

  // Normal L-turn city corridor (no backtrack)
  const cleanCoords = [
    [77.670, 12.976],
    [77.672, 12.976],
    [77.672, 12.974],
    [77.674, 12.974],
  ];
  assert.equal(hasRouteSpur(cleanCoords), false);
  assert.equal(routeHasUturn({ line: { coordinates: cleanCoords }, steps: [] }), false);
});

test("matchMetroStationsFromList resolves Bengaluru metro spelling variants like mysuru road & sv road", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { matchMetroStationsFromList } = await import("../src/explore/metroSearch.js");
  const stations = JSON.parse(
    await fs.readFile(path.join(process.cwd(), "public/data/blr/metro.json"), "utf8"),
  );

  assert.equal(stations.length, 83);
  const mysuruHits = matchMetroStationsFromList(stations, "mysuru road metro station");
  assert.ok(mysuruHits.length >= 1);
  assert.equal(mysuruHits[0].name, "Mysore Road");

  const svHits = matchMetroStationsFromList(stations, "sv road metro station");
  assert.ok(svHits.length >= 1);
  assert.equal(svHits[0].name, "Swami Vivekananda Road");

  const svPartialHits = matchMetroStationsFromList(stations, "Swami Vivekananda Road metr");
  assert.ok(svPartialHits.length >= 1);
  assert.equal(svPartialHits[0].name, "Swami Vivekananda Road");
  assert.deepEqual(svPartialHits[0].coords, [77.644897, 12.985931]);

  const nearestMetro = matchMetroStationsFromList(stations, "metro station", [77.672, 12.976], 3);
  assert.equal(nearestMetro.length, 3);
  assert.ok(["Baiyappanahalli", "Swami Vivekananda Road", "Benniganahalli"].includes(nearestMetro[0].name));

  // Verify Metro schedule evaluation (Mon, Tue-Sat, Sun) across Purple & Yellow lines
  const { evaluateMetroSchedule } = await import("../src/explore/metroSearch.js");
  const { rankNearbyPlaces } = await import("../src/explore/geminiLive.js");
  const { haversineMetres } = await import("../src/explore/navigation.js");

  const svStation = stations.find((s) => s.name === "Swami Vivekananda Road");
  const mondayMorning = Date.parse("2026-11-30T04:20:00+05:30"); // Monday 4:20 AM IST
  const sundayMorning = Date.parse("2026-11-29T05:30:00+05:30"); // Sunday 5:30 AM IST (starts 7:00 AM)
  const svMon = evaluateMetroSchedule(svStation, mondayMorning);
  const svSun = evaluateMetroSchedule(svStation, sundayMorning);
  assert.equal(svMon.todayFirst, "4:15 AM");
  assert.equal(svMon.todayLast, "11:05 PM");
  assert.equal(svMon.activeAtPass, true);
  assert.equal(svSun.todayFirst, "7:00 AM");
  assert.equal(svSun.activeAtPass, false);

  // Ensure "nearest metro station" never matches "Metropolis Labs", "Subway" sandwich shops, or bus stands
  const filteredMetro = rankNearbyPlaces({
    centerCoords: [77.672, 12.976],
    query: "nearest metro station",
    radiusM: 5000,
    distanceFn: haversineMetres,
    items: [
      { id: "lab", coords: [77.673, 12.976], group: "clinic", p: { name: "Metropolis Labs", categories: ["healthcare"] } },
      { id: "apollo", coords: [77.673, 12.9765], group: "clinic", p: { name: "Apollo Pharmacy", formatted: "Near Metro Life Style, Bengaluru", categories: ["healthcare.pharmacy"] } },
      { id: "sub", coords: [77.673, 12.977], group: "activity", p: { name: "Subway Kaggadasapura Main Road", categories: ["catering.fast_food"] } },
      { id: "bus", coords: [77.674, 12.976], group: "transport", p: { name: "Malleshpalya Bus Stand", categories: ["public_transport.bus"] } },
      { id: "sv", coords: svStation.coords, group: "transport", p: { name: "Swami Vivekananda Road Metro Station", categories: ["public_transport.subway"] } },
    ],
  });
  assert.equal(filteredMetro.length, 1);
  assert.equal(filteredMetro[0].name, "Swami Vivekananda Road Metro Station");
});

test("parseGoogleTransitRoutes, DEFAULT_SPEED_MS (motorcycle/bus), and BMTC GTFS bus planner work", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { parseGoogleTransitRoutes } = await import("../src/explore/googleTraffic.js");
  const { DEFAULT_SPEED_MS } = await import("../src/explore/navigation.js");
  const { planBmtcBusRoutes } = await import("../src/explore/busSchedule.js");

  assert.equal(DEFAULT_SPEED_MS.motorcycle, 7.2);
  assert.equal(DEFAULT_SPEED_MS.bus, 5.5);
  assert.equal(DEFAULT_SPEED_MS.bicycle, undefined);

  const parsedTransit = parseGoogleTransitRoutes({
    routes: [
      {
        duration: "1560s",
        distanceMeters: 4820,
        polyline: { encodedPolyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
        legs: [
          {
            steps: [
              {
                distanceMeters: 4200,
                staticDuration: "1320s",
                transitDetails: {
                  headsign: "Kempegowda Bus Station",
                  stopCount: 9,
                  transitLine: {
                    nameShort: "314-D",
                    name: "BMTC 314-D",
                    vehicle: { type: "BUS" },
                  },
                  stopDetails: {
                    departureStop: { name: "Malleshpalya" },
                    arrivalStop: { name: "Indiranagara Metro Station" },
                    departureTime: "2026-12-02T12:40:00Z", // 6:10 PM IST
                    arrivalTime: "2026-12-02T13:02:00Z",
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(parsedTransit.length, 1);
  assert.deepEqual(parsedTransit[0].routeNos, ["314-D"]);
  assert.equal(parsedTransit[0].durationMin, 26);
  assert.equal(parsedTransit[0].transitLegs[0].departureStop, "Malleshpalya");
  assert.equal(parsedTransit[0].transitLegs[0].departureTimeIst, "6:10 PM");
  assert.ok(parsedTransit[0].coords.length >= 3);

  // Real local BMTC GTFS bus routing test via globalThis.fetch + window shim
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  globalThis.window = {};
  globalThis.fetch = async (url) => {
    const clean = String(url).replace(/^\/+/, "");
    const raw = await fs.readFile(path.join(process.cwd(), "public", clean), "utf8");
    return new Response(raw, {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const passAt6PmIst = Date.parse("2026-12-02T18:00:00+05:30");
    const gmToIndi = await planBmtcBusRoutes({
      from: [77.672132, 12.976735],
      to: [77.638661, 12.978333],
      passMillis: passAt6PmIst,
      maxWalkM: 1000,
      limit: 3,
    });
    assert.ok(gmToIndi.length >= 1, "Expected direct BMTC options between GM Palya and Indiranagar");
    assert.ok(gmToIndi[0].routeNos.length >= 1);
    assert.ok(gmToIndi[0].boardStop?.name);
    assert.ok(gmToIndi[0].alightStop?.name);
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    globalThis.fetch = origFetch;
  }
});

test("rankSearchResults prioritizes Bengaluru local colleges/places over distant out-of-state matches and Overture local search works", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { rankSearchResults } = await import("../src/explore/api.js");
  const { searchLocalOverturePlaces } = await import("../src/explore/overtureTiles.js");

  const bias = [77.672132, 12.976735];
  const ranked = rankSearchResults(
    "bmsce",
    [
      {
        label: "BMCE MAIN ROAD, Cinemaparambu, Bharanikkavu - 691504, KL, India",
        coords: [76.59, 9.09],
        source: "Geoapify",
      },
      {
        label: "BMS College of Engineering, Bull Temple Road, Basavanagudi, Bengaluru, Karnataka, India",
        placeId: "gp1",
        distanceM: 12400,
        source: "Google Maps",
        feature: { properties: { address_line1: "BMS College of Engineering", address_line2: "Basavanagudi, Bengaluru" } },
      },
    ],
    bias,
  );
  assert.equal(ranked[0].placeId, "gp1");

  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  globalThis.window = {};
  globalThis.fetch = async (url) => {
    const clean = String(url).replace(/^\/+/, "");
    try {
      const raw = await fs.readFile(path.join(process.cwd(), "public", clean), "utf8");
      return new Response(raw, { status: 200, headers: { "Content-Type": "application/json" } });
    } catch {
      return new Response("[]", { status: 404 });
    }
  };
  try {
    const localHits = await searchLocalOverturePlaces("apollo", bias, 5);
    assert.ok(localHits.length >= 1, "Expected local Overture places near GM Palya for 'apollo'");
    assert.ok(localHits[0].distanceM <= 6500);

    // Corrupt Overture metro station POIs (e.g. SV Road Metro placed at 77.6554, 12.99166) must be filtered out
    const ovSv = await searchLocalOverturePlaces("Swami Vivekananda Road metro station", bias, 6);
    assert.equal(
      ovSv.some((h) => /swami vivekananda road metro station/i.test(h.label)),
      false,
    );

    const { searchLocalMetroStations } = await import("../src/explore/metroSearch.js");
    const metroSv = await searchLocalMetroStations("Swami Vivekananda Road metro station", bias, 3);
    const rankedSv = rankSearchResults(
      "Swami Vivekananda Road metro station",
      [
        {
          label: "Swami Vivekananda Road metro station, Bengaluru",
          coords: [77.6554, 12.99166],
          source: "Local POI",
          feature: { properties: { address_line1: "Swami Vivekananda Road metro station" } },
        },
        ...metroSv,
      ],
      bias,
    );
    assert.equal(rankedSv[0].isMetro, true);
    assert.deepEqual(rankedSv[0].coords, [77.644897, 12.985931]);
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    globalThis.fetch = origFetch;
  }
});

test("traceMetroPath builds direct and Majestic-interchange Namma Metro paths cleanly", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { traceMetroPath } = await import("../src/explore/metroSearch.js");
  const stations = JSON.parse(
    await fs.readFile(path.join(process.cwd(), "public/data/blr/metro.json"), "utf8"),
  );

  const indiranagar = stations.find((s) => s.name === "Indiranagar");
  const mgRoad = stations.find((s) => s.name === "Mahatma Gandhi Road");
  const jayanagar = stations.find((s) => s.name === "Jayanagar");

  const direct = traceMetroPath(stations, indiranagar, mgRoad);
  assert.ok(direct);
  assert.equal(direct.interchange, null);
  assert.deepEqual(direct.linesUsed, ["Purple Line"]);
  assert.ok(direct.stopCount >= 3);

  const xfer = traceMetroPath(stations, indiranagar, jayanagar);
  assert.ok(xfer);
  assert.equal(xfer.interchange, "Nadaprabhu Kempegowda Station, Majestic");
  assert.deepEqual(xfer.linesUsed, ["Purple Line", "Green Line"]);
  assert.ok(xfer.coords.length >= 8);
});

test("planBmtcBusRoutes prioritizes nearest boarding stop and analyse() uses roadSteps & score bands", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { planBmtcBusRoutes } = await import("../src/explore/busSchedule.js");

  // Transit candidate with synthetic UI steps + detailed roadSteps for scoring
  const transitAnalysed = analyse(
    {
      mode: "bus",
      distance: 1000,
      time: 600,
      steps: [{ distance: 1000, time: 600, instruction: { text: "Board BMTC Bus" } }],
      roadSteps: [
        { distance: 800, time: 400, road_class: "primary", instruction: { type: "Right" } },
        { distance: 200, time: 200, road_class: "residential", instruction: { type: "Continue" } },
      ],
    },
    {
      places: [
        { id: "s1", group: "activity", progress: 0.3, coords: [77.6, 12.97], p: { opening_hours: "24/7" } },
      ],
      issues: [],
    },
    Date.parse("2026-12-02T19:00:00+05:30"),
  );
  assert.equal(transitAnalysed.road, 0.8);
  assert.equal(transitAnalysed.turns, 1);
  assert.ok(Number.isFinite(transitAnalysed.estimatedScore));
  assert.ok(transitAnalysed.scoreCoveragePct > 50 && transitAnalysed.scoreCoveragePct < 100);
  assert.ok(["High activity", "Moderate activity", "Quiet stretches"].includes(transitAnalysed.scoreBand));

  // Verify GM Palya -> SV Road Metro prioritizes nearby Malleshpalya/Byrasandra (<550m), never 922m Bagmane
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  globalThis.window = {};
  globalThis.fetch = async (url) => {
    const clean = String(url).replace(/^\/+/, "");
    const raw = await fs.readFile(path.join(process.cwd(), "public", clean), "utf8");
    return new Response(raw, { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const passAt7Pm = Date.parse("2026-12-02T19:00:00+05:30");
    const feeders = await planBmtcBusRoutes({
      from: [77.672132, 12.976735],
      to: [77.6448, 12.9859], // SV Road Metro
      passMillis: passAt7Pm,
      maxWalkM: 1000,
      limit: 3,
    });
    assert.ok(feeders.length >= 1);
    assert.ok(
      feeders[0].walkToBoardM <= 550,
      `Expected nearest boarding stop <=550m, got ${feeders[0].boardStop.name} at ${feeders[0].walkToBoardM}m`,
    );

    const { findMetroCorridors, evaluateMetroSchedule } = await import("../src/explore/metroSearch.js");
    const { getHubFrequencyMetrics } = await import("../src/explore/busSchedule.js");

    const metroCorrs = await findMetroCorridors(
      [77.672132, 12.976735],
      [77.5655, 12.9410], // BMSCE
      passAt7Pm,
      4,
    );
    assert.ok(metroCorrs.length >= 1);
    assert.ok(
      metroCorrs.some((c) => ["National College", "Lalbagh"].includes(c.stationB.name)),
      `Expected Metro exit near destination (National College / Lalbagh), got ${metroCorrs.map((c) => c.stationB.name)}`,
    );

    // GM Palya -> PES University should surface Indiranagar -> Mysore Road and quantify bus frequency
    const pesCorrs = await findMetroCorridors(
      [77.672132, 12.976735],
      [77.5345, 12.9345], // PES University
      passAt7Pm,
      10,
    );
    assert.ok(
      pesCorrs.some((c) => c.stationA.name === "Indiranagar" && c.stationB.name === "Mysore Road"),
      `Expected Indiranagar -> Mysore Road among top corridors, got ${pesCorrs.slice(0, 5).map((c) => `${c.stationA.name}->${c.stationB.name}`)}`,
    );
    const mysoreStation = pesCorrs.find((c) => c.stationB.name === "Mysore Road")?.stationB;
    const mysoreHub = await getHubFrequencyMetrics(mysoreStation.coords, passAt7Pm, 350);
    assert.ok(mysoreHub.departuresNext60m >= 50, `Expected high bus frequency at Mysore Road Metro, got ${mysoreHub.departuresNext60m}`);

    // Parallel BMTC route enrichment + soonest wait across all buses + late-night cutoff (11:45 PM IST)
    const indiFeeders = await planBmtcBusRoutes({
      from: [77.672132, 12.976735],
      to: [77.638661, 12.978333],
      passMillis: passAt7Pm,
      maxWalkM: 1000,
      limit: 3,
    });
    assert.ok(indiFeeders[0].altRouteNos?.length >= 2, "Expected parallel BMTC routes in altRouteNos");
    assert.ok(indiFeeders[0].waitMin <= 25, `Expected soonest bus wait <= 25m across corridor, got ${indiFeeders[0].waitMin}m`);

    const lateNightMs = Date.parse("2026-12-02T23:45:00+05:30");
    assert.equal(evaluateMetroSchedule(mysoreStation, lateNightMs).activeAtPass, false);
    const lateBuses = await planBmtcBusRoutes({
      from: [77.672132, 12.976735],
      to: [77.638661, 12.978333],
      passMillis: lateNightMs,
      maxWalkM: 1000,
      limit: 2,
    });
    assert.ok(lateBuses.every((b) => b.activeNow === false));
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    globalThis.fetch = origFetch;
  }
});

test("community post auto-tagging classifies advisories, dark stretches, transit, and check-ins accurately", async () => {
  const { COMMUNITY_CATEGORIES, classifyCommunityPost } = await import(
    "../src/explore/communityTagging.js"
  );
  assert.ok(COMMUNITY_CATEGORIES.includes("Route Advisory"));
  assert.equal(
    classifyCommunityPost(
      "Preferring 80 Feet Road over the inner 4th Cross shortcut after 9:30 PM — much more footfall and well-occupied corners.",
      "Safe Check-in",
    ),
    "Route Advisory",
  );
  assert.equal(
    classifyCommunityPost(
      "Inner sector lanes turn deserted and streetlights are broken after 10 PM.",
      "Safe Check-in",
    ),
    "Quiet / Dark Stretch",
  );
  assert.equal(
    classifyCommunityPost(
      "Reached Indiranagar safely — main street shops are active.",
      "Route Advisory",
    ),
    "Safe Check-in",
  );
  assert.equal(
    classifyCommunityPost(
      "Namma Metro Purple Line frequency is every 5 minutes and BMTC 335E bus is running.",
      "Safe Check-in",
    ),
    "Transit / Metro",
  );
  assert.equal(
    classifyCommunityPost(
      "Walking toward CMH stop now, happy to walk alongside nearby commuters.",
      "Safe Check-in",
    ),
    "Companion / Escort",
  );

  const { checkPostCooldown, recordPostCooldown } = await import(
    "../src/explore/communityTagging.js"
  );
  const t0 = 1_700_000_000_000;
  let store = {};
  assert.equal(checkPostCooldown("Koramangala", "Active Crowd", store, t0).blocked, false);
  store = recordPostCooldown("Koramangala", "Active Crowd", store, t0);
  // Blocked for 2 hours for Active Crowd / Quiet / Dark Stretch at same spot
  const cd1 = checkPostCooldown("Koramangala", "Active Crowd", store, t0 + 30 * 60000);
  assert.equal(cd1.blocked, true);
  assert.equal(cd1.remainingMin, 90);
  assert.equal(
    checkPostCooldown("Koramangala", "Quiet / Dark Stretch", store, t0 + 30 * 60000).blocked,
    true,
  );
  // Route Advisory / different area are NOT blocked
  assert.equal(checkPostCooldown("Koramangala", "Route Advisory", store, t0 + 60000).blocked, false);
  assert.equal(checkPostCooldown("Indiranagar", "Active Crowd", store, t0 + 60000).blocked, false);
  // Expires cleanly after 2 hours
  assert.equal(
    checkPostCooldown("Koramangala", "Active Crowd", store, t0 + 2 * 60 * 60000 + 1).blocked,
    false,
  );
});

test("Guardian Shield route deviation alert evaluates threshold and cooldown cleanly", async () => {
  const { shouldTriggerDeviationAlert } = await import("../src/explore/safetyAlerts.js");
  const cfg = {
    enabled: true,
    guardianEmail: "guardian@example.com",
    deviationMeters: 500,
    cooldownMinutes: 5,
  };
  const now = 1_700_000_000_000;
  assert.equal(shouldTriggerDeviationAlert(350, cfg, 0, now).trigger, false);
  assert.equal(shouldTriggerDeviationAlert(520, cfg, 0, now).trigger, true);
  assert.equal(shouldTriggerDeviationAlert(520, cfg, now - 60_000, now).reason, "cooldown");
  assert.equal(shouldTriggerDeviationAlert(520, cfg, now - 6 * 60_000, now).trigger, true);
  assert.equal(
    shouldTriggerDeviationAlert(800, { ...cfg, guardianEmail: "" }, 0, now).reason,
    "missing_guardian_email",
  );

  const { buildLiveTrackUrl } = await import("../src/explore/liveTracking.js");
  const trackUrl = buildLiveTrackUrl({
    sessionId: "ws-demo-123",
    travelerName: "Aditya",
    destinationLabel: "SV Road Metro",
    coords: [77.644897, 12.985931],
    offRouteMetres: 545,
    thresholdMeters: 500,
    originOverride: "https://wayora.app",
  });
  assert.ok(trackUrl.startsWith("https://wayora.app/track?"));
  assert.ok(trackUrl.includes("sid=ws-demo-123"));
  assert.ok(trackUrl.includes("lat=12.985931"));
  assert.ok(trackUrl.includes("lng=77.644897"));
});

test("Bengaluru traffic-calibrated ETA and Google live traffic scaling work across modes", async () => {
  const {
    getIstTrafficRegime,
    calibrateRouteBaselineTime,
    applyGoogleTrafficToRoute,
  } = await import("../src/explore/travelTime.js");

  const peakMs = Date.parse("2026-12-02T18:30:00+05:30"); // 6:30 PM IST weekday peak
  const nightMs = Date.parse("2026-12-03T01:15:00+05:30"); // 1:15 AM IST night
  assert.equal(getIstTrafficRegime(peakMs), "peak");
  assert.equal(getIstTrafficRegime(nightMs), "night");

  const rawDrive = {
    id: "balanced",
    mode: "drive",
    km: 6.0,
    distance: 6000,
    time: 420, // Optimistic Geoapify 7 min free-flow
    steps: [
      { distance: 3500, time: 230, road_class: "primary", instruction: { type: "Right" } },
      { distance: 2500, time: 190, road_class: "secondary", instruction: { type: "Left" } },
    ],
  };

  const peakDrive = calibrateRouteBaselineTime(rawDrive, "drive", peakMs);
  const peakBike = calibrateRouteBaselineTime(rawDrive, "motorcycle", peakMs);
  const nightDrive = calibrateRouteBaselineTime(rawDrive, "drive", nightMs);

  assert.ok(peakDrive.time > rawDrive.time * 2, `Expected peak drive > 14m, got ${peakDrive.time}s`);
  assert.ok(peakBike.time < peakDrive.time, "Expected 2-wheeler to filter faster than car in peak congestion");
  assert.ok(nightDrive.time < peakDrive.time, "Expected night drive to be faster than 6:30 PM rush");

  const gTraffic = {
    distanceKm: "6.00",
    liveSec: 1500,
    staticSec: 960,
    liveMin: 25,
    staticMin: 16,
    delayMin: 9,
    normalPct: 45,
    slowPct: 35,
    jamPct: 20,
    updatedIst: "6:30:00 PM",
  };

  const exactCalibrated = applyGoogleTrafficToRoute(peakDrive, gTraffic, true);
  assert.equal(exactCalibrated.time, 1500);
  assert.equal(exactCalibrated.etaMeta.source, "Google live traffic");
  assert.equal(exactCalibrated.etaMeta.delayMin, 9);

  // Longer user-chosen preferred route scales using Google's live speed rather than snapping to shorter time
  const customLong = { ...peakDrive, id: "custom_path", km: 8.4, distance: 8400 };
  const customCalibrated = applyGoogleTrafficToRoute(customLong, gTraffic, true);
  assert.ok(customCalibrated.time >= 2000, `Expected longer preferred path >= 2000s, got ${customCalibrated.time}`);
});

test("multi-factor 100-point scoring incorporates open Metro/BMTC transport, CCTV hubs, and community signals", async () => {
  const route = {
    mode: "drive",
    km: 1.0,
    distance: 1000,
    time: 600,
    steps: [
      { distance: 800, time: 460, road_class: "primary", instruction: { type: "Right" } },
      { distance: 200, time: 140, road_class: "residential", instruction: { type: "Continue" } },
    ],
  };
  const places = [
    { id: "shop1", group: "activity", progress: 0.25, coords: [77.6, 12.97], p: { opening_hours: "24/7" } },
    { id: "shop2", group: "activity", progress: 0.65, coords: [77.6, 12.97], p: { opening_hours: "24/7" } },
    { id: "fuel1", group: "fuel", progress: 0.45, coords: [77.6, 12.97], p: { opening_hours: "24/7" } },
    { id: "metro1", group: "transport", isMetro: true, progress: 0.5, coords: [77.6, 12.97], p: { name: "Indiranagar Metro Station" } },
    { id: "bus1", group: "transport", progress: 0.75, coords: [77.6, 12.97], p: { name: "BMTC Stop" }, transitSchedule: { active: true, label: "05:30–22:45 IST", source: "BMTC GTFS" } },
  ];

  const eveningMs = Date.parse("2026-12-02T20:00:00+05:30");
  const lateNightMs = Date.parse("2026-12-03T01:30:00+05:30");

  const evResult = analyse(route, {
    places,
    cameras: { mapped: { index: 80, count: 4 }, combined: { index: 90 } },
    communitySignals: [{ category: "well_lit" }],
    issues: [],
  }, eveningMs);

  const lateResult = analyse(route, {
    places: places.map((p) => (p.id === "bus1" ? { ...p, transitSchedule: { active: false, label: "Closed", source: "BMTC GTFS" } } : p)),
    cameras: { mapped: { index: 80, count: 4 }, combined: { index: 90 } },
    communitySignals: [{ category: "dark_stretch" }],
    issues: [],
  }, lateNightMs);

  assert.equal(evResult.effectiveTransportCount, 2);
  assert.equal(lateResult.effectiveTransportCount, 0);
  assert.equal(evResult.possible, 100);
  assert.ok(evResult.score > lateResult.score + 10, `Expected evening ${evResult.score} >> late night ${lateResult.score}`);
  assert.equal(evResult.communityAdjustment, 2);
  assert.equal(lateResult.communityAdjustment, -4);
});

test("Phase 1: environmental weather passing-time lookup, low-lying elevation screening, deduplication & route penalty", async () => {
  const {
    evaluateWeatherAtTime,
    detectLowLyingScreeningZones,
    matchHazardsToRoute,
  } = await import("../src/explore/environmentalHazards.js");

  const passMs = Date.parse("2026-12-09T21:20:00+05:30");
  const wx = evaluateWeatherAtTime(
    {
      time: ["2026-12-09T20:00", "2026-12-09T21:00", "2026-12-09T22:00"],
      precipitation: [0.0, 5.4, 1.2],
      precipitation_probability: [10, 82, 40],
      weather_code: [1, 63, 51],
    },
    passMs,
  );
  assert.equal(wx.precipitationMm, 5.4);
  assert.equal(wx.precipProbPct, 82);
  assert.equal(wx.condition, "Rain");

  const dipZones = detectLowLyingScreeningZones(
    [
      [77.64, 12.978],
      [77.642, 12.979],
      [77.644, 12.98],
    ],
    [912, 905, 913],
    [{ precipitationMm: 0 }, wx, { precipitationMm: 0 }],
  );
  assert.equal(dipZones.length, 1);
  assert.equal(dipZones[0].wetRisk, "elevated");
  assert.match(dipZones[0].disclaimer, /not proof of flooding/i);

  const route = {
    mode: "motorcycle",
    km: 1.0,
    distance: 1000,
    time: 600,
    line: {
      coordinates: [
        [77.64, 12.978],
        [77.642, 12.979],
        [77.644, 12.98],
      ],
    },
    steps: [
      { distance: 1000, time: 600, road_class: "primary", instruction: { type: "Continue" } },
    ],
  };

  // Same cluster_id appears twice + 1 expired report — only 1 active cluster penalty should apply
  const hazardMatch = matchHazardsToRoute({
    route,
    mode: "motorcycle",
    weatherEval: { floodScreeningZones: dipZones, worstWeather: wx },
    observations: [
      {
        id: "h1",
        cluster_id: "c-flood-1",
        hazard_type: "waterlogging",
        latitude: 12.979,
        longitude: 77.642,
        severity: "severe",
        confidence_score: 0.9,
        verification_status: "verified",
        affected_modes: ["walk", "scooter", "car"],
        observed_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      },
      {
        id: "h1-dup",
        cluster_id: "c-flood-1",
        hazard_type: "waterlogging",
        latitude: 12.97905,
        longitude: 77.64205,
        severity: "high",
        confidence_score: 0.6,
        verification_status: "corroborated",
        affected_modes: ["walk", "scooter", "car"],
        observed_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      },
      {
        id: "h-expired",
        hazard_type: "pothole",
        latitude: 12.978,
        longitude: 77.64,
        severity: "severe",
        confidence_score: 1,
        verification_status: "verified",
        observed_at: new Date(Date.now() - 86400000).toISOString(),
        expires_at: new Date(Date.now() - 1000).toISOString(),
      },
    ],
  });

  assert.equal(hazardMatch.matchedHazards.length, 1);
  assert.equal(hazardMatch.hasSevereVerifiedExclusion, true);
  assert.ok(hazardMatch.hazardPenalty >= 10);
  assert.ok(hazardMatch.explanations.some((e) => /Waterlogging/i.test(e)));
});

test("Phase 2: SafeTrack resilience, Guardian live vs confirmed vs offline state, encrypted vault & missed-update threshold", async () => {
  const {
    evaluateGuardianConnectionState,
    encryptVaultPayload,
    decryptVaultPayload,
    recordIncidentEvent,
    listVaultTimelineEntries,
    exportVaultEvidenceBundle,
    getOfflineQueueCount,
    clearLocalVaultEntries,
  } = await import("../src/explore/incidentVault.js");
  const { shouldTriggerMissedUpdateAlert } = await import("../src/explore/safetyAlerts.js");

  const origStorage = globalThis.localStorage;
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  try {
    clearLocalVaultEntries();
    const now = Date.now();

    assert.equal(
      evaluateGuardianConnectionState({ updatedAt: now - 10_000, accuracyM: 12 }, now, 5).statusKind,
      "live",
    );
    const staleConfirmed = evaluateGuardianConnectionState(
      { updatedAt: now - 120_000, accuracyM: 28, connectionState: "offline", pendingQueueCount: 4 },
      now,
      5,
    );
    assert.equal(staleConfirmed.statusKind, "offline");
    assert.equal(staleConfirmed.isOutdated, true);
    assert.equal(staleConfirmed.accuracyLabel, "±28 m");
    assert.match(staleConfirmed.syncLabel, /4 queued/);

    const missed = evaluateGuardianConnectionState({ updatedAt: now - 420_000 }, now, 5);
    assert.equal(missed.statusKind, "missed");

    const missedAlert = shouldTriggerMissedUpdateAlert(
      now - 420_000,
      { enabled: true, guardianEmail: "mom@example.com", missedUpdateThresholdMin: 5 },
      0,
      now,
    );
    assert.equal(missedAlert.trigger, true);
    assert.equal(missedAlert.missedMinutes, 7);

    // Client-side AES-256-GCM encryption round-trip
    const cipherToken = await encryptVaultPayload({ secretNote: "Gate B checkpoint", lat: 12.985 });
    const plainBack = await decryptVaultPayload(cipherToken);
    assert.equal(plainBack.secretNote, "Gate B checkpoint");

    // Offline incident recording + deduplicated queue + bundle export
    await recordIncidentEvent({
      journeyId: "j-test-01",
      eventType: "user_incident",
      latitude: 12.978,
      longitude: 77.641,
      accuracyM: 16,
      summaryPublic: "Streetlight outage near underpass",
      sensitiveDetails: { landmark: "Near 100 Ft Rd junction" },
      retentionDays: 14,
    });
    assert.equal(getOfflineQueueCount(), 1);
    const list = await listVaultTimelineEntries("j-test-01");
    assert.equal(list.length, 1);
    const bundle = await exportVaultEvidenceBundle("j-test-01");
    assert.equal(bundle.entries[0].details.landmark, "Near 100 Ft Rd junction");
  } finally {
    clearLocalVaultEntries();
    if (origStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origStorage;
  }
});

test("Phase 3: vehicle registration candidate OCR parser and extended diversion/destination progress monitoring", async () => {
  const {
    extractRegistrationCandidate,
    evaluateVehicleRouteMonitoring,
  } = await import("../src/explore/vehicleVerification.js");

  assert.equal(
    extractRegistrationCandidate("KARNATAKA STATE\nKA 03 AB 4567\nTAXI"),
    "KA 03 AB 4567",
  );
  assert.equal(
    extractRegistrationCandidate("22 BH 1234 AA"),
    "22 BH 1234 AA",
  );
  assert.equal(extractRegistrationCandidate("blurry image no text"), "");

  // Diversion near documented road excavation while still making progress to destination
  const diversion = evaluateVehicleRouteMonitoring({
    currentCoords: [77.644, 12.980],
    destinationCoords: [77.660, 12.986],
    offRouteMetres: 610,
    deviationDurationSec: 45,
    thresholdMeters: 500,
    prevDestDistM: 2100,
    activeHazards: [
      { hazard_type: "road_excavation", longitude: 77.643, latitude: 12.979 },
    ],
  });
  assert.equal(diversion.status, "diversion_suspected");
  assert.equal(diversion.nearClosureOrDiversion, true);
  assert.equal(diversion.alertGuardian, false);

  // Sustained deviation moving away from destination triggers meaningful deviation + Guardian alert
  const straying = evaluateVehicleRouteMonitoring({
    currentCoords: [77.610, 12.960],
    destinationCoords: [77.660, 12.986],
    offRouteMetres: 720,
    deviationDurationSec: 65,
    thresholdMeters: 500,
    prevDestDistM: 4200,
    activeHazards: [],
  });
  assert.equal(straying.status, "meaningful_deviation");
  assert.equal(straying.progressingTowardDest, false);
  assert.equal(straying.alertGuardian, true);
});

test("Phase 4: acoustic street intelligence, time-window matching, reliability filtering & model validation metrics", async () => {
  const {
    resolveAcousticTimeWindow,
    classifyActivityVisualBand,
    buildSegmentKey,
    evaluateAcousticRouteSupport,
    evaluateClassifierValidationMetrics,
  } = await import("../src/explore/acousticIntelligence.js");

  assert.equal(resolveAcousticTimeWindow(Date.parse("2026-12-09T19:00:00+05:30")), "evening");
  assert.equal(resolveAcousticTimeWindow(Date.parse("2026-12-09T21:45:00+05:30")), "late_evening");
  assert.equal(resolveAcousticTimeWindow(Date.parse("2026-12-09T23:55:00+05:30")), "night");
  assert.equal(resolveAcousticTimeWindow(Date.parse("2026-12-09T04:45:00+05:30")), "early_morning");

  // Single low-confidence frame must remain 'insufficient'
  assert.equal(
    classifyActivityVisualBand({ observation_count: 1, confidence: 0.42, sound_level_band: "loud" }),
    "insufficient",
  );
  assert.equal(
    classifyActivityVisualBand({ observation_count: 4, contributing_sessions: 3, confidence: 0.78, sound_level_band: "moderate" }),
    "moderate",
  );

  const routeCoords = [
    [77.638, 12.978],
    [77.641, 12.980],
    [77.644, 12.982],
  ];
  const seg1 = buildSegmentKey(77.641, 12.980);
  const startLateEvening = Date.parse("2026-12-09T21:15:00+05:30");
  const support = evaluateAcousticRouteSupport({
    route: { time: 600, line: { coordinates: routeCoords } },
    startMs: startLateEvening,
    observations: [
      {
        segment_id: seg1,
        time_window: "late_evening",
        sound_category: "moderate_traffic",
        sound_level_band: "moderate",
        confidence: 0.74,
        observation_count: 4,
        contributing_sessions: 3,
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      },
      {
        segment_id: buildSegmentKey(77.644, 12.982),
        time_window: "late_evening",
        sound_category: "quiet_ambient",
        sound_level_band: "quiet",
        confidence: 0.85,
        observation_count: 3,
        contributing_sessions: 2,
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      },
    ],
  });
  assert.equal(support.evaluatedSegments, 2);
  assert.equal(support.scoreDelta, 1); // supportive & bounded (never lets quiet penalize or noise dominate)

  const validation = evaluateClassifierValidationMetrics([
    { expected: "quiet_ambient", predicted: "quiet_ambient", confidence: 0.82 },
    { expected: "quiet_ambient", predicted: "quiet_ambient", confidence: 0.79 },
    { expected: "moderate_traffic", predicted: "moderate_traffic", confidence: 0.71 },
    { expected: "heavy_traffic", predicted: "heavy_traffic", confidence: 0.76 },
    { expected: "construction_activity", predicted: "construction_activity", confidence: 0.74 },
  ]);
  assert.equal(validation.accuracy, 1);
  assert.equal(validation.falsePositiveRate, 0);
  assert.equal(validation.stabilityPct, 100);
});

test("Phase 5: two-wheeler road condition detector filters phone handling and requires independent multi-journey corroboration", async () => {
  const {
    evaluateRoadSensorCandidate,
    corroborateRoadCandidates,
    matchRoadAnomaliesToRoute,
  } = await import("../src/explore/roadConditions.js");
  const { computeUnifiedIntelligenceAdjustment } = await import("../src/explore/intelligence.js");

  // High gyro angular velocity filters out phone pickup/handling even with large accel delta
  assert.equal(
    evaluateRoadSensorCandidate({ deltaG: 1.9, gyroRadS: 2.3 }).reason,
    "phone_handling_filtered",
  );
  assert.equal(
    evaluateRoadSensorCandidate({ deltaG: 1.7, gyroRadS: 0.3 }).type,
    "pothole",
  );
  assert.equal(
    evaluateRoadSensorCandidate({ deltaG: 0.55, gyroRadS: 0.2, sustainedCount: 10 }).type,
    "rough_road",
  );

  // Single vibration remains 'candidate'; only >=2 distinct journeys promotes to 'corroborated'
  const grouped = corroborateRoadCandidates([
    { lat: 12.9781, lon: 77.6412, type: "pothole", peakG: 1.7, journeyId: "rider-1" },
    { lat: 12.97811, lon: 77.64121, type: "pothole", peakG: 1.8, journeyId: "rider-1" },
    { lat: 12.9820, lon: 77.6450, type: "rough_road", peakG: 0.7, journeyId: "rider-1" },
    { lat: 12.98201, lon: 77.64501, type: "rough_road", peakG: 0.8, journeyId: "rider-2" },
  ]);
  const potholeSeg = grouped.find((g) => g.anomaly_type === "pothole");
  const roughSeg = grouped.find((g) => g.anomaly_type === "rough_road");
  assert.equal(potholeSeg.status, "candidate");
  assert.equal(roughSeg.status, "corroborated");

  const route = { line: { coordinates: [[77.641, 12.978], [77.645, 12.982]] } };
  const matched = matchRoadAnomaliesToRoute(route, grouped);
  assert.equal(matched.matchedAnomalies.length, 1);
  assert.equal(matched.matchedAnomalies[0].anomaly_type, "rough_road");

  const unified = computeUnifiedIntelligenceAdjustment({
    roadAnomalyResult: matched,
    mode: "motorcycle",
  });
  assert.ok(unified.delta < 0);
  assert.ok(unified.explanations.some((e) => /road-condition/i.test(e)));
});

test("Phase 6: Co-Ride short-lived invite hash, QR matrix & strict peer destination/location redaction", async () => {
  const {
    hashInviteToken,
    generateShortInviteToken,
    redactMemberForViewer,
    buildInviteQrMatrix,
  } = await import("../src/explore/coRide.js");

  const code = generateShortInviteToken();
  assert.equal(code.length, 6);
  const hashA = await hashInviteToken(code);
  const hashB = await hashInviteToken(code);
  assert.equal(hashA, hashB);
  assert.ok(hashA.length >= 6);

  const memberWithoutConsent = {
    id: "m1",
    user_id: "user-a",
    display_name: "Ananya",
    arrival_status: "en_route",
    destination_label: "HSR Layout Sector 2",
    individual_journey_id: "ws-secret-123",
    share_destination_with_peers: false,
    share_live_location_with_peers: false,
  };

  // Peer must NEVER see destination or journey ID without explicit consent
  const peerView = redactMemberForViewer(memberWithoutConsent, "user-b");
  assert.equal(peerView.destinationLabel, "Private destination (hidden)");
  assert.equal(peerView.sharedJourneyId, null);

  // Self ALWAYS retains own destination and journey ID
  const selfView = redactMemberForViewer(memberWithoutConsent, "user-a");
  assert.equal(selfView.destinationLabel, "HSR Layout Sector 2");
  assert.equal(selfView.sharedJourneyId, "ws-secret-123");

  const matrix = buildInviteQrMatrix("https://wayora.ai.studio/safety?coride=1&code=ABC123");
  assert.ok(matrix.length >= 21 && (matrix.length - 17) % 4 === 0);
  assert.equal(matrix[0].length, matrix.length);
  assert.equal(matrix[0][0], true);
});

test("Android battery status bridge, battery saver threshold, and Guardian Drive folder link propagation", async () => {
  const { readDeviceBatteryStatus, shouldUseBatterySaver } = await import("../src/explore/batteryStatus.js");
  const { buildLiveTrackUrl } = await import("../src/explore/liveTracking.js");

  const origWindow = globalThis.window;
  globalThis.window = {
    location: { origin: "https://wayora.ai.studio" },
    WayoraNative: {
      getBatteryStatus: () => JSON.stringify({ level: 18, charging: false, powerSaveMode: false }),
    },
  };
  try {
    const lowStatus = await readDeviceBatteryStatus();
    assert.equal(lowStatus.level, 18);
    assert.equal(lowStatus.charging, false);
    assert.equal(lowStatus.isLow, true);
    assert.equal(lowStatus.source, "android");
    assert.equal(shouldUseBatterySaver(lowStatus), true);

    assert.equal(shouldUseBatterySaver({ level: 18, charging: true, powerSaveMode: false }), false);
    assert.equal(shouldUseBatterySaver({ level: 75, charging: false, powerSaveMode: true }), true);

    const guardianUrl = buildLiveTrackUrl({
      sessionId: "ws-drive-test",
      travelerName: "Ananya",
      driveFolderLink: "https://drive.google.com/drive/folders/abc123",
    });
    const parsed = new URL(guardianUrl);
    assert.equal(parsed.searchParams.get("drive"), "https://drive.google.com/drive/folders/abc123");

    const { WAYORA_TOOL_DECLARATIONS, GeminiLiveSession } = await import("../src/explore/geminiLive.js");
    const toolNames = WAYORA_TOOL_DECLARATIONS.map((t) => t.name);
    assert.ok(toolNames.includes("get_acoustic_intelligence"));
    assert.ok(toolNames.includes("get_sos_drive_recordings"));

    const deadSession = new GeminiLiveSession({ apiKey: "test-key" });
    assert.equal(deadSession.sendText("hello"), false);
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
  }
});
