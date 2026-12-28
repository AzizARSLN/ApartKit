import { describe, expect, it } from "vitest";
import { normalizeMobile } from "./session.js";

describe("normalizeMobile", () => {
  it.each(["0532 000 00 00", "+90 532 000 00 00", "5320000000", "0090(532)0000000"])("accepts %s", (value) => {
    expect(normalizeMobile(value)).toBe("5320000000");
  });
  it.each(["0312 000 00 00", "532000000", "ali@ornek.com"])("rejects %s", (value) => {
    expect(normalizeMobile(value)).toBeNull();
  });
});
