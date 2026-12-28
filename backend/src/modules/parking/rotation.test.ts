import { describe, expect, it } from "vitest";
import { compareByRotation, computeParkingRotation } from "./rotation.js";

describe("parking rotation", () => {
  it("sorts units circularly starting from startUnitNo", () => {
    const list = ["1", "5", "17", "18", "19", "20", "2"].sort((a, b) =>
      compareByRotation(a, b, "18"),
    );
    expect(list).toEqual(["18", "19", "20", "1", "2", "5", "17"]);
  });

  it("rotates covered holders out starting at 18 and moves open requester in", () => {
    const result = computeParkingRotation({
      startUnitNo: "18",
      spots: [
        { id: 1, zoneType: "COVERED", spotNo: "K-01", spotType: "STANDARD", sortOrder: 1 },
        { id: 2, zoneType: "COVERED", spotNo: "K-02", spotType: "STANDARD", sortOrder: 2 },
        { id: 3, zoneType: "OPEN", spotNo: "A-01", spotType: "STANDARD", sortOrder: 1 },
        { id: 4, zoneType: "OPEN", spotNo: "A-02", spotType: "STANDARD", sortOrder: 2 },
      ],
      units: [
        { id: 10, unitNo: "10" },
        { id: 18, unitNo: "18" },
        { id: 19, unitNo: "19" },
      ],
      previousAssignments: [
        { unitId: 18, spotId: 1, area: "COVERED", plate: "34AAA18", vehicleType: "AUTOMOBILE", vehicleModel: null },
        { unitId: 19, spotId: 2, area: "COVERED", plate: "34BBB19", vehicleType: "AUTOMOBILE", vehicleModel: null },
        { unitId: 10, spotId: 3, area: "OPEN", plate: "34CCC10", vehicleType: "AUTOMOBILE", vehicleModel: null },
      ],
      requests: [
        {
          id: 101,
          unitId: 10,
          vehicleType: "AUTOMOBILE",
          plate: "34CCC10",
          vehicleModel: "Corolla",
          currentArea: "OPEN",
          requestedArea: "COVERED",
          requestDate: "2026-12-01T10:00:00.000Z",
          priority: "NORMAL",
        },
      ],
    });

    const u18 = result.assignments.find((a) => a.unitId === 18);
    const u19 = result.assignments.find((a) => a.unitId === 19);
    const u10 = result.assignments.find((a) => a.unitId === 10);

    expect(u18?.area).toBe("OPEN");
    expect(u18?.rotationAction).toBe("MOVED_OUT");
    expect(u19?.area).toBe("COVERED");
    expect(u19?.rotationAction).toBe("KEPT");
    expect(u10?.area).toBe("COVERED");
    expect(u10?.rotationAction).toBe("MOVED_IN");
    expect(result.waitlist).toHaveLength(0);
  });

  it("prioritizes disabled requests", () => {
    const result = computeParkingRotation({
      startUnitNo: "18",
      spots: [
        { id: 1, zoneType: "COVERED", spotNo: "K-01", spotType: "DISABLED", sortOrder: 1 },
      ],
      units: [
        { id: 1, unitNo: "1" },
        { id: 18, unitNo: "18" },
      ],
      previousAssignments: [],
      requests: [
        {
          id: 1,
          unitId: 18,
          vehicleType: "AUTOMOBILE",
          plate: "34AAA18",
          vehicleModel: null,
          currentArea: "NONE",
          requestedArea: "COVERED",
          requestDate: "2026-12-01T10:00:00.000Z",
          priority: "NORMAL",
        },
        {
          id: 2,
          unitId: 1,
          vehicleType: "AUTOMOBILE",
          plate: "34BBB01",
          vehicleModel: null,
          currentArea: "NONE",
          requestedArea: "COVERED",
          requestDate: "2026-12-05T10:00:00.000Z",
          priority: "DISABLED",
        },
      ],
    });

    expect(result.assignments[0]?.unitId).toBe(1);
    expect(result.waitlist).toHaveLength(1);
    expect(result.waitlist[0]?.unitId).toBe(18);
  });

  const spot = (id: number, zoneType: "COVERED" | "OPEN", spotType: "STANDARD" | "DISABLED" | "EV" | "MOTORCYCLE" = "STANDARD") => ({
    id, zoneType, spotNo: `${zoneType === "COVERED" ? "K" : "A"}-${id}`, spotType, sortOrder: id,
  });
  const held = (unitId: number, spotId: number, area: "COVERED" | "OPEN") => ({
    unitId, spotId, area, plate: `P${unitId}`, vehicleType: "AUTOMOBILE", vehicleModel: null,
  });
  const ask = (id: number, unitId: number, extra: Record<string, unknown> = {}) => ({
    id, unitId, vehicleType: "AUTOMOBILE", plate: `R${id}`, vehicleModel: null,
    currentArea: "NONE" as const, requestedArea: "COVERED" as const,
    requestDate: "2026-12-01T10:00:00.000Z", priority: "NORMAL" as const, ...extra,
  });
  const units = [1, 2, 3, 4, 5].map((id) => ({ id, unitNo: String(id) }));

  it("gives motorcycle, charging and disabled spots only to matching vehicles", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, previousAssignments: [],
      spots: [spot(1, "COVERED", "MOTORCYCLE"), spot(2, "COVERED", "EV"), spot(3, "COVERED", "DISABLED")],
      requests: [ask(1, 1), ask(2, 2, { vehicleType: "ELECTRIC" })],
    });
    expect(result.assignments.map((a) => [a.unitId, a.spotId])).toEqual([[2, 2]]);
    expect(result.waitlist.map((w) => w.requestId)).toEqual([1]);
  });

  it("counts a flat once and gives its second vehicle a leftover place", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units,
      spots: [spot(1, "COVERED"), spot(2, "COVERED"), spot(3, "OPEN"), spot(4, "OPEN")],
      previousAssignments: [held(1, 1, "COVERED"), held(2, 2, "COVERED")],
      requests: [ask(1, 3), ask(2, 3, { requestDate: "2026-12-02T10:00:00.000Z" })],
    });
    expect(result.summary.movedOutCount).toBe(1);
    expect(result.assignments.find((a) => a.unitId === 2)?.spotId).toBe(2);
    expect(result.assignments.find((a) => a.requestId === 2)?.area).toBe("OPEN");
    expect(result.waitlist).toEqual([]);
  });

  it("leaves manual assignments alone", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, spots: [spot(1, "COVERED"), spot(2, "COVERED")], previousAssignments: [],
      requests: [ask(1, 1)],
      pinned: [{ spotId: 1, spotNo: "K-1", area: "COVERED", unitId: 5, requestId: null, vehicleType: "SUV",
        plate: "M5", vehicleModel: null, previousArea: null, note: null }],
    });
    expect(result.assignments.map((a) => [a.unitId, a.spotId, a.rotationAction])).toEqual([
      [5, 1, "MANUAL"],
      [1, 2, "NEW"],
    ]);
  });

  it("reports previous holders whose place disappeared instead of dropping them", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, spots: [spot(1, "OPEN")], requests: [],
      previousAssignments: [held(1, 1, "OPEN"), held(2, 99, "OPEN")],
    });
    expect(result.assignments.map((a) => a.unitId)).toEqual([1]);
    expect(result.waitlist.map((w) => [w.unitId, w.requestId])).toEqual([[2, null]]);
  });

  it("swaps the real Doruk Park list flat by flat and keeps every car", () => {
    const covered: Record<number, number[]> = {
      25: [29, 36, 44], 33: [30], 31: [32], 10: [34], 26: [35], 18: [37], 28: [38, 47], 24: [39],
      6: [40], 19: [41], 11: [42], 27: [43],
    };
    const open: Record<number, number[]> = {
      3: [1, 13], 15: [2], 23: [3, 4], 12: [5], 29: [6, 7], 14: [8], 33: [9, 27], 32: [10, 11], 1: [12], 6: [14],
      17: [15, 22], 7: [16], 16: [17], 5: [18], 30: [19], 18: [20], 4: [25], 9: [23], 22: [24, 28],
    };
    const list = (map: Record<number, number[]>, area: "COVERED" | "OPEN") =>
      Object.entries(map).flatMap(([unit, nos]) => nos.map((no) => ({ ...held(Number(unit), no, area), plate: null })));
    const previous = [...list(covered, "COVERED"), ...list(open, "OPEN")].sort((a, b) => a.spotId - b.spotId);
    const result = computeParkingRotation({
      startUnitNo: "1", includeOpenHolders: true, requests: [], previousAssignments: previous,
      units: Array.from({ length: 33 }, (_, i) => ({ id: i + 1, unitNo: String(i + 1) })),
      spots: previous.map((p) => spot(p.spotId, p.area)),
    });
    const inside = result.assignments.filter((a) => a.area === "COVERED").map((a) => a.unitId).sort((a, b) => a - b);
    expect(inside).toEqual([1, 3, 4, 5, 7, 9, 12, 14, 15, 16, 17, 22, 23, 29, 30]);
    expect(result.assignments).toHaveLength(previous.length);
    expect(new Set(result.assignments.map((a) => a.spotId)).size).toBe(previous.length);
    for (const unit of new Set(previous.map((p) => p.unitId))) {
      expect(result.assignments.filter((a) => a.unitId === unit)).toHaveLength(previous.filter((p) => p.unitId === unit).length);
    }
    expect(result.waitlist.map((w) => w.unitId)).toEqual([32]);
  });

  it("lets a flat that asked for the open lot stay outside during the swap", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, includeOpenHolders: true,
      spots: [spot(1, "COVERED"), spot(2, "OPEN"), spot(3, "OPEN")],
      previousAssignments: [held(1, 1, "COVERED"), held(2, 2, "OPEN"), held(3, 3, "OPEN")],
      requests: [ask(1, 2, { requestedArea: "OPEN" })],
    });
    expect(result.assignments.map((a) => [a.unitId, a.spotId])).toEqual([[3, 1], [2, 2], [1, 3]]);
  });
});
