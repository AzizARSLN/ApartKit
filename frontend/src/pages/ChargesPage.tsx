import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Notice } from "../components/Drawer";
import { ErrorState, LoadingRows, PageHeader } from "../components/ui";
import { api, formatMoney } from "../lib/api";
import { periodLabel } from "../lib/dates";
import { useKurum } from "../lib/useSite";
import { NewPeriodForm } from "./charges/NewPeriodForm";
import { PeriodDetail } from "./charges/PeriodDetail";
import type { PeriodsResponse, PeriodSummary } from "./charges/types";

const NEW = "yeni";

export function ChargesPage() {
  const kurum = useKurum();
  const siteId = kurum.data?.siteId ?? undefined;
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);

  const periods = useQuery({
    queryKey: ["billing-periods", siteId],
    enabled: !!siteId,
    queryFn: () => api<PeriodsResponse>(`/billing/periods?siteId=${siteId}`),
  });
  const items = periods.data?.items ?? [];
  const wanted = params.get("donem");
  // Ekran, tahsilat yapılacak son dönemle açılır; seçim adreste durur.
  const current = items.find((p) => p.period === wanted) ?? items[0] ?? null;
  const creating = wanted === NEW || (periods.isSuccess && items.length === 0);
  const select = (value: string | null) => setParams(value ? { donem: value } : {}, { replace: true });

  return (
    <div className="page">
      <PageHeader
        title="Aidat ve tahakkuk"
        actions={
          creating || !periods.isSuccess ? null : (
            <button className="btn" type="button" onClick={() => select(NEW)}>
              <Plus size={16} aria-hidden /> Yeni dönem aç
            </button>
          )
        }
      />
      <Notice text={notice} onClose={clearNotice} />
      {kurum.isError || periods.isError ? (
        <ErrorState
          error={kurum.error ?? periods.error}
          onRetry={() => void (kurum.isError ? kurum.refetch() : periods.refetch())}
        />
      ) : null}
      {periods.isLoading || kurum.isLoading ? <LoadingRows rows={6} /> : null}

      {periods.data && siteId ? (
        <div className={items.length > 0 ? "dues-layout" : ""}>
          {items.length > 0 ? (
            <PeriodList items={items} selected={creating ? null : (current?.period ?? null)} onSelect={select} />
          ) : null}
          {creating ? (
            <NewPeriodForm
              siteId={siteId}
              periods={periods.data}
              onCancel={items.length > 0 ? () => select(null) : undefined}
              onCreated={(period) => {
                setNotice(`${periodLabel(period)} dönemi açıldı.`);
                select(period);
              }}
            />
          ) : current ? (
            <PeriodDetail
              key={current.period}
              siteId={siteId}
              kurumName={kurum.data?.name ?? "Site"}
              summary={current}
              onNotice={setNotice}
              onCancelled={(message) => {
                setNotice(message);
                select(null);
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PeriodList({
  items,
  selected,
  onSelect,
}: {
  items: PeriodSummary[];
  selected: string | null;
  onSelect: (period: string) => void;
}) {
  return (
    <nav className="period-list" aria-label="Dönemler">
      {items.map((p, i) => {
        const year = p.period.slice(0, 4);
        const open = Number(p.principalOpen);
        return (
          <div key={p.period} className="contents">
            {i === 0 || items[i - 1]?.period.slice(0, 4) !== year ? <h2>{year}</h2> : null}
            <button
              type="button"
              aria-current={selected === p.period ? "true" : undefined}
              onClick={() => onSelect(p.period)}
            >
              <span>{periodLabel(p.period).replace(` ${year}`, "")}</span>
              <small>{open > 0 ? `${formatMoney(open)} bekliyor` : "Kapandı"}</small>
            </button>
          </div>
        );
      })}
    </nav>
  );
}
