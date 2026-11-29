export const groups = {
  activity: {
    label: "Shops & food",
    categories: ["commercial", "catering"],
    color: "#bde477",
  },
  clinic: {
    label: "Pharmacies & clinics",
    categories: ["healthcare.pharmacy", "healthcare.clinic_or_praxis"],
    color: "#8ddcfe",
  },
  hospital: {
    label: "Hospitals",
    categories: ["healthcare.hospital"],
    color: "#dba3fd",
  },
  support: {
    label: "Police & public support",
    categories: ["service.police", "service.fire_station"],
    color: "#f4a1a2",
  },
  transport: {
    label: "Transport",
    categories: ["public_transport"],
    color: "#eee598",
  },
  fuel: {
    label: "Fuel",
    categories: ["service.vehicle.fuel"],
    color: "#f4b285",
  },
};

export const rules = {
  // corridor buffer in metres (each side of the route)
  corridor: 300,
  // chunk size for the route slicing that feeds each Geoapify request
  chunkKm: 1.0,
  maxChunks: 50,
  maxUrbanKm: 48,
  pageSize: 500,
  // how many pages of 500 to fetch per chunk — 6 × 500 = 3000 max POIs per chunk
  maxPages: 6,
  enrichmentLimit: 30,
  major: ["motorway", "trunk", "primary", "secondary", "tertiary"],
  openPerKm: 4,
  helpPerKm: 1,
  transportPerKm: 2,
  gapMetres: 1000,
  turnsPerKm: 6,
};

// Prototype thresholds. The visible six weights total 90; normalize a complete raw score by maxPoints.
export const weights = [
  ["Open places along the route", 25],
  ["Distance on main roads", 15],
  ["Open help points nearby", 15],
  ["Fewer gaps between open places", 15],
  ["Fewer turns", 10],
  ["Transport locations listed open", 10],
];

const walkWeights = [25, 0, 25, 25, 5, 10];

export function activityWeights(mode) {
  return mode === "walk" ? walkWeights : weights.map(([, max]) => max);
}
