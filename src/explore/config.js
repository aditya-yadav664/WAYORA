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
  landmark: {
    label: "Temples & landmarks",
    categories: ["religion", "leisure.park", "education", "entertainment"],
    color: "#a5b4fc",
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

// Multi-factor safety & activity criteria summing to 100 points across travel modes.
export const weights = [
  ["Open places along the route", 22],
  ["Distance on main roads", 14],
  ["Open help & roadside support", 14],
  ["Fewer gaps between open places", 14],
  ["Fewer turns", 8],
  ["Open public transport along route", 16],
  ["Surveillance & monitored hubs", 12],
];

const walkWeights = [24, 0, 20, 22, 4, 16, 14];
const busWeights = [22, 14, 14, 14, 4, 20, 12];

export function activityWeights(mode) {
  if (mode === "walk") return walkWeights;
  if (mode === "bus") return busWeights;
  return weights.map(([, max]) => max);
}
