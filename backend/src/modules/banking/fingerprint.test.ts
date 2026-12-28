import { describe, expect, it } from "vitest";
import { buildBankFingerprint, normalizeDescription } from "./fingerprint.js";

describe("bank fingerprint", () => {
  it("is stable for same payload", () => {
    const a = buildBankFingerprint({
      bankAccountId: 1,
      transactionDate: "2026-09-01",
      valueDate: "2026-09-01",
      amount: "2500.00",
      direction: "IN",
      senderIban: "TR00",
      bankReference: null,
      normalizedDescription: normalizeDescription("A BLOK 12 aidat"),
    });
    const b = buildBankFingerprint({
      bankAccountId: 1,
      transactionDate: "2026-09-01",
      valueDate: "2026-09-01",
      amount: "2500.00",
      direction: "IN",
      senderIban: "TR00",
      bankReference: null,
      normalizedDescription: normalizeDescription("A BLOK 12 aidat"),
    });
    expect(a).toBe(b);
  });

  it("prefers bank reference when present", () => {
    const a = buildBankFingerprint({
      bankAccountId: 1,
      transactionDate: "2026-09-01",
      valueDate: null,
      amount: "1.00",
      direction: "IN",
      senderIban: null,
      bankReference: "ABC123",
      normalizedDescription: "x",
    });
    const b = buildBankFingerprint({
      bankAccountId: 1,
      transactionDate: "2099-01-01",
      valueDate: null,
      amount: "1.00",
      direction: "IN",
      senderIban: null,
      bankReference: "ABC123",
      normalizedDescription: "y",
    });
    expect(a).toBe(b);
  });

  it("keeps a transfer and its fee apart although they share a receipt number", () => {
    const row = (amount: string) =>
      buildBankFingerprint({
        bankAccountId: 1, transactionDate: "2026-10-24", valueDate: null, amount, direction: "OUT",
        senderIban: null, bankReference: "24102026100020003000", normalizedDescription: null,
      });
    expect(row("5600.00")).not.toBe(row("8.37"));
  });
});
