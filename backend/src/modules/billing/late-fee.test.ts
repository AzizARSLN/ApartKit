import { describe, expect, it } from "vitest";
import { calculateLateFee } from "./late-fee.js";

describe("late fee", () => {
  it("accepts the 4-decimal rate stored in the database", () => {
    expect(calculateLateFee("1000.00", "2.0000")).toBe("20.00");
    expect(calculateLateFee("1000.00", "1.2500")).toBe("12.50");
    expect(calculateLateFee("1000.00", "2")).toBe("20.00");
  });

  it("returns zero for zero rate or zero debt", () => {
    expect(calculateLateFee("1000.00", "0.0000")).toBe("0.00");
    expect(calculateLateFee("0.00", "2.0000")).toBe("0.00");
  });
});
