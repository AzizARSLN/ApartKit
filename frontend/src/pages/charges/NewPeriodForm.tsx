import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Field } from "../../components/Drawer";
import { ErrorState, FormError, formatDateTr, LoadingRows } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { nextPeriod, PERIOD_RE, periodLabel, todayLocal } from "../../lib/dates";
import { MONEY_HINT, parseMoney, toMoneyField } from "../../lib/money";
import { useUnits } from "../../lib/units";
import type { PeriodsResponse } from "./types";

type Preview = {
  unitCount: number;
  perUnitTotal: string;
  grandTotal: string;
  carryForwardUnitCount: number;
  aidatExemptNote?: string | null;
  components: Array<{ code: string; label: string; perUnit: string; total: string }>;
};

export function NewPeriodForm({
  siteId,
  periods,
  onCreated,
  onCancel,
}: {
  siteId: number;
  periods: PeriodsResponse;
  onCreated: (period: string) => void;
  onCancel?: () => void;
}) {
  const qc = useQueryClient();
  const units = useUnits(siteId);
  const [form, setForm] = useState(() => {
    const latest = periods.items[0];
    const period = latest ? nextPeriod(latest.period) : todayLocal().slice(0, 7);
    return {
      period,
      publishDate: `${period}-01`,
      dueDate: `${nextPeriod(period)}-10`,
      aidat: periods.defaults.aidatPerUnit ? toMoneyField(periods.defaults.aidatPerUnit) : "",
      diger: "",
      digerDescription: "",
      rate: toMoneyField(periods.defaults.lateFeeRatePercent ?? "2.00"),
      carry: true,
    };
  });

  const validPeriod = PERIOD_RE.test(form.period);
  const exists = periods.items.some((p) => p.period === form.period);
  // Devir, seçilen aydan önceki en son dönemden yapılır.
  const source = periods.items.find((p) => p.period < form.period) ?? null;
  const sourceOpen = Number(source?.principalOpen ?? 0);
  const unitIds = (units.data ?? []).filter((u) => u.unitNo !== "KD").map((u) => u.id);
  const aidat = parseMoney(form.aidat || "0");
  const diger = parseMoney(form.diger || "0");
  const rate = parseMoney(form.rate || "0");
  const datesOk = !!form.publishDate && !!form.dueDate && form.dueDate >= form.publishDate;
  const valid = validPeriod && !exists && aidat && diger && rate && datesOk && unitIds.length > 0;

  const body = () =>
    JSON.stringify({
      siteId,
      period: form.period,
      publishDate: form.publishDate,
      dueDate: form.dueDate,
      aidatPerUnit: aidat,
      yakitPerUnit: "0.00",
      digerPerUnit: diger,
      digerDescription: form.digerDescription.trim() || undefined,
      lateFeeRatePercent: rate,
      unitIds,
      ...(form.carry && source && sourceOpen > 0 ? { carryForwardFromPeriod: source.period } : {}),
    });

  const preview = useMutation({
    mutationFn: () => api<Preview>("/billing/monthly/preview", { method: "POST", body: body() }),
  });
  const create = useMutation({
    mutationFn: () => api("/billing/monthly", { method: "POST", body: body() }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      onCreated(form.period);
    },
  });

  /** Her değişiklik önizlemeyi düşürür: onaylanan tutar her zaman ekranda görülendir. */
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    preview.reset();
    create.reset();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) preview.mutate();
  };

  if (units.isLoading) return <LoadingRows />;
  if (units.isError) return <ErrorState error={units.error} onRetry={() => void units.refetch()} />;

  return (
    <form className="surface p-5 space-y-6" onSubmit={submit}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl">Yeni dönem aç</h2>
          <p className="muted text-sm mt-1">
            {unitIds.length > 0
              ? `${unitIds.length} daireye aynı tutar yazılır. Yakıtı, dönem açıldıktan sonra Excel’den aktarın.`
              : "Önce Daireler ekranından daire ekleyin."}
          </p>
        </div>
        {onCancel ? (
          <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>
            Vazgeç
          </button>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Dönem"
          error={exists ? `${periodLabel(form.period)} zaten açılmış.` : !validPeriod ? "Yıl ve ay seçin." : null}
        >
          <input
            className="input"
            type="month"
            value={form.period}
            onChange={(e) => {
              const period = e.target.value;
              set(
                PERIOD_RE.test(period)
                  ? { period, publishDate: `${period}-01`, dueDate: `${nextPeriod(period)}-10` }
                  : { period },
              );
            }}
          />
        </Field>
        <Field label="Yayın tarihi">
          <input
            className="input"
            type="date"
            value={form.publishDate}
            onChange={(e) => set({ publishDate: e.target.value })}
          />
        </Field>
        <Field label="Son ödeme tarihi" error={datesOk ? null : "Yayın tarihinden önce olamaz."}>
          <input
            className="input"
            type="date"
            value={form.dueDate}
            onChange={(e) => set({ dueDate: e.target.value })}
          />
        </Field>
        <Field label="Aidat, daire başı (₺)" error={aidat ? null : MONEY_HINT}>
          <input
            className="input tabular"
            inputMode="decimal"
            placeholder="2.500,00"
            value={form.aidat}
            onChange={(e) => set({ aidat: e.target.value })}
          />
        </Field>
        <Field label="Site işi / diğer, daire başı (₺)" error={diger ? null : MONEY_HINT}>
          <input
            className="input tabular"
            inputMode="decimal"
            placeholder="0,00"
            value={form.diger}
            onChange={(e) => set({ diger: e.target.value })}
          />
        </Field>
        <Field label="Gecikme faizi (%)" error={rate ? null : "Oranı 2,50 biçiminde yazın."}>
          <input
            className="input tabular"
            inputMode="decimal"
            value={form.rate}
            onChange={(e) => set({ rate: e.target.value })}
          />
        </Field>
        {diger && Number(diger) > 0 ? (
          <Field label="Site işi açıklaması" className="sm:col-span-3">
            <input
              className="input"
              value={form.digerDescription}
              onChange={(e) => set({ digerDescription: e.target.value })}
              placeholder="Asansör bakımı"
            />
          </Field>
        ) : null}
      </div>

      {source && sourceOpen > 0 ? (
        <label className="check">
          <input type="checkbox" checked={form.carry} onChange={(e) => set({ carry: e.target.checked })} />
          <span>
            {periodLabel(source.period)} döneminden kalan <strong>{formatMoney(source.principalOpen)}</strong> bu
            döneme devredilsin
            <small className="muted block">
              Her dairenin borcu kendi satırına yazılır, {periodLabel(source.period)} dönemi kapanır.
            </small>
          </span>
        </label>
      ) : null}

      <FormError error={preview.error ?? create.error} />

      {preview.data ? (
        <div className="space-y-4">
          <div className="table-wrap">
            <table className="data plain">
              <thead>
                <tr>
                  <th>Kalem</th>
                  <th className="money">Daire başı</th>
                  <th className="money">Toplam</th>
                </tr>
              </thead>
              <tbody>
                {preview.data.components.map((c) => (
                  <tr key={c.code}>
                    <td>{c.label}</td>
                    <td className="money">
                      {c.code === "DEVIR"
                        ? `${preview.data.carryForwardUnitCount} dairenin borcu`
                        : formatMoney(c.perUnit)}
                    </td>
                    <td className="money">{formatMoney(c.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Toplam tahakkuk</td>
                  <td />
                  <td className="money">{formatMoney(preview.data.grandTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-sm">
            {preview.data.aidatExemptNote ? `${preview.data.aidatExemptNote} ` : ""}
            {formatDateTr(form.dueDate)} tarihinden sonra ödenmeyen anaparaya %{form.rate} faiz gösterilir.
          </p>
          <button className="btn" type="button" disabled={create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Dönem açılıyor…" : `${periodLabel(form.period)} dönemini aç`}
          </button>
        </div>
      ) : (
        <button className="btn" type="submit" disabled={!valid || preview.isPending}>
          {preview.isPending ? "Hesaplanıyor…" : "Tutarları kontrol et"}
        </button>
      )}
    </form>
  );
}
