export type VehicleType = "car" | "motorbike";

export type TemplateItem = { name: string; interval_km: number | null; interval_months: number | null };

// Starting intervals follow the most common maker schedule (docs/research/2026-12-15-malaysia-vehicle-parts-and-owner-struggles.md);
// users correct them per vehicle.
export const CAR_TEMPLATE: readonly TemplateItem[] = [
  { name: "Engine oil", interval_km: 10000, interval_months: 6 },
  { name: "Oil filter", interval_km: 10000, interval_months: 6 },
  // Perodua cleans it at 20,000 km and replaces it at 40,000 km.
  { name: "Air filter", interval_km: 40000, interval_months: 24 },
  { name: "Cabin filter", interval_km: 20000, interval_months: 12 },
  // Perodua and Honda: 40,000 km; Proton 60,000 km, Toyota 80,000–100,000 km.
  { name: "ATF/CVT fluid", interval_km: 40000, interval_months: 24 },
  // Iridium plugs on Perodua, Honda and current Toyota; Proton and older Vios owners set 40,000 km.
  { name: "Spark plugs", interval_km: 100000, interval_months: 60 },
  { name: "Brake fluid", interval_km: 40000, interval_months: 24 },
  { name: "Coolant", interval_km: 40000, interval_months: 24 },
];

export const MOTORBIKE_TEMPLATE: readonly TemplateItem[] = [
  { name: "Engine oil", interval_km: 3000, interval_months: 3 },
  // Honda's small bikes have only a strainer screen, no filter to replace; their owners delete it.
  { name: "Oil filter", interval_km: 6000, interval_months: 6 },
  { name: "Spark plug", interval_km: 12000, interval_months: null },
  { name: "Air filter", interval_km: 18000, interval_months: null },
  // Chain bikes keep Drive chain (clean, lube, adjust) and Chain & sprocket; scooters keep Drive belt and Final drive oil.
  { name: "Drive chain", interval_km: 1000, interval_months: 1 },
  // Replace chain and both sprockets together. Malaysian guides say 15,000–25,000 km; no maker gives a figure.
  { name: "Chain & sprocket", interval_km: 20000, interval_months: null },
  { name: "Drive belt", interval_km: 24000, interval_months: null },
  { name: "Final drive oil", interval_km: null, interval_months: 24 },
  { name: "Brake fluid", interval_km: null, interval_months: 24 },
  // Many Malaysian bikes are liquid-cooled (Y15ZR, RS150R, NVX); owners of air-cooled ones delete it.
  { name: "Coolant", interval_km: 20000, interval_months: 24 },
];

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = { car: "Car", motorbike: "Motorbike" };

export const isVehicleType = (s: string): s is VehicleType => Object.hasOwn(VEHICLE_TYPE_LABELS, s);

export const TEMPLATES: Record<VehicleType, readonly TemplateItem[]> = {
  car: CAR_TEMPLATE,
  motorbike: MOTORBIKE_TEMPLATE,
};

/** "Car · Perodua Myvi 1.5 AV 2019": the type, then whichever of make, model and year are known. */
export function vehicleSummary(v: { type: VehicleType; make: string; model: string; year: number | null }): string {
  const makeModel = [v.make, v.model, v.year].filter(Boolean).join(" ");
  return makeModel ? `${VEHICLE_TYPE_LABELS[v.type]} · ${makeModel}` : VEHICLE_TYPE_LABELS[v.type];
}
