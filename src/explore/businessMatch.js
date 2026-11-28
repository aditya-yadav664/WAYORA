import { loadPlaces } from "./googlePlaces";
const config = { radius: 300, minimumName: 0.84, margin: 0.12 };
const types = {
  supermarket: ["supermarket", "grocery_store"],
  convenience: ["convenience_store", "grocery_store"],
  books: ["book_store"],
  pharmacy: ["pharmacy", "drugstore"],
  hospital: ["hospital"],
  restaurant: ["restaurant"],
  cafe: ["cafe", "coffee_shop"],
  fast_food: ["fast_food_restaurant", "restaurant"],
  fuel: ["gas_station"],
  bank: ["bank"],
  clothing: ["clothing_store"],
  bakery: ["bakery"],
  bar: ["bar", "pub"],
  electronics: ["electronics_store"],
  hotel: ["hotel"],
  police: ["police"],
  clinic_or_praxis: ["doctor", "medical_clinic"],
};
const clean = (s) =>
  (s || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const words = (s) =>
  clean(s)
    .split(" ")
    .filter(
      (w) =>
        w &&
        ![
          "the",
          "store",
          "stores",
          "supermarket",
          "supermarkets",
          "shop",
          "restaurant",
          "pharmacy",
          "hospital",
          "private",
          "pvt",
          "limited",
          "ltd",
        ].includes(w),
    );
function similarToken(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1)
    return false;
  let i = 0,
    j = 0,
    edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
function nameScore(a, b) {
  const left = words(a),
    right = words(b);
  if (!left.length || !right.length) return 0;
  if (left.join(" ") === right.join(" ")) return 1;
  const remaining = [...right];
  let hits = 0;
  for (const w of left) {
    const i = remaining.findIndex((v) => similarToken(v, w));
    if (i >= 0) {
      hits += w === remaining[i] ? 1 : 0.9;
      remaining.splice(i, 1);
    }
  }
  return (2 * hits) / (left.length + right.length);
}
export function matchBusiness(p, candidates) {
  const local = [p.quarter, p.suburb, p.neighbourhood, p.district]
    .map(clean)
    .filter(Boolean);
  const street = clean(p.street),
    name = p.name;
  const allowed = (p.categories || []).flatMap(
    (c) => types[c.split(".").at(-1)] || [],
  );
  if (!allowed.length || !words(name).length) return null;
  const scores = candidates
    .map((c) => {
      const address = " " + clean(c.formattedAddress) + " ",
        locality = local.some((v) => address.includes(" " + v + " ")),
        sameStreet = street && address.includes(" " + street + " ");
      if (
        !allowed.some((t) =>
          [c.primaryType, ...(c.types || [])].some(
            (type) => type === t || type?.endsWith("_" + t),
          ),
        )
      )
        return null;
      if (p.city && !address.includes(" " + clean(p.city) + " ")) return null;
      if (!locality && !sameStreet) return null;
      let candidateName = clean(c.displayName);
      for (const area of local)
        candidateName = (" " + candidateName + " ")
          .replace(" " + area + " ", " ")
          .trim();
      const score = nameScore(name, candidateName);
      return { id: c.id, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
  return scores[0]?.score >= config.minimumName &&
    scores[0].score - (scores[1]?.score || 0) >= config.margin
    ? scores[0].id
    : null;
}
const pending = new Map();
export function resolveGooglePlaceForOsmPoi(poi) {
  const kind = (poi.p.categories || [])
    .map((c) => c.split(".").at(-1))
    .find((k) => types[k]);
  if (!kind || !words(poi.p.name).length) return Promise.resolve(null);
  if (pending.has(poi.id)) return pending.get(poi.id);
  const task = (async () => {
    const { Place } = await loadPlaces(),
      p = poi.p;
    const { places } = await Place.searchByText({
      textQuery: [p.name, kind, p.quarter || p.suburb, p.street, p.city]
        .filter(Boolean)
        .join(" "),
      locationBias: {
        center: { lng: poi.coords[0], lat: poi.coords[1] },
        radius: config.radius,
      },
      region: "in",
      language: "en",
      maxResultCount: 5,
      fields: ["id", "displayName", "formattedAddress", "primaryType", "types"],
    });
    return matchBusiness(p, places);
  })().finally(() => pending.delete(poi.id));
  pending.set(poi.id, task);
  return task;
}
