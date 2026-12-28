import { describe, expect, it } from "vitest";
import { siteTitle } from "./siteTitle";

describe("siteTitle", () => {
  it("softens an all caps name with Turkish letters", () => {
    expect(siteTitle("IŞIK İNCİ SİTESİ")).toBe("Işık İnci Sitesi");
  });
  it("keeps a name that is already mixed case", () => {
    expect(siteTitle("Gölbaşı Doruk Park Sitesi")).toBe("Gölbaşı Doruk Park Sitesi");
  });
});
