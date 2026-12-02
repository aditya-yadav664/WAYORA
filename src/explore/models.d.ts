export type Coordinate = [number, number];
export type TravelMode = "motorcycle" | "drive" | "walk" | "bus";
export type OpeningHoursStatus =
  | "Listed open"
  | "Listed closed"
  | "Opening hours not listed"
  | "Unable to verify";
export interface OsmPoi {
  id: string;
  group: string;
  coords: Coordinate;
  metres: number;
  progress: number;
  p: {
    name?: string;
    categories?: string[];
    opening_hours?: string;
    [field: string]: unknown;
  };
}
export interface RouteCandidate {
  id: string;
  mode: TravelMode;
  line: { type: "LineString"; coordinates: Coordinate[] };
  distance: number;
  time: number;
  km: number;
  steps: {
    distance: number;
    time: number;
    road_class?: string;
    instruction?: { type: string };
  }[];
}
export interface RouteAnalysis extends RouteCandidate {
  analysisVersion: string;
  places: (OsmPoi & { pass: number; status: OpeningHoursStatus })[];
  raw: number;
  possible: number;
  score: number | null;
}
export type GooglePlaceSelection =
  | { state: "none" | "ambiguous" }
  | { state: "matched"; place: google.maps.places.Place };
export interface CommunityReport {
  id: string;
  longitude: number;
  latitude: number;
  category: string;
  status: "pending_review" | "verified" | "resolved" | "rejected";
  expires_at: string | null;
}
