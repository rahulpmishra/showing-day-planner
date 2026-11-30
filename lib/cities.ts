// Coordinates from Open-Meteo's geocoding API. Adding a city: one line here,
// plus the city check constraints in supabase/migrations.
export const CITIES = [
  { id: "brampton", name: "Brampton", lat: 43.6834, lon: -79.7663 },
  { id: "mississauga", name: "Mississauga", lat: 43.5789, lon: -79.6583 },
  { id: "toronto", name: "Toronto", lat: 43.7064, lon: -79.3986 },
  { id: "vaughan", name: "Vaughan", lat: 43.8361, lon: -79.4983 },
  { id: "oakville", name: "Oakville", lat: 43.4501, lon: -79.6829 },
  { id: "milton", name: "Milton", lat: 43.5168, lon: -79.8829 },
] as const;

export type City = (typeof CITIES)[number];
export type CityId = City["id"];
export const CITY_IDS = CITIES.map((c) => c.id) as [CityId, ...CityId[]];

export function findCity(id: string | null | undefined): City | undefined {
  return CITIES.find((c) => c.id === id);
}
