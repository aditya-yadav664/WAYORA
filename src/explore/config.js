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
  corridor: 120,
  chunkKm: 1.2,
  maxChunks: 20,
  maxUrbanKm: 48,
  pageSize: 100,
  enrichmentLimit: 8,
  major: ["motorway", "trunk", "primary", "secondary", "tertiary"],
  openPerKm: 4,
  helpPerKm: 1,
  transportPerKm: 2,
  gapMetres: 1000,
  turnsPerKm: 6,
};
// Prototype thresholds. The visible six weights total 90; normalize a complete raw score by 90.
export const weights = [
  ["Open places along the route", 25],
  ["Distance on main roads", 15],
  ["Open help points nearby", 15],
  ["Fewer gaps between open places", 15],
  ["Fewer turns", 10],
  ["Transport locations listed open", 10],
];
