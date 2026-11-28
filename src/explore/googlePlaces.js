import { setOptions, importLibrary } from "@googlemaps/js-api-loader";
let configured = false;
export function loadPlaces() {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!key) throw Error("Google Places is not configured yet.");
  if (!configured) {
    setOptions({ key, v: "weekly", region: "IN" });
    configured = true;
  }
  return importLibrary("places");
}
export const categories = {
  Shops: ["supermarket", "grocery_store", "convenience_store", "shopping_mall"],
  Food: ["restaurant", "cafe", "bakery", "meal_takeaway"],
  Medical: ["hospital", "pharmacy", "doctor", "medical_lab"],
  "Public support": ["police", "fire_station"],
  Transport: [
    "bus_station",
    "bus_stop",
    "subway_station",
    "train_station",
    "transit_station",
  ],
  Mobility: [
    "gas_station",
    "electric_vehicle_charging_station",
    "parking",
    "car_repair",
  ],
  Other: ["atm", "bank", "public_bathroom", "hotel"],
};
export const radiusMetres = 500;
export function widgetError(event) {
  const code = [
    event?.code,
    event?.error?.code,
    event?.detail?.code,
    event?.error?.message,
    event?.message,
  ].join(" ");
  return /429|quota|over.query.limit|resource.exhausted/i.test(code)
    ? "Place discovery has reached its current API usage limit."
    : "Unable to load Google business information right now.";
}
