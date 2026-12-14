import { describe, expect, it } from "vitest";
import { type TyreLine, tyreCard } from "../src/lib/tyres";

const TODAY = "2026-11-18";

let nextId = 1;
/** A Tyres line on a Service; ids rise in the order lines are made, as they do when saved. */
function line(over: Partial<TyreLine> = {}): TyreLine {
  const id = nextId++;
  return {
    id,
    service_id: id,
    sort: 0,
    date: "2026-10-02",
    odometer_km: 84_210,
    part_brand: "Michelin",
    part_spec: "205/55 R16",
    part_position: "Front",
    ...over,
  };
}

const positions = (card: ReturnType<typeof tyreCard>) => card!.rows.map((r) => [r.position, r.fitted?.brand ?? null]);

describe("the Tyres card's rows", () => {
  it("gives a car four positions, a Front tyre filling both front ones", () => {
    const card = tyreCard("car", [line({ part_position: "Front" })], 85_000, TODAY);
    expect(positions(card)).toEqual([
      ["Front left", "Michelin"],
      ["Front right", "Michelin"],
      ["Rear left", null],
      ["Rear right", null],
    ]);
  });

  it("fills every row of a car from All", () => {
    const card = tyreCard("car", [line({ part_position: "All" })], 85_000, TODAY);
    expect(positions(card).every(([, brand]) => brand === "Michelin")).toBe(true);
  });

  it("gives a motorbike Front and Rear, a left or right position counting toward them", () => {
    const card = tyreCard(
      "motorbike",
      [line({ part_position: "Rear right", part_brand: "Pirelli" }), line({ part_position: "Front left" })],
      85_000,
      TODAY,
    );
    expect(positions(card)).toEqual([
      ["Front", "Michelin"],
      ["Rear", "Pirelli"],
    ]);
  });

  it("shows the latest tyre fitted at each position, not the first", () => {
    const older = line({ part_position: "All", part_brand: "Bridgestone", date: "2024-05-01" });
    const newer = line({ part_position: "Front left", part_brand: "Michelin", date: "2026-10-02" });
    // Newest first, as the history lists them.
    const card = tyreCard("car", [newer, older], 85_000, TODAY);
    expect(positions(card)).toEqual([
      ["Front left", "Michelin"],
      ["Front right", "Bridgestone"],
      ["Rear left", "Bridgestone"],
      ["Rear right", "Bridgestone"],
    ]);
  });

  it("on the same date, takes the Service at the higher km, as the history lists it first", () => {
    const higher = line({ part_brand: "Michelin", odometer_km: 84_300 });
    const lower = line({ part_brand: "Bridgestone", odometer_km: 84_210 });
    const noKm = line({ part_brand: "Pirelli", odometer_km: null });
    expect(tyreCard("car", [higher, lower, noKm], 85_000, TODAY)!.rows[0].fitted?.brand).toBe("Michelin");
  });

  it("takes the later line when two tyres land on the same position on the same date", () => {
    const service = line({ part_brand: "Bridgestone" });
    const later = line({ service_id: service.service_id, sort: 1, part_brand: "Michelin" });
    const laterService = line({ part_position: "Rear", part_brand: "Pirelli" });
    const sameDayRear = line({ service_id: service.service_id, sort: 2, part_position: "Rear", part_brand: "Yokohama" });
    for (const order of [
      [service, later, laterService, sameDayRear],
      [sameDayRear, laterService, later, service],
    ]) {
      expect(positions(tyreCard("car", order, 85_000, TODAY))).toEqual([
        ["Front left", "Michelin"],
        ["Front right", "Michelin"],
        ["Rear left", "Pirelli"],
        ["Rear right", "Pirelli"],
      ]);
    }
  });
});

describe("each row's tyre", () => {
  const fittedOn = (over: Partial<TyreLine>, estKm: number | null = 91_500) =>
    tyreCard("car", [line({ part_position: "All", ...over })], estKm, TODAY)!.rows[0].fitted;

  it("gives the km at fitting and the km since, from the estimated current km", () => {
    expect(fittedOn({ odometer_km: 84_210 })).toMatchObject({ km: 84_210, kmSince: 7_290 });
  });

  it("gives no km when the Service has no Odometer reading", () => {
    expect(fittedOn({ odometer_km: null })).toMatchObject({ km: null, kmSince: null });
  });

  it("gives no km since when there's no estimated current km", () => {
    expect(fittedOn({ odometer_km: 84_210 }, null)).toMatchObject({ km: 84_210, kmSince: null });
  });

  it("says how long ago it was fitted", () => {
    const ago = (date: string) => fittedOn({ date })!.ago;
    expect(ago("2026-11-18")).toBe("today");
    expect(ago("2026-11-17")).toBe("1 day ago");
    expect(ago("2026-10-25")).toBe("24 days ago");
    expect(ago("2026-10-18")).toBe("1 month ago");
    expect(ago("2026-05-19")).toBe("5 months ago");
    expect(ago("2025-11-18")).toBe("1 year ago");
    expect(ago("2024-05-01")).toBe("2 years 6 months ago");
  });
});

describe("what counts as a Fitted tyre", () => {
  it("ignores a line with no brand or size, such as an alignment, even when it's later", () => {
    const tyre = line({ part_position: "All", date: "2026-01-10" });
    const alignment = line({ part_position: "All", part_brand: null, part_spec: null, date: "2026-10-02" });
    const card = tyreCard("car", [alignment, tyre], 85_000, TODAY);
    expect(positions(card).every(([, brand]) => brand === "Michelin")).toBe(true);
  });

  it("counts a tyre with a size but no brand", () => {
    const card = tyreCard("car", [line({ part_brand: null, part_position: "Rear" })], 85_000, TODAY);
    expect(card!.rows[2].fitted).toMatchObject({ brand: null, size: "205/55 R16" });
  });

  it("keeps tyres with no position out of the rows and counts them", () => {
    const card = tyreCard(
      "car",
      [line({ part_position: "Front" }), line({ part_position: null }), line({ part_position: null, part_brand: null })],
      85_000,
      TODAY,
    );
    expect(positions(card).filter(([, brand]) => brand !== null)).toHaveLength(2);
    expect(card!.unpositioned).toBe(2);
  });

  it("counts a tyre whose position the vehicle has no row for with those that have none", () => {
    const card = tyreCard("car", [line({ part_position: "Front" }), line({ part_position: "Spare" })], 85_000, TODAY);
    expect(card!.unpositioned).toBe(1);
  });

  it("makes no card until there's a Fitted tyre", () => {
    expect(tyreCard("car", [], 85_000, TODAY)).toBeNull();
    const alignment = line({ part_position: "All", part_brand: null, part_spec: null });
    const unpositioned = line({ part_position: null });
    expect(tyreCard("car", [alignment, unpositioned], 85_000, TODAY)).toBeNull();
  });
});
