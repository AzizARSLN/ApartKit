export type PaymentStatus = "PAID" | "PARTIAL" | "OPEN" | "CARRIED";

export type StatementRow = {
  unitId: number;
  unitNo: string;
  personId: number | null;
  residentName: string | null;
  managementRole?: string | null;
  note: string | null;
  dueDate: string | null;
  aidatDueDate?: string | null;
  yakitDueDate?: string | null;
  digerDueDate?: string | null;
  aidatAmount: string;
  yakitAmount: string;
  digerAmount: string;
  devirAmount: string;
  principalTotal: string;
  paidAmount: string;
  carriedAmount: string;
  principalOpen: string;
  faiz: string;
  remaining: string;
  isOverdue: boolean;
  paymentStatus: PaymentStatus;
  canRemove: boolean;
  canCollect: boolean;
};

export type PeriodStatement = {
  period: string;
  lateFeeRatePercent: string;
  lateFeeEnabled: boolean;
  rows: StatementRow[];
  totals: {
    principalTotal: string;
    paidAmount: string;
    carried: string;
    principalOpen: string;
    faiz: string;
    remaining: string;
  };
};

export type PeriodSummary = {
  period: string;
  dueDate: string | null;
  unitCount: number;
  principalTotal: string;
  paidAmount: string;
  carriedAmount: string;
  principalOpen: string;
  canDelete: boolean;
};

export type PeriodsResponse = {
  items: PeriodSummary[];
  defaults: { aidatPerUnit: string | null; lateFeeRatePercent: string | null };
};

export const STATUS_LABELS: Record<PaymentStatus, string> = {
  PAID: "Ödendi",
  PARTIAL: "Kısmi",
  OPEN: "Ödenmedi",
  CARRIED: "Devredildi",
};

export const STATUS_BADGES: Record<PaymentStatus, string> = {
  PAID: "badge-ok",
  PARTIAL: "badge-warn",
  OPEN: "badge-danger",
  CARRIED: "badge-quiet",
};

export type PayMethod = "BANK_TRANSFER" | "CASH" | "CREDIT_CARD";

export const PAY_METHODS: Record<PayMethod, string> = {
  BANK_TRANSFER: "Havale / EFT",
  CASH: "Nakit",
  CREDIT_CARD: "Kredi kartı",
};
