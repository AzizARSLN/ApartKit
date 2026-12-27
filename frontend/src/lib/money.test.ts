import { describe, expect, it } from "vitest";
import { parseMoney, toMoneyField } from "./money";

describe("parseMoney", () => {
  it.each([
    ["2500", "2500.00"],
    ["2.500", "2500.00"],
    ["2.500,00", "2500.00"],
    ["1.250,5", "1250.50"],
    ["12,75", "12.75"],
    ["2500.00", "2500.00"],
    ["₺ 1.234.567,89", "1234567.89"],
    ["0", "0.00"],
  ])("%s → %s", (input, expected) => expect(parseMoney(input)).toBe(expected));

  it.each(["", "abc", "-5", "1,234.50", "12,345", "1.2.3"])("rejects %s", (input) =>
    expect(parseMoney(input)).toBeNull(),
  );

  it("round-trips what the field shows", () => {
    expect(parseMoney(toMoneyField("46600.00"))).toBe("46600.00");
  });
});
