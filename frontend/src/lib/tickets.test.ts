import { describe, expect, it } from "vitest";
import { ageText, filterTickets, sortTickets, type Ticket } from "./tickets";

const ticket = (over: Partial<Ticket>): Ticket => ({
  id: 1, unitId: 1, unitNo: "12", title: "Asansör", category: "FAULT", description: null, status: "OPEN",
  priority: "NORMAL", assignedEmployeeId: null, createdAt: "2026-12-10T09:00:00.000Z", fromResident: true,
  createdByName: "İpek Işık", commentCount: 0, ...over,
});

describe("tickets", () => {
  it("puts urgent first, then the longest waiting, finished ones last", () => {
    const sorted = sortTickets([
      ticket({ id: 1, status: "CLOSED", priority: "URGENT" }),
      ticket({ id: 2, createdAt: "2026-12-20T09:00:00.000Z" }),
      ticket({ id: 3 }),
      ticket({ id: 4, priority: "URGENT", createdAt: "2026-12-25T09:00:00.000Z" }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual([4, 3, 2, 1]);
  });

  it("searches with Turkish letters and by flat", () => {
    const list = [ticket({ id: 1 }), ticket({ id: 2, unitNo: "3", createdByName: "Ali" })];
    expect(filterTickets(list, "", "IŞIK").map((t) => t.id)).toEqual([1]);
    expect(filterTickets(list, "", "daire 3").map((t) => t.id)).toEqual([2]);
    expect(filterTickets(list, "CLOSED", "")).toEqual([]);
  });

  it("counts calendar days", () => {
    const now = new Date(2026, 11, 28, 0, 30);
    expect(ageText(new Date(2026, 11, 28, 0, 5).toISOString(), now)).toBe("bugün");
    expect(ageText(new Date(2026, 11, 27, 23, 50).toISOString(), now)).toBe("dün");
    expect(ageText(new Date(2026, 11, 20, 12, 0).toISOString(), now)).toBe("8 gün önce");
  });
});
