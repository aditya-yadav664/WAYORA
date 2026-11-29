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
  assert.equal(a.analysisVersion, "osm-activity-v1");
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
  const offsets = [];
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
      offsets.push(body.offset);
      return {
        features:
          body.offset === 0
            ? Array.from({ length: 200 }, (_, i) =>
                feature("branch-" + i, 77.601 + i * 0.00001),
              )
            : [polygon, feature("branch-0", 77.601), feature("outlier", 78)],
      };
    },
    controller.signal,
  );
  assert.deepEqual(offsets, [0, 200]);
  const result = normalisePlaces({ line, km: 2.1 }, data.records, 300);
  assert.equal(result.length, 201);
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
      return { features: Array(200).fill(polygon) };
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
