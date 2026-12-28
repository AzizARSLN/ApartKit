import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export function useKurum() {
  return useQuery({
    queryKey: ["kurum"],
    queryFn: () => api<{ name: string; siteId: number }>("/kurum/me"),
    staleTime: Infinity,
  });
}

/** Siteye bağlı yönetim sorgusu; site bilgisi gelince çalışır. */
export function useSiteQuery<T>(key: string, path: (siteId: number) => string) {
  const kurum = useKurum();
  const siteId = kurum.data?.siteId;
  const query = useQuery({ queryKey: [key, siteId], enabled: !!siteId, queryFn: () => api<T>(path(siteId!)) });
  return kurum.data ? query : { ...query, isLoading: kurum.isLoading, error: kurum.error, refetch: kurum.refetch };
}

export type Resident = {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  unitNo: string | null;
  residentType: string | null;
};

export type StaffTicket = {
  id: number;
  unitNo: string | null;
  title: string;
  description: string | null;
  category: string;
  status: string;
  createdAt: string;
  fromResident: boolean;
  createdByName: string | null;
};

export const useTickets = () => useSiteQuery<StaffTicket[]>("tickets", (id) => `/tickets?siteId=${id}`);
export const useResidents = () =>
  useSiteQuery<{ items: Resident[] }>("residents", (id) => `/residents?siteId=${id}&pageSize=200`);

export type BankPayment = {
  id: number;
  transactionDate: string;
  senderName: string | null;
  description: string | null;
  amount: string;
  direction: string;
  matchedUnitId: number | null;
  approvalProblem: string | null;
};
export const useBankPayments = () =>
  useSiteQuery<{ items: BankPayment[] }>(
    "bank-payments",
    (id) => `/banking/transactions?siteId=${id}&matchStatus=SUGGESTED&pageSize=200`,
  );

export type Dashboard = {
  chargeTotalThisMonth: string;
  paymentTotalThisMonth: string;
  openDebt: string;
  overdue: string;
  pendingBankCount: number;
  openTicketCount: number;
};
export const useDashboard = () => useSiteQuery<Dashboard>("dashboard", (id) => `/reports/dashboard?siteId=${id}`);
