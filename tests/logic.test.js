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
  assert.equal(a.analysisVersion, "osm-activity-v3-google");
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
    issues: [],
  };
  const result = analyse(route, data, Date.parse("2026-11-29T12:00:00+05:30"));
  assert.equal(result.longest, 700);
  assert.equal(result.road, 0.6);
  assert.equal(result.turns, 1);
  assert.equal(result.help.length, 1);
  assert.equal(result.known.length, 3);
  assert.equal(result.possible, 90);
  assert.equal(
    result.score,
    Math.round(
      (result.components.reduce((sum, c) => sum + c.value, 0) / 90) * 100,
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


test("walking mode adapts activity weights and preserves 90-point total", async () => {
  const { activityWeights } = await import("../src/explore/config.js");
  assert.deepEqual(activityWeights("walk"), [25, 0, 25, 25, 5, 10]);
  assert.deepEqual(activityWeights("drive"), [25, 15, 15, 15, 10, 10]);
  const r = {
    mode: "walk",
    km: 1,
    distance: 1000,
    time: 600,
    steps: [],
    line: { type: "LineString", coordinates: [[77.6, 12.97], [77.609, 12.97]] },
  };
  const out = analyse(r, { places: [], issues: [] }, Date.now());
  assert.equal(out.maxPoints, 90);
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

  // Far away (> 100 m off route)
  const off = computeNavProgress({
    route,
    steps,
    coords: [77.642, 12.972],
    accuracy: 10,
  });
  assert.equal(off.isOffRoute, true);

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
