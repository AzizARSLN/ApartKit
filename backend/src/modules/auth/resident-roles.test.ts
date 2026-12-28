import { describe, expect, it } from "vitest";
import { hasPermission, Permission } from "../../shared/auth/rbac.js";
import { rolesForResident } from "./resident-roles.js";

describe("rolesForResident", () => {
  it("gives owners and renters no management permission", () => {
    for (const isRenter of [true, false]) {
      const roles = rolesForResident(isRenter, null);
      expect(roles).toEqual([isRenter ? "RENTER" : "OWNER"]);
      expect(Object.values(Permission).some((p) => hasPermission(roles, p))).toBe(false);
    }
  });

  it("adds the management duty to the resident's own role", () => {
    expect(rolesForResident(false, "MANAGER")).toEqual(["OWNER", "SITE_MANAGER"]);
    const assistant = rolesForResident(true, "ASSISTANT_MANAGER");
    expect(assistant).toEqual(["RENTER", "BOARD_MEMBER"]);
    expect(hasPermission(assistant, Permission.PAYMENT_CREATE)).toBe(false);
    expect(hasPermission(assistant, Permission.TICKET_MANAGE)).toBe(true);
  });
});
