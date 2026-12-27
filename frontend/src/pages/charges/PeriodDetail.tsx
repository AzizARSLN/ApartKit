import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Printer } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { ConfirmButton, Drawer, Field } from "../../components/Drawer";
import { ReportEditorModal } from "../../components/ReportEditorModal";
import { EmptyState, ErrorState, FormError, formatDateTr, LoadingRows } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { periodLabel } from "../../lib/dates";
import {
  buildPeriodReportHtml,
  defaultReportLayout,
  parseReportLayout,
  type ReportInput,
  type ReportLayout,
} from "../../lib/periodReport";
import { printHtmlDocument } from "../../lib/printHtml";
import { FuelImport } from "./FuelImport";
import { type PeriodStatement, type PeriodSummary, STATUS_BADGES, STATUS_LABELS, type StatementRow } from "./types";
import { UnitDrawer } from "./UnitDrawer";

type Filter = "all" | "debt" | "paid" | "carried";
type Panel = "fuel" | "add" | "cancel" | "report" | null;

const layoutKey = (siteId: number) => `apartkit.periodReport.v1.${siteId}`;

function loadLayout(siteId: number): ReportLayout {
  try {
    return parseReportLayout(localStorage.getItem(layoutKey(siteId)));
  } catch {
    return defaultReportLayout();
  }
}

function saveLayout(siteId: number, layout: ReportLayout): void {
  try {
    localStorage.setItem(layoutKey(siteId), JSON.stringify(layout));
  } catch {
    // Düzen kaydedilemese de rapor bu oturumda yazdırılabilir.
  }
}

const sum = (rows: StatementRow[], key: "principalTotal" | "paidAmount" | "principalOpen" | "faiz") =>
  rows.reduce((acc, r) => acc + Math.round(Number(r[key]) * 100), 0) / 100;

export function PeriodDetail({
  siteId,
  kurumName,
  summary,
  onNotice,
  onCancelled,
}: {
  siteId: number;
  kurumName: string;
  summary: PeriodSummary;
  onNotice: (message: string) => void;
  onCancelled: (message: string) => void;
}) {
  const { period } = summary;
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [unitId, setUnitId] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);

  const statement = useQuery({
    queryKey: ["period-statement", siteId, period],
    queryFn: () => api<PeriodStatement>(`/billing/period-statement?siteId=${siteId}&period=${period}`),
  });
  const banks = useQuery({
    queryKey: ["bank-accounts", siteId],
    queryFn: () => api<Array<{ bankName: string; iban: string }>>(`/bank-accounts?siteId=${siteId}`),
  });

  const rows = useMemo(() => statement.data?.rows ?? [], [statement.data]);
  const groups = useMemo<Record<Filter, StatementRow[]>>(
    () => ({
      all: rows,
      debt: rows.filter((r) => Number(r.principalOpen) > 0),
      paid: rows.filter((r) => r.paymentStatus === "PAID"),
      carried: rows.filter((r) => r.paymentStatus === "CARRIED"),
    }),
    [rows],
  );
  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr");
    if (!q) return groups[filter];
    return groups[filter].filter(
      (r) =>
        r.unitNo.toLocaleLowerCase("tr").startsWith(q) ||
        (r.residentName ?? "").toLocaleLowerCase("tr").includes(q),
    );
  }, [groups, filter, search]);
  const selected = rows.find((r) => r.unitId === unitId) ?? null;

  const reportInput: ReportInput | null =
    rows.length > 0 && statement.data
      ? {
          kurumName,
          period,
          periodLabel: periodLabel(period),
          lateFeeRatePercent: statement.data.lateFeeRatePercent,
          rows,
          bankAccount: banks.data?.[0] ?? null,
        }
      : null;
  const print = (layout: ReportLayout) => {
    if (!reportInput) return;
    printHtmlDocument(buildPeriodReportHtml(reportInput, layout), `${period.replace("-", "_")}_aidat_listesi`);
  };
  const openPanel = (next: Panel) => {
    if (menuRef.current) menuRef.current.open = false;
    setPanel(next);
  };

  const total = Number(summary.principalTotal) || 1;
  const share = (value: string) => `${(Number(value) / total) * 100}%`;
  const filters: Array<[Filter, string]> = [
    ["all", "Tümü"],
    ["debt", "Borcu olanlar"],
    ["paid", "Ödeyenler"],
    ...(groups.carried.length > 0 ? ([["carried", "Devredilenler"]] as Array<[Filter, string]>) : []),
  ];
  const showFee = rows.some((r) => Number(r.faiz) > 0);

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl">{periodLabel(period)}</h2>
          <p className="muted text-sm mt-1">
            Son ödeme {formatDateTr(summary.dueDate)}
            {statement.data?.lateFeeEnabled ? `, gecikme faizi %${Number(statement.data.lateFeeRatePercent)}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            disabled={!reportInput}
            onClick={() => print(loadLayout(siteId))}
          >
            <Printer size={15} aria-hidden /> Listeyi yazdır
          </button>
          <details className="menu" ref={menuRef}>
            <summary className="btn btn-ghost btn-sm">
              Dönem işlemleri <ChevronDown size={15} aria-hidden />
            </summary>
            <div className="menu-items">
              <button type="button" onClick={() => openPanel("fuel")}>
                Yakıt tutarlarını aktar
              </button>
              <button type="button" onClick={() => openPanel("add")}>
                Döneme daire ekle
              </button>
              <button type="button" disabled={!reportInput} onClick={() => openPanel("report")}>
                Yazdırma düzenini değiştir
              </button>
              <button type="button" className="is-danger" onClick={() => openPanel("cancel")}>
                Dönemi iptal et
              </button>
            </div>
          </details>
        </div>
      </div>

      <div className="collection">
        <div className="collection-figures">
          <p>
            <strong>{formatMoney(summary.paidAmount)}</strong> tahsil edildi
          </p>
          <p>
            <strong>{formatMoney(summary.principalOpen)}</strong> bekliyor
          </p>
        </div>
        <div
          className="collection-bar"
          role="img"
          aria-label={`Toplam ${formatMoney(summary.principalTotal)} tahakkukun ${formatMoney(summary.paidAmount)} kadarı tahsil edildi`}
        >
          <i className="is-paid" style={{ width: share(summary.paidAmount) }} />
          <i className="is-carried" style={{ width: share(summary.carriedAmount) }} />
        </div>
        <p className="muted text-sm">
          Toplam tahakkuk {formatMoney(summary.principalTotal)}
          {Number(summary.carriedAmount) > 0
            ? `, bunun ${formatMoney(summary.carriedAmount)} kadarı sonraki döneme devredildi`
            : ""}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tabs" role="group" aria-label="Daireleri süz">
          {filters.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <span className="count">{groups[key].length}</span>
            </button>
          ))}
        </div>
        <input
          className="input sm:max-w-60"
          type="search"
          aria-label="Daire no veya sakin adıyla ara"
          placeholder="Daire no veya sakin"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {statement.isLoading ? <LoadingRows rows={6} /> : null}
      {statement.isError ? (
        <ErrorState error={statement.error} onRetry={() => void statement.refetch()} />
      ) : null}
      {statement.data && visible.length === 0 ? (
        <EmptyState
          title={
            search.trim() ? `“${search.trim()}” ile eşleşen daire yok` : filter === "debt" ? "Borcu olan daire kalmadı" : "Bu grupta daire yok"
          }
        />
      ) : null}
      {visible.length > 0 ? (
        <div className="table-wrap">
          <table className="data plain dues">
            <thead>
              <tr>
                <th>Daire</th>
                <th>Sakin</th>
                <th>Durum</th>
                <th className="money">Borç</th>
                <th className="money">Ödenen</th>
                <th className="money">Kalan</th>
                {showFee ? <th className="money">Faiz</th> : null}
                <th>
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.unitId} className="is-clickable" onClick={() => setUnitId(row.unitId)}>
                  <td className="unit-no">{row.unitNo}</td>
                  <td className="resident">
                    {row.residentName ?? <span className="muted">Kayıtlı sakin yok</span>}
                    {row.note?.trim() ? <small className="muted block">{row.note}</small> : null}
                  </td>
                  <td className="state">
                    <span className={`badge ${STATUS_BADGES[row.paymentStatus]}`}>
                      {STATUS_LABELS[row.paymentStatus]}
                    </span>
                  </td>
                  <td className="money" data-label="Borç">
                    {formatMoney(row.principalTotal)}
                  </td>
                  <td className="money" data-label="Ödenen">
                    {formatMoney(row.paidAmount)}
                  </td>
                  <td className="money strong" data-label="Kalan">
                    {formatMoney(row.principalOpen)}
                  </td>
                  {showFee ? (
                    <td className="money" data-label="Faiz">
                      {formatMoney(row.faiz)}
                    </td>
                  ) : null}
                  <td className="action">
                    <button
                      className={`btn btn-sm ${row.canCollect ? "" : "btn-ghost"}`}
                      type="button"
                      aria-label={`Daire ${row.unitNo}: ${row.canCollect ? "tahsil et" : "ayrıntıyı aç"}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setUnitId(row.unitId);
                      }}
                    >
                      {row.canCollect ? "Tahsil et" : "Ayrıntı"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{visible.length} daire</td>
                <td className="money">{formatMoney(sum(visible, "principalTotal"))}</td>
                <td className="money">{formatMoney(sum(visible, "paidAmount"))}</td>
                <td className="money">{formatMoney(sum(visible, "principalOpen"))}</td>
                {showFee ? <td className="money">{formatMoney(sum(visible, "faiz"))}</td> : null}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}

      {selected ? (
        <UnitDrawer
          key={selected.unitId}
          siteId={siteId}
          period={period}
          row={selected}
          onClose={() => setUnitId(null)}
          onDone={(message) => {
            setUnitId(null);
            onNotice(message);
          }}
        />
      ) : null}
      {panel === "fuel" ? (
        <FuelImport
          siteId={siteId}
          period={period}
          onClose={() => setPanel(null)}
          onDone={(message) => {
            setPanel(null);
            onNotice(message);
          }}
        />
      ) : null}
      {panel === "add" ? (
        <AddUnit
          siteId={siteId}
          period={period}
          onClose={() => setPanel(null)}
          onDone={(message) => {
            setPanel(null);
            onNotice(message);
          }}
        />
      ) : null}
      {panel === "cancel" ? (
        <CancelPeriod siteId={siteId} summary={summary} onClose={() => setPanel(null)} onDone={onCancelled} />
      ) : null}
      {panel === "report" && reportInput ? (
        <ReportEditorModal
          input={reportInput}
          layout={loadLayout(siteId)}
          onClose={() => setPanel(null)}
          onSave={(layout) => {
            saveLayout(siteId, layout);
            setPanel(null);
          }}
          onPrint={(layout) => {
            saveLayout(siteId, layout);
            setPanel(null);
            print(layout);
          }}
        />
      ) : null}
    </div>
  );
}

function AddUnit({
  siteId,
  period,
  onClose,
  onDone,
}: {
  siteId: number;
  period: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [unitId, setUnitId] = useState("");
  const available = useQuery({
    queryKey: ["period-available-units", siteId, period],
    queryFn: () =>
      api<{ items: Array<{ id: number; unitNo: string; residentName: string | null }> }>(
        `/billing/periods/${period}/available-units?siteId=${siteId}`,
      ),
  });
  const items = available.data?.items ?? [];
  const unit = items.find((u) => String(u.id) === unitId);
  const add = useMutation({
    mutationFn: () =>
      api(`/billing/periods/${period}/units`, {
        method: "POST",
        body: JSON.stringify({ siteId, unitId: Number(unitId) }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      onDone(`Daire ${unit?.unitNo ?? ""} ${periodLabel(period)} dönemine eklendi.`);
    },
  });
  return (
    <Drawer title="Döneme daire ekle" subtitle={periodLabel(period)} onClose={onClose}>
      {available.isError ? <ErrorState error={available.error} onRetry={() => void available.refetch()} /> : null}
      {available.data && items.length === 0 ? (
        <EmptyState title="Bütün daireler bu dönemde" />
      ) : (
        <>
          <Field label="Daire" hint="Dönemin aidatı ve varsa dairenin kendi devreden borcu yazılır.">
            <select className="select" data-autofocus value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">Daire seçin</option>
              {items.map((u) => (
                <option key={u.id} value={u.id}>
                  Daire {u.unitNo}
                  {u.residentName ? `, ${u.residentName}` : ""}
                </option>
              ))}
            </select>
          </Field>
          <FormError error={add.error} />
          <button className="btn" type="button" disabled={!unitId || add.isPending} onClick={() => add.mutate()}>
            {unit ? `Daire ${unit.unitNo} ekle` : "Daireyi ekle"}
          </button>
        </>
      )}
    </Drawer>
  );
}

function CancelPeriod({
  siteId,
  summary,
  onClose,
  onDone,
}: {
  siteId: number;
  summary: PeriodSummary;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const label = periodLabel(summary.period);
  const cancel = useMutation({
    mutationFn: () =>
      api<{ unrestoredAmount: string }>(`/billing/periods/${summary.period}?siteId=${siteId}`, { method: "DELETE" }),
    onSuccess: async (res) => {
      onDone(
        Number(res.unrestoredAmount) > 0
          ? `${label} iptal edildi. ${formatMoney(res.unrestoredAmount)} devir borcunun kaynağı bulunamadı, eski dönemi kontrol edin.`
          : `${label} iptal edildi.`,
      );
      await qc.invalidateQueries();
    },
  });
  return (
    <Drawer title={`${label} dönemini iptal et`} onClose={onClose}>
      {summary.canDelete ? (
        <>
          <p>
            {summary.unitCount} dairenin {formatMoney(summary.principalTotal)} tutarındaki tahakkuku iptal edilir.
            Önceki dönemden devreden borçlar eski dönemine geri döner. Dönemi sonra yeniden açabilirsiniz.
          </p>
          <FormError error={cancel.error} />
          <ConfirmButton
            className="btn btn-danger"
            question={`${label} iptal edilsin mi?`}
            confirmLabel="Evet, iptal et"
            pending={cancel.isPending}
            onConfirm={() => cancel.mutate()}
          >
            {cancel.isPending ? "İptal ediliyor…" : "Dönemi iptal et"}
          </ConfirmButton>
        </>
      ) : (
        <p>
          {Number(summary.paidAmount) > 0
            ? "Bu dönemde tahsilat var. İptal etmek için önce ilgili dairelerin tahsilatlarını iptal edin."
            : "Bu dönemin borcu sonraki döneme devredilmiş. Önce sonraki dönemi iptal edin."}
        </p>
      )}
    </Drawer>
  );
}
