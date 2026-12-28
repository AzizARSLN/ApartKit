import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./api";

export type Unit = {
  id: number;
  unitNo: string;
  isRenter: boolean;
  open: string;
  overdue: string;
  dueDate: string | null;
  period: string | null;
};

export type Summary = {
  site: { name: string; phone: string | null; email: string | null; address: string | null };
  fullName: string;
  units: Unit[];
  bankAccounts: Array<{ bankName: string; iban: string; accountName: string }>;
  announcements: Array<{ id: number; title: string; publishedAt: string | null }>;
  openTicketCount: number;
};

export function useSummary() {
  return useQuery({ queryKey: ["me", "summary"], queryFn: () => api<Summary>("/me/summary") });
}

/** Birden fazla dairesi olan sakin için seçili daire */
export function useUnitChoice(units: Unit[] | undefined) {
  const [id, setId] = useState<number | null>(null);
  const unit = units?.find((u) => u.id === id) ?? units?.[0];
  return { unit, setId };
}
