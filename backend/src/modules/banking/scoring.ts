import { normalizeDescription } from "./fingerprint.js";

export type MatchClassification = "AUTO_CONFIDENT" | "SUGGESTED" | "REVIEW_REQUIRED";
export type MatchStatusMapped = "SUGGESTED" | "REVIEW_REQUIRED" | "UNMATCHED";

export type UnitRefHint = {
  blockHint: string | null;
  unitNo: string;
};

export type UnitScoreCandidate = {
  unitId: number;
  blockCode: string | null;
  blockName: string | null;
  unitNo: string;
  /** Already normalized person full names */
  personNamesNormalized: string[];
  openChargeTotal: string;
  hasIbanMapping: boolean;
  hasIbanPaymentHistory: boolean;
  hasPaymentHistory: boolean;
  /** Bu gönderenin daha önce onaylanan ödemesi bu daireye işlenmiş */
  hasPayerHistory?: boolean;
};

export type ScoreResult = {
  unitId: number | null;
  score: number;
  classification: MatchClassification | null;
  reasons: string[];
  matchStatus: MatchStatusMapped;
};

export function classificationToMatchStatus(
  classification: MatchClassification | null,
): MatchStatusMapped {
  if (!classification) return "UNMATCHED";
  if (classification === "REVIEW_REQUIRED") return "REVIEW_REQUIRED";
  return "SUGGESTED";
}

export function scoreToClassification(score: number): MatchClassification {
  if (score >= 90) return "AUTO_CONFIDENT";
  if (score >= 70) return "SUGGESTED";
  return "REVIEW_REQUIRED";
}

/** Bankanın eklediği "Banka: 0064 SN: 387" ve "SN: 123" numaraları daire numarası sanılmasın. */
function withoutBankCodes(description: string): string {
  return description.replace(/Banka\s*:\s*\d+/gi, " ").replace(/\bSN\s*:\s*\d+/gi, " ");
}

/** Açıklamadaki daire yazımları: "18 Nolu Daire", "D.No: 16", "No.32 daire", "DAİRE/13", "31 Numara", "A BLOK 12"… */
export function extractUnitRefs(description: string | null | undefined): UnitRefHint[] {
  if (!description) return [];
  const raw = withoutBankCodes(description);
  const text = normalizeDescription(raw);
  const found: UnitRefHint[] = [];

  const push = (blockHint: string | null, no: string) => {
    const unitNo = normalizeUnitNo(no);
    if (found.some((f) => f.unitNo === unitNo && (f.blockHint === blockHint || blockHint === null))) return;
    found.push({ blockHint, unitNo });
  };

  for (const m of text.matchAll(/\b([A-Z0-9]+) BLOK (?:(?:DAIRE|D|NO) )*(\d{1,4})\b/g)) push(m[1], m[2]);
  for (const m of raw.toUpperCase().matchAll(/(?<![A-Z0-9])([A-Z]\d?)\s*[/-]\s*(\d{1,4})\b/g)) push(m[1], m[2]);
  for (const pattern of [
    /\bDAIRE ?(?:NO |NUMARA |N )?(\d{1,4})\b/g,
    /\bD ?(?:NO |N )?(\d{1,4})\b/g,
    /\b(?:NO|NUMARA) (\d{1,4})\b/g,
    /\b(\d{1,4}) ?(?:NOLU|NO LU|NUMARALI|NUMARA|DAIRE)\b/g,
  ]) {
    for (const m of text.matchAll(pattern)) push(null, m[1]);
  }
  return found;
}

function normalizeUnitNo(unitNo: string): string {
  return String(Number(unitNo) || unitNo).replace(/^0+/, "") || unitNo;
}

function normalizeBlockToken(value: string | null | undefined): string {
  if (!value) return "";
  return normalizeDescription(value).replace(/\s+/g, "");
}

function descriptionMatchesUnit(hints: UnitRefHint[], candidate: UnitScoreCandidate): boolean {
  const unitNo = normalizeUnitNo(candidate.unitNo);
  const blockCode = normalizeBlockToken(candidate.blockCode);
  const blockName = normalizeBlockToken(candidate.blockName);

  for (const hint of hints) {
    const hintUnit = normalizeUnitNo(hint.unitNo);
    if (hintUnit !== unitNo) continue;
    if (!hint.blockHint) return true;
    const hb = normalizeBlockToken(hint.blockHint);
    if (!hb) return true;
    if (hb === blockCode || hb === blockName) return true;
    if (blockCode && (blockCode.startsWith(hb) || hb.startsWith(blockCode))) return true;
  }
  return false;
}

function nameMatches(
  tx: { senderName?: string | null; description?: string | null },
  personNamesNormalized: string[],
): boolean {
  const payer = normalizeDescription(tx.senderName);
  const text = ` ${payer} ${normalizeDescription(withoutBankCodes(tx.description ?? ""))} `;
  const payerWords = new Set(payer.split(" "));
  return personNamesNormalized.some((person) => {
    const words = person.split(" ");
    if (words.length < 2) return false;
    // İkinci ad bankada olup kayıtta olmayabilir: ilk ad ve soyad yeter
    return text.includes(` ${person} `) || (payerWords.has(words[0]) && payerWords.has(words[words.length - 1]));
  });
}

/** Dairenin kim olduğunu gösteren deliller. Tutar tek başına daire göstermez, çünkü aidat herkeste aynıdır. */
const IDENTITY_POINTS = 70;

export function scoreUnitCandidate(
  tx: {
    amount: string;
    senderName?: string | null;
    description?: string | null;
  },
  candidate: UnitScoreCandidate,
  hints: UnitRefHint[],
): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  if (candidate.hasIbanMapping || candidate.hasIbanPaymentHistory) {
    reasons.push(candidate.hasIbanMapping ? "IBAN_MAPPING" : "IBAN_PAYMENT_HISTORY");
  }
  if (candidate.hasPayerHistory) reasons.push("PAYER_HISTORY");
  if (descriptionMatchesUnit(hints, candidate)) reasons.push("DESCRIPTION_UNIT");
  if (nameMatches(tx, candidate.personNamesNormalized)) reasons.push("NAME_MATCH");
  if (reasons.length === 0) return { score: 0, reasons };

  let score = IDENTITY_POINTS + (reasons.length - 1) * 20;
  if (tx.amount === candidate.openChargeTotal && Number(tx.amount) > 0) {
    score += 10;
    reasons.push("AMOUNT_EQUALS_OPEN_TOTAL");
  }
  if (candidate.hasPaymentHistory) {
    score += 5;
    reasons.push("PAYMENT_HISTORY");
  }
  return { score: Math.min(100, score), reasons };
}

export function scoreBankTransaction(
  tx: {
    amount: string;
    senderName?: string | null;
    description?: string | null;
  },
  candidates: UnitScoreCandidate[],
): ScoreResult {
  const hints = extractUnitRefs(tx.description);
  const scored = candidates
    .map((candidate) => ({ unitId: candidate.unitId, ...scoreUnitCandidate(tx, candidate, hints) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);
  const best = scored[0];

  // Deliller iki ayrı daireyi gösteriyorsa seçim yöneticiye bırakılır.
  if (scored.length > 1) {
    const described = scored.filter((c) => c.reasons.includes("DESCRIPTION_UNIT"));
    const only = described.length === 1 ? described[0] : null;
    return {
      unitId: only?.unitId ?? null,
      score: only ? 60 : 0,
      classification: "REVIEW_REQUIRED",
      reasons: [only ? "CONFLICT" : "AMBIGUOUS", ...(only?.reasons ?? [])],
      matchStatus: only ? "REVIEW_REQUIRED" : "UNMATCHED",
    };
  }

  if (!best) {
    return {
      unitId: null,
      score: 0,
      classification: null,
      reasons: [],
      matchStatus: "UNMATCHED",
    };
  }

  const classification = scoreToClassification(best.score);
  return {
    unitId: best.unitId,
    score: best.score,
    classification,
    reasons: best.reasons,
    matchStatus: classificationToMatchStatus(classification),
  };
}
