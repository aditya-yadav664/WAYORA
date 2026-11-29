import { test, expect } from "@playwright/test";
test("mode changes refresh correct routes; map, source and scores survive UI interactions", async ({
  page,
}) => {
  const modes = [];
  let styles = 0;
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url()),
      p = u.pathname;
    const json = (x) => route.fulfill({ json: x });
    if (u.hostname === "127.0.0.1") return route.continue();
    if (p.endsWith("/style.json")) {
      styles++;
      return json({
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#172329" },
          },
        ],
      });
    }
    if (p.includes("autocomplete")) {
      const q = u.searchParams.get("text");
      return json({
        features: [
          {
            properties: { formatted: q, place_id: q },
            geometry: {
              type: "Point",
              coordinates: q === "Start" ? [77.6, 12.97] : [77.603, 12.97],
            },
          },
        ],
      });
    }
    if (p.endsWith("/routing")) {
      const mode = u.searchParams.get("mode");
      modes.push(mode);
      return json({
        features: [
          {
            properties: {
              distance: 330,
              time: mode === "drive" ? 40 : 210,
              legs: [{ steps: [] }],
            },
            geometry: {
              type: "LineString",
              coordinates: [
                [77.6, 12.97],
                [77.603, 12.97],
              ],
            },
          },
        ],
      });
    }
    if (p.endsWith("/places")) return json({ features: [] });
    if (u.hostname.includes("supabase")) return json([]);
    return route.abort();
  });
  await page.goto("/explore");
  await expect(
    page.getByRole("button", { name: "Walk", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Cycle", exact: true }).click();
  expect(modes).toEqual([]);
  for (const [label, q] of [
    ["From", "Start"],
    ["To", "Finish"],
  ]) {
    await page.getByRole("combobox", { name: label, exact: true }).fill(q);
    await page.getByRole("option", { name: new RegExp(q) }).click();
  }
  const canvas = await page.locator(".maplibregl-canvas").elementHandle();
  await page
    .getByRole("button", { name: "Compare routes", exact: true })
    .click();
  await expect(page.locator(".route-card")).toHaveCount(1);
  for (const [label, mode] of [
    ["Car", "drive"],
    ["Walk", "walk"],
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".route-card")).toHaveCount(1);
    expect(modes.at(-1)).toBe(mode);
  }
  await page.getByRole("button", { name: "Street Activity Off" }).click();
  await expect(
    page.getByRole("button", { name: "Off", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Typical Activity", exact: true })
    .click();
  await expect(
    page.getByText("Typical Nearby Business Activity"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Live Pulse", exact: true }).click();
  await expect(page.getByText("Not enough recent reports")).toBeVisible();
  await page.getByRole("button", { name: "Off", exact: true }).click();
  await page.locator(".profile-strip button").first().click();
  await expect(page.getByText("Route segment snapshot")).toBeVisible();
  const before = modes.length;
  await page.getByText("Map layers & legend").click();
  await page.getByLabel(/Everyday shops/).uncheck();
  expect(modes.length).toBe(before);
  expect(styles).toBe(1);
  expect(
    await canvas.evaluate(
      (el) => el === document.querySelector(".maplibregl-canvas"),
    ),
  ).toBe(true);
});

test("a delayed Google result cannot replace the current POI, and SDK failure leaves manual selection available", async ({
  page,
}) => {
  await page.route("**/src/explore/googlePlaces.js*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: `
 const tags=["test-wayora-search","test-wayora-query","test-wayora-details"];
 for(const tag of tags)if(!customElements.get(tag))customElements.define(tag,class extends HTMLElement{});
 export async function loadPlaces(){if(window.breakGoogle)throw Error("offline");return {PlaceSearchElement:customElements.get(tags[0]),PlaceNearbySearchRequestElement:customElements.get(tags[1]),PlaceDetailsElement:customElements.get(tags[2])}}
 `,
    }),
  );
  await page.route(/^https:\/\//, (r) => r.abort());
  await page.goto("/");
  await page.evaluate(async () => {
    const { AutomaticBusiness } =
      await import("/src/explore/AutomaticBusiness.jsx");
    const modules = performance.getEntriesByType("resource").map((r) => r.name);
    const React = (
      await import(modules.find((s) => s.includes("/deps/react.js?")))
    ).default;
    const { createRoot } = (
      await import(
        modules.find((s) => s.includes("/deps/react-dom_client.js?"))
      )
    ).default;
    const root = createRoot(
      document.body.appendChild(document.createElement("div")),
    );
    window.selectFixture = (id) =>
      root.render(
        React.createElement(AutomaticBusiness, {
          key: id,
          poi: {
            id,
            coords: [77.6, 12.97],
            p: { name: id, categories: ["commercial.supermarket"] },
          },
          manual: () => {},
        }),
      );
    window.selectFixture("Northern Market");
  });
  const old = await page.locator("test-wayora-search").elementHandle();
  await page.evaluate(() => window.selectFixture("Central Market"));
  await expect(page.locator("test-wayora-search")).toHaveCount(1);
  await old.evaluate((el) => {
    el.places = [];
    el.dispatchEvent(new Event("gmp-load"));
  });
  await page.locator("test-wayora-search").evaluate((el) => {
    el.places = [
      {
        id: "central",
        displayName: "Central Market",
        types: ["supermarket"],
        location: { lat: 12.97, lng: 77.6 },
      },
    ];
    el.dispatchEvent(new Event("gmp-load"));
  });
  await expect(page.locator("test-wayora-details")).toHaveCount(1);
  await expect(
    page.locator("test-wayora-details gmp-place-popular-times"),
  ).toHaveCount(1);
  expect(
    await page
      .locator("gmp-place-details-place-request")
      .evaluate((el) => el.place),
  ).toBe("central");
  await page.evaluate(() => {
    window.breakGoogle = true;
    window.selectFixture("Third Market");
  });
  await expect(page.getByRole("status")).toContainText("unavailable");
  await expect(
    page.getByRole("button", { name: "Choose another Google listing" }),
  ).toBeVisible();
});

test("editing an address cancels obsolete suggestions and preserves only the latest selection", async ({
  page,
}) => {
  let release, started;
  const waiting = new Promise((r) => (release = r)),
    requested = new Promise((r) => (started = r));
  await page.route(/^https:\/\//, async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith("autocomplete")) return route.abort();
    const text = url.searchParams.get("text");
    if (text === "Earlier") {
      started();
      await waiting;
    }
    await route
      .fulfill({
        json: {
          features: [
            {
              properties: { formatted: text, place_id: text },
              geometry: { type: "Point", coordinates: [77.6, 12.97] },
            },
          ],
        },
      })
      .catch(() => {});
  });
  await page.goto("/explore");
  const field = page.getByRole("combobox", { name: "From", exact: true });
  await field.fill("Earlier");
  await requested;
  await field.fill("Latest");
  await expect(page.getByRole("option", { name: /Latest/ })).toBeVisible();
  release();
  await expect(page.getByRole("option", { name: /Earlier/ })).toHaveCount(0);
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(page.getByRole("combobox", { name: /From/ })).toHaveValue(
    "Latest",
  );
  await expect(
    page.getByRole("button", { name: "Compare routes" }),
  ).toBeDisabled();
});

test("current location fills origin, preserves manual changes, and can be restored", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({
    latitude: 12.975,
    longitude: 77.6,
    accuracy: 25,
  });
  await page.route(/^https:\/\//, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/reverse"))
      return route.fulfill({
        json: {
          features: [{ properties: { formatted: "Reverse resolved address" } }],
        },
      });
    if (url.pathname.endsWith("/autocomplete"))
      return route.fulfill({
        json: {
          features: [
            {
              properties: { formatted: "Manual starting address" },
              geometry: { type: "Point", coordinates: [77.61, 12.96] },
            },
          ],
        },
      });
    return route.abort();
  });
  await page.goto("/explore");
  const input = page.getByRole("combobox", { name: /^From/ });
  await expect(input).toHaveValue("Reverse resolved address");
  await input.fill("Manual");
  await page.getByRole("option", { name: /Manual starting address/ }).click();
  await expect(input).toHaveValue("Manual starting address");
  await page.getByRole("button", { name: "Use my current location" }).click();
  await expect(input).toHaveValue("Reverse resolved address");
});

test("denied and delayed geolocation leave the manual origin usable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let attempts = 0;
    navigator.geolocation.getCurrentPosition = (success, failure) => {
      if (++attempts === 1) failure({ code: 1 });
      else
        window.returnPosition = () =>
          success({
            coords: { longitude: 77.6051, latitude: 12.9751, accuracy: 18 },
            timestamp: Date.now(),
          });
    };
  });
  await page.route(/^https:\/\//, (route) =>
    new URL(route.request().url()).pathname.endsWith("/autocomplete")
      ? route.fulfill({
          json: {
            features: [
              {
                properties: { formatted: "My manual origin" },
                geometry: { type: "Point", coordinates: [77.62, 12.96] },
              },
            ],
          },
        })
      : route.abort(),
  );
  await page.goto("/explore");
  await expect(
    page.getByText(/We couldn't access your current location/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  const input = page.getByRole("combobox", { name: /^From/ });
  await input.fill("manual");
  await page.getByRole("option", { name: /My manual origin/ }).click();
  await page.evaluate(() => window.returnPosition());
  await expect(input).toHaveValue("My manual origin");
});
