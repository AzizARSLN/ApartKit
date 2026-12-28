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
    expect(result.waitlist.map((w) => w.requestId)).toEqual([2]);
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

  it("keeps flats without a request where they are", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, requests: [], spots: [spot(1, "COVERED"), spot(2, "OPEN")],
      previousAssignments: [held(1, 1, "COVERED"), held(2, 2, "OPEN")],
    });
    expect(result.assignments.map((a) => [a.unitId, a.spotId, a.rotationAction])).toEqual([[1, 1, "KEPT"], [2, 2, "KEPT"]]);
  });

  it("matches each car of a flat to its own place and reports places nobody asked for", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, previousAssignments: [held(1, 1, "COVERED"), held(1, 2, "OPEN"), held(1, 3, "OPEN")],
      spots: [spot(1, "COVERED"), spot(2, "OPEN"), spot(3, "OPEN")],
      requests: [
        ask(1, 1, { currentArea: "OPEN", requestedArea: "OPEN" }),
        ask(2, 1, { currentArea: "COVERED" }),
      ],
    });
    expect(result.assignments.map((a) => [a.requestId, a.spotId])).toEqual([[2, 1], [1, 2]]);
    expect(result.released.map((r) => r.spotId)).toEqual([3]);
  });

  it("trades a covered car that wants out before taking anyone's turn", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", outUnitNo: "2", swapCount: 0, units,
      spots: [spot(1, "COVERED"), spot(2, "COVERED"), spot(3, "OPEN")],
      previousAssignments: [held(1, 1, "COVERED"), held(2, 2, "COVERED"), held(3, 3, "OPEN")],
      requests: [
        ask(1, 1, { currentArea: "COVERED", requestedArea: "OPEN" }),
        ask(2, 3, { currentArea: "OPEN" }),
      ],
    });
    expect(result.assignments.map((a) => [a.unitId, a.spotId])).toEqual([[3, 1], [2, 2], [1, 3]]);
  });

  it("does not push a flat out for another flat's second car", () => {
    const result = computeParkingRotation({
      startUnitNo: "1", units, spots: [spot(1, "COVERED"), spot(2, "COVERED"), spot(3, "OPEN")],
      previousAssignments: [held(1, 1, "COVERED"), held(2, 2, "COVERED"), held(1, 3, "OPEN")],
      requests: [ask(1, 1, { currentArea: "COVERED" }), ask(2, 1, { currentArea: "OPEN" })],
    });
    expect(result.summary.movedOutCount).toBe(0);
    expect(result.waitlist.map((w) => w.requestId)).toEqual([2]);
  });

  describe("Doruk Park 2027", () => {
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
    const spots = [...previous.map((p) => spot(p.spotId, p.area)), spot(26, "OPEN")];
    // [daire, bugün, istenen, bugünkü yer no]: K kapalı, A açık, - boş
    const forms: Array<[number, string, string, number?]> = [
      [3, "A", "A"], [3, "A", "A"], [19, "K", "K"], [31, "K", "K"], [30, "A", "A"], [25, "K", "K"], [32, "A", "A"],
      [32, "A", "A"], [33, "A", "A"], [33, "K", "K"], [17, "A", "K"], [17, "A", "K"], [16, "A", "K"], [29, "A", "A"],
      [29, "-", "K"], [15, "A", "A"], [5, "A", "A"], [28, "K", "K"], [28, "K", "K"], [12, "A", "K"],
      [12, "A", "K", 26], [10, "K", "K"], [27, "K", "K"], [14, "A", "A"], [18, "K", "K"], [18, "A", "A"],
      [22, "A", "K"], [22, "A", "A"], [24, "K", "K"], [24, "K", "K"], [24, "A", "K"], [26, "K", "K"], [23, "A", "K"],
      [23, "A", "A"], [6, "K", "K"], [6, "A", "A"], [4, "A", "K"], [13, "A", "A"], [2, "K", "K"], [1, "A", "A"],
    ];
    const area = { K: "COVERED", A: "OPEN", "-": "NONE" } as Record<string, "COVERED" | "OPEN" | "NONE">;
    const base = {
      startUnitNo: "1", outUnitNo: "19", spots, previousAssignments: previous,
      units: Array.from({ length: 33 }, (_, i) => ({ id: i + 1, unitNo: String(i + 1) })),
      requests: forms.map(([unit, now, want, at], i) =>
        ask(i + 1, unit, { currentArea: area[now], requestedArea: area[want], currentSpotId: at ?? null })),
    };
    const inside = (r: ReturnType<typeof computeParkingRotation>) =>
      r.assignments.filter((a) => a.area === "COVERED").map((a) => a.unitId).sort((a, b) => a - b);

    it("sends flat 19 out and brings in the smallest open flat that asked", () => {
      const result = computeParkingRotation({ ...base, swapCount: 1 });
      const at = (unit: number) => result.assignments.filter((a) => a.unitId === unit).map((a) => a.spotId);
      expect(at(4)).toEqual([41]);
      expect(at(19)).toEqual([25]);
      expect(at(7)).toEqual([16]);
      expect(at(12)).toEqual([5, 26]);
      expect(at(13)).toEqual([27]);
      expect(inside(result)).toEqual([2, 4, 6, 10, 11, 18, 24, 24, 25, 26, 27, 28, 28, 31, 33]);
      expect(result.summary).toMatchObject({ movedInCount: 1, movedOutCount: 1, coveredAssigned: 15, openAssigned: 27 });
      expect(new Set(result.assignments.map((a) => a.spotId)).size).toBe(42);
      expect(result.assignments).toHaveLength(42);
      expect(result.waitlist.map((w) => w.unitId)).toEqual([12, 12, 16, 17, 17, 19, 22, 23, 24, 29]);
    });

    it("lets everyone who asked in when there is no limit", () => {
      const result = computeParkingRotation({ ...base, swapCount: null });
      expect(result.assignments.filter((a) => a.rotationAction === "MOVED_IN").map((a) => a.unitId).sort((a, b) => a - b))
        .toEqual([4, 12, 16, 17, 22, 23, 29]);
      expect(result.assignments).toHaveLength(42);
    });

    it("gives the same places again after a manual swap", () => {
      const first = computeParkingRotation({ ...base, swapCount: 1 });
      const pin = first.assignments.filter((a) => a.unitId === 17);
      const again = computeParkingRotation({ ...base, swapCount: 1, pinned: pin.slice(1) });
      expect(again.assignments.map((a) => [a.unitId, a.spotId])).toEqual(first.assignments.map((a) => [a.unitId, a.spotId]));
    });
  });
});
