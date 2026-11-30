const types = {
  supermarket: ["supermarket", "grocery_store"],
  grocery_store: ["grocery_store", "supermarket"],
  convenience: ["convenience_store", "grocery_store"],
  convenience_store: ["convenience_store", "grocery_store"],
  shopping: ["store", "shopping_mall"],
  shopping_mall: ["shopping_mall", "department_store"],
  department_store: ["department_store", "shopping_mall"],
  books: ["book_store"],
  book_store: ["book_store"],
  pharmacy: ["pharmacy", "drugstore"],
  drugstore: ["drugstore", "pharmacy"],
  hospital: ["hospital"],
  restaurant: ["restaurant"],
  indian_restaurant: ["restaurant"],
  south_indian_restaurant: ["restaurant"],
  north_indian_restaurant: ["restaurant"],
  pizza_restaurant: ["restaurant"],
  cafe: ["cafe", "coffee_shop"],
  coffee_shop: ["coffee_shop", "cafe"],
  fast_food: ["fast_food_restaurant", "restaurant"],
  fast_food_restaurant: ["fast_food_restaurant", "restaurant"],
  fuel: ["gas_station"],
  gas_station: ["gas_station"],
  bank: ["bank"],
  bank_or_credit_union: ["bank"],
  atm: ["atm", "bank"],
  clothing: ["clothing_store"],
  clothing_store: ["clothing_store"],
  womens_clothing_store: ["clothing_store"],
  shoe_store: ["shoe_store"],
  jewelry_store: ["jewelry_store"],
  bakery: ["bakery"],
  bar: ["bar", "pub"],
  electronics: ["electronics_store"],
  electronics_store: ["electronics_store"],
  mobile_phone_store: ["electronics_store", "store"],
  beauty_salon: ["beauty_salon", "hair_care"],
  gym: ["gym"],
  hotel: ["hotel"],
  hostel: ["lodging", "hotel"],
  police: ["police"],
  police_station: ["police"],
  clinic_or_praxis: ["doctor", "medical_clinic"],
  doctors_office: ["doctor", "medical_clinic"],
  dental_clinic: ["dentist", "medical_clinic"],
  medical_clinic: ["medical_clinic", "doctor"],
};
const clean = (s) =>
  (typeof s === "string" ? s : s && typeof s === "object" ? String(s.text || s.primary || s.en || "") : "")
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
  const alias = (s) =>
    /^more (shop|store|retail|superstore|supermarket)$/i.test(clean(s))
      ? "more"
      : s;
  const left = words(alias(a)),
    right = words(alias(b));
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

export const matching = {
  radii: [140, 280],
  limit: 6,
  minimumName: 0.84,
  margin: 0.12,
  corroborationMetres: 40,
};
export function businessTypes(p) {
  return [
    ...new Set(
      (p.categories || []).flatMap((c) => types[c.split(".").at(-1)] || []),
    ),
  ];
}
export function named(p) {
  return words(p.name).some((w) => w.length >= 2);
}
export function localDistance(center, place) {
  const point = place.location?.toJSON?.() || place.location;
  if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lng))
    return Infinity;
  return Math.hypot(
    (point.lat - center.lat) * 111195,
    (point.lng - center.lng) * 111195 * Math.cos((center.lat * Math.PI) / 180),
  );
}
/** @returns {import("./models").GooglePlaceSelection} */
export function resolveGoogleBusinessMatch(
  p,
  places,
  center,
  radius,
  confirmation = [],
) {
  if (!center || !named(p) || !businessTypes(p).length)
    return { state: "none" };
  const allowed = businessTypes(p);
  const plausible = places
    .flatMap((place) => {
      const distance = localDistance(center, place);
      if (distance > radius) return [];
      if (
        place.types?.length &&
        !place.types.some(
          (t) =>
            allowed.includes(t) ||
            allowed.some((kind) => t.endsWith("_" + kind)),
        )
      )
        return [];
      if (place.displayName) {
        const score = nameScore(p.name, place.displayName);
        return score >= matching.minimumName
          ? [{ place, score, distance }]
          : [];
      }
      // The UI Kit omits names on some SDK versions. Use the ID intersection only
      // when a geographically restricted, category-filtered name query corroborates it.
      return confirmation.some((c) => c.id === place.id)
        ? [{ place, score: 1, distance, corroborated: true }]
        : [];
    })
    .sort((a, b) => b.score - a.score || a.distance - b.distance);
  if (!plausible.length) return { state: "none" };
  if (
    plausible.length > 1 &&
    plausible[0].score - plausible[1].score < matching.margin
  )
    return { state: "ambiguous" };
  if (
    plausible[0].corroborated &&
    (plausible[0].distance > matching.corroborationMetres ||
      (places.length >= matching.limit &&
        localDistance(center, places.at(-1)) <= plausible[0].distance + 10) ||
      confirmation.length >= matching.limit)
  )
    return { state: "ambiguous" };
  return { state: "matched", place: plausible[0].place };
}
