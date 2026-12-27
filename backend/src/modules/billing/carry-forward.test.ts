import { describe, expect, it } from "vitest";
import { carrySourceOf, planCarryRestore } from "./carry-forward.js";

describe("carry forward restore", () => {
  it("reopens only the carried part of a partially paid charge", () => {
    const plan = planCarryRestore(
      [{ id: 1, amount: "1000.00", openAmount: "0.00", carried: "600.00" }],
      "600.00",
    );
    expect(plan).toEqual({
      lines: [{ chargeId: 1, openAmount: "600.00", status: "PARTIAL" }],
      unrestored: "0.00",
    });
  });

  it("spreads over several charges and reports what has no source", () => {
    const plan = planCarryRestore(
      [
        { id: 1, amount: "1000.00", openAmount: "0.00", carried: "1000.00" },
        { id: 2, amount: "300.00", openAmount: "0.00", carried: "300.00" },
      ],
      "1500.00",
    );
    expect(plan.lines.map((l) => l.status)).toEqual(["OPEN", "OPEN"]);
    expect(plan.unrestored).toBe("200.00");
  });

  it("reads the source period from the batch description", () => {
    expect(carrySourceOf("2026-11 Bir önceki dönemden devir ← 2026-10")).toBe("2026-10");
    expect(carrySourceOf("2026-11 Aidat")).toBeNull();
  });
});
