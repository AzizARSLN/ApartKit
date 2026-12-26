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
});
