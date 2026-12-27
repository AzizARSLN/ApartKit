import { describe, expect, it } from "vitest";
import { nextPeriod, periodLabel, todayLocal } from "./dates";

describe("dates", () => {
  it("uses the local calendar day just after midnight", () => {
    expect(todayLocal(new Date(2026, 11, 27, 0, 30))).toBe("2026-12-27");
  });
  it("moves to the next period across years", () => {
    expect(nextPeriod("2026-12")).toBe("2027-01");
    expect(nextPeriod("2026-09")).toBe("2026-10");
    expect(periodLabel("2026-11")).toBe("Kasım 2026");
  });
});
