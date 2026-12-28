import { describe, expect, it } from "vitest";
import { normalizeDescription } from "./fingerprint.js";
import { extractPayerName, parseSignedAmount } from "./parsers.js";
import {
  classificationToMatchStatus,
  extractUnitRefs,
  scoreBankTransaction,
  scoreToClassification,
  type UnitScoreCandidate,
} from "./scoring.js";

function candidate(partial: Partial<UnitScoreCandidate> & { unitId: number }): UnitScoreCandidate {
  return {
    blockCode: "A",
    blockName: "A BLOK",
    unitNo: "12",
    personNamesNormalized: [normalizeDescription("AHMET YILMAZ")],
    openChargeTotal: "2500.00",
    hasIbanMapping: false,
    hasIbanPaymentHistory: false,
    hasPaymentHistory: false,
    ...partial,
  };
}

describe("extractUnitRefs", () => {
  it("parses A BLOK 12", () => {
    expect(extractUnitRefs("A BLOK 12 EYLUL AIDAT")).toEqual([
      { blockHint: "A", unitNo: "12" },
    ]);
  });

  it("parses A/12 and A-12", () => {
    expect(extractUnitRefs("odeme A/12")).toContainEqual({ blockHint: "A", unitNo: "12" });
    expect(extractUnitRefs("odeme A-12")).toContainEqual({ blockHint: "A", unitNo: "12" });
  });

  it("parses DAIRE 12, D:12, D12", () => {
    expect(extractUnitRefs("DAIRE 12")).toContainEqual({ blockHint: null, unitNo: "12" });
    expect(extractUnitRefs("D:12")).toContainEqual({ blockHint: null, unitNo: "12" });
    expect(extractUnitRefs("AIDAT D12")).toContainEqual({ blockHint: null, unitNo: "12" });
  });
});

describe("score bands", () => {
  it("maps score to classification and match_status", () => {
    expect(scoreToClassification(90)).toBe("AUTO_CONFIDENT");
    expect(scoreToClassification(89)).toBe("SUGGESTED");
    expect(scoreToClassification(70)).toBe("SUGGESTED");
    expect(scoreToClassification(69)).toBe("REVIEW_REQUIRED");
    expect(classificationToMatchStatus("AUTO_CONFIDENT")).toBe("SUGGESTED");
    expect(classificationToMatchStatus("SUGGESTED")).toBe("SUGGESTED");
    expect(classificationToMatchStatus("REVIEW_REQUIRED")).toBe("REVIEW_REQUIRED");
    expect(classificationToMatchStatus(null)).toBe("UNMATCHED");
  });

  it("scores AUTO_CONFIDENT for IBAN + description + amount", () => {
    const result = scoreBankTransaction(
      {
        amount: "2500.00",
        senderName: "AHMET YILMAZ",
        description: "A BLOK 12 EYLUL AIDAT",
      },
      [
        candidate({
          unitId: 1,
          hasIbanMapping: true,
          hasPaymentHistory: true,
        }),
      ],
    );

    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.classification).toBe("AUTO_CONFIDENT");
    expect(result.matchStatus).toBe("SUGGESTED");
    expect(result.unitId).toBe(1);
    expect(result.reasons).toEqual(
      expect.arrayContaining(["IBAN_MAPPING", "DESCRIPTION_UNIT", "AMOUNT_EQUALS_OPEN_TOTAL"]),
    );
  });

  it("scores SUGGESTED band for description + amount only", () => {
    const result = scoreBankTransaction(
      {
        amount: "2500.00",
        senderName: "UNKNOWN",
        description: "A BLOK 12",
      },
      [candidate({ unitId: 2 })],
    );
    // 70 daire no + 10 tutar
    expect(result.score).toBe(80);
    expect(result.classification).toBe("SUGGESTED");
    expect(result.matchStatus).toBe("SUGGESTED");
  });

  it("suggests the flat by the resident's name alone", () => {
    const result = scoreBankTransaction(
      { amount: "100.00", senderName: "AHMET YILMAZ", description: "AIDAT" },
      [candidate({ unitId: 3 }), candidate({ unitId: 4, unitNo: "13", personNamesNormalized: ["VELI KAYA"] })],
    );
    expect(result).toMatchObject({ unitId: 3, score: 70, matchStatus: "SUGGESTED" });
  });

  it("never picks a flat because the amount fits", () => {
    const result = scoreBankTransaction(
      { amount: "2500.00", senderName: "XYZ ABC", description: "aidat" },
      [candidate({ unitId: 1, hasPaymentHistory: true }), candidate({ unitId: 2, unitNo: "13" })],
    );
    expect(result).toMatchObject({ unitId: null, matchStatus: "UNMATCHED" });
  });

  it("asks for a check when the flat number and the name point to different flats", () => {
    const flats = [
      candidate({ unitId: 1, unitNo: "12", personNamesNormalized: ["VELI KAYA"] }),
      candidate({ unitId: 2, unitNo: "13" }),
    ];
    expect(scoreBankTransaction({ amount: "1.00", senderName: "AHMET YILMAZ", description: "DAIRE 12" }, flats))
      .toMatchObject({ unitId: 1, matchStatus: "REVIEW_REQUIRED" });
  });

  it("returns UNMATCHED when no signals", () => {
    const result = scoreBankTransaction(
      {
        amount: "100.00",
        senderName: "XYZ",
        description: "random",
      },
      [candidate({ unitId: 4, personNamesNormalized: [], openChargeTotal: "999.00" })],
    );
    expect(result.unitId).toBeNull();
    expect(result.matchStatus).toBe("UNMATCHED");
    expect(result.classification).toBeNull();
  });
});

describe("DenizBank descriptions", () => {
  const flat = (no: string) => ({ blockHint: null, unitNo: no });
  it.each([
    ["AD SOYAD DP SİTESİ DAİRE/13 EYLÜL EKİM 2026  AİDAT ÖDEME Banka: 0064 SN: 100", "13"],
    ["AD SOYAD 18 Nolu Daire Ekim 2026 Aidat\\Yakıt\\Ek Ödeme Banka: 0111 SN: 1000200030", "18"],
    ["AD SOYAD d:15 Banka: 0064 SN: 1000200030", "15"],
    ["AD SOYAD Aidat/31 Numara Banka: 0015 SN: 1000200030", "31"],
    ["SN: 1000200 AD SOYAD DAIRE28 EKIM 2026 AIDATI", "28"],
    ["AD SOYAD 7 kat No.32 daire Banka: 0067 SN: 1000200030", "32"],
    ["AD SOYAD daire:10 Banka: 0015 SN: 1000200030", "10"],
    ["AD SOYAD AD SOYAD-29 Daire Aidatı Banka: 0015 SN: 1000200030", "29"],
    ["AD SOYAD- D.No: 16 Site aidatı", "16"],
    ["AD SOYAD  D.N : 19 Aidat-Yakıt", "19"],
    ["AD SOYAD 2026  Ekim ayı 14 No'lu Daire'nin  Aidat  ödemesi", "14"],
    ["AD SOYAD dorukpark daire-12 aidat", "12"],
  ])("%s", (text, no) => {
    expect(extractUnitRefs(text)).toEqual([flat(no)]);
  });

  it("does not read bank codes and dates as flats", () => {
    expect(extractUnitRefs("AD SOYAD Aidat Banka: 0015 SN: 1000200030")).toEqual([]);
    expect(extractUnitRefs("AD SOYAD AİDAT ÖDEMESİ - Ekim 2026 Ödemesi")).toEqual([]);
  });

  it("reads the payer name the bank puts first", () => {
    expect(extractPayerName("SN: 1000200 ALİ CAN DEMİR 8 nolu daire ekim ayı")).toBe("ALİ CAN DEMİR");
    expect(extractPayerName("VELİ KAYA Veli Kaya Ekim 2026  Aidat ödemesi")).toBe("VELİ KAYA");
    expect(extractPayerName("AYŞE IŞIK EYLÜL AIDAT UCRETI")).toBe("AYŞE IŞIK");
    expect(extractPayerName("1003922772 nolu ELEKTRİK Fatura ödemesi")).toBeNull();
  });

  it("reads thousands without decimals", () => {
    expect(parseSignedAmount("5.000")?.amount).toBe("5000.00");
    expect(parseSignedAmount("-5,600.00")).toEqual({ amount: "5600.00", negative: true });
    expect(parseSignedAmount("2.500,50")?.amount).toBe("2500.50");
  });
});
