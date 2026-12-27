import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ConfirmButton, Drawer, Field } from "../../components/Drawer";
import { ErrorState, FormError, formatDateTr } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { periodLabel, todayLocal } from "../../lib/dates";
import { MONEY_HINT, parseMoney, toMoneyField } from "../../lib/money";
import { PAY_METHODS, type PayMethod, type StatementRow } from "./types";

type UnitPayment = {
  id: number;
  paymentDate: string;
  amount: string;
  paymentMethod: PayMethod;
  description: string | null;
  receiptNo: string | null;
};

type Person = { id: number; firstName: string; lastName: string; phone: string | null; email: string | null };

export function UnitDrawer({
  siteId,
  period,
  row,
  onClose,
  onDone,
}: {
  siteId: number;
  period: string;
  row: StatementRow;
  onClose: () => void;
  /** Paneli kapatır ve sonucu listede duyurur. */
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const base = `/billing/periods/${period}/units/${row.unitId}`;
  const [amount, setAmount] = useState(() => toMoneyField(row.principalOpen));
  const [method, setMethod] = useState<PayMethod>("BANK_TRANSFER");
  const [date, setDate] = useState(() => todayLocal());
  const [description, setDescription] = useState("");
  const [note, setNote] = useState(row.note ?? "");

  const parsed = parseMoney(amount);
  const amountError = !parsed
    ? MONEY_HINT
    : Number(parsed) <= 0
      ? "Sıfırdan büyük bir tutar yazın."
      : Number(parsed) > Number(row.principalOpen)
        ? `En fazla ${formatMoney(row.principalOpen)} tahsil edilebilir.`
        : null;

  const payments = useQuery({
    queryKey: ["unit-period-payments", siteId, period, row.unitId],
    queryFn: () => api<{ items: UnitPayment[] }>(`${base}/payments?siteId=${siteId}`),
  });

  const collect = useMutation({
    mutationFn: () =>
      api<{ receipt: { receiptNo: string } }>(`${base}/collect`, {
        method: "POST",
        body: JSON.stringify({
          siteId,
          amount: parsed,
          paymentMethod: method,
          paymentDate: date,
          description: description.trim() || undefined,
        }),
      }),
    onSuccess: async (res) => {
      await qc.invalidateQueries();
      onDone(`Daire ${row.unitNo} için ${formatMoney(parsed)} tahsil edildi. Makbuz ${res.receipt.receiptNo}.`);
    },
  });
  const reverse = useMutation({
    mutationFn: (p: UnitPayment) => api(`/payments/${p.id}/reverse`, { method: "POST", body: "{}" }),
    onSuccess: async (_res, p) => {
      await qc.invalidateQueries();
      onDone(`Daire ${row.unitNo} için ${formatMoney(p.amount)} tahsilat iptal edildi, borç yeniden açıldı.`);
    },
  });
  const saveNote = useMutation({
    mutationFn: () =>
      api(`${base}/note`, { method: "PATCH", body: JSON.stringify({ siteId, note: note.trim() }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["period-statement"] }),
  });
  const remove = useMutation({
    mutationFn: () => api(`${base}?siteId=${siteId}`, { method: "DELETE" }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      onDone(`Daire ${row.unitNo} ${periodLabel(period)} döneminden çıkarıldı.`);
    },
  });

  const lines: Array<[string, string]> = [
    ["Aidat", row.aidatAmount],
    ["Yakıt", row.yakitAmount],
    ["Site işi / diğer", row.digerAmount],
    ["Önceki dönemden devir", row.devirAmount],
  ];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!amountError && date) collect.mutate();
  };

  return (
    <Drawer
      title={`Daire ${row.unitNo}`}
      subtitle={`${row.residentName ?? "Kayıtlı sakin yok"}, ${periodLabel(period)}`}
      onClose={onClose}
    >
      <dl className="ledger">
        {lines
          .filter(([, value]) => Number(value) > 0)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{formatMoney(value)}</dd>
            </div>
          ))}
        {Number(row.paidAmount) > 0 ? (
          <div className="is-ok">
            <dt>Ödenen</dt>
            <dd>−{formatMoney(row.paidAmount)}</dd>
          </div>
        ) : null}
        {Number(row.carriedAmount) > 0 ? (
          <div>
            <dt>Sonraki döneme devredilen</dt>
            <dd>−{formatMoney(row.carriedAmount)}</dd>
          </div>
        ) : null}
        <div className="is-total">
          <dt>Kalan borç</dt>
          <dd>{formatMoney(row.principalOpen)}</dd>
        </div>
      </dl>

      {row.canCollect ? (
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tahsil edilecek tutar (₺)" error={amountError}>
              <input
                className="input tabular"
                inputMode="decimal"
                data-autofocus
                value={amount}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field label="Ödeme tarihi">
              <input
                className="input"
                type="date"
                required
                max={todayLocal()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
          </div>
          <fieldset className="seg">
            <legend>Ödeme yöntemi</legend>
            {(Object.keys(PAY_METHODS) as PayMethod[]).map((key) => (
              <label key={key}>
                <input type="radio" name="method" checked={method === key} onChange={() => setMethod(key)} />
                <span>{PAY_METHODS[key]}</span>
              </label>
            ))}
          </fieldset>
          <Field label="Açıklama (isteğe bağlı)">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          {Number(row.faiz) > 0 ? (
            <p className="text-sm muted">
              Son ödeme tarihi {formatDateTr(row.dueDate)} geçti. Hesaplanan {formatMoney(row.faiz)} faiz bilgi
              amaçlıdır, bu tahsilata eklenmez.
            </p>
          ) : null}
          <FormError error={collect.error} />
          <button className="btn w-full" type="submit" disabled={!!amountError || !date || collect.isPending}>
            {collect.isPending
              ? "Kaydediliyor…"
              : amountError
                ? "Tahsil et"
                : `${formatMoney(parsed)} tahsil et`}
          </button>
        </form>
      ) : null}

      <section className="drawer-section">
        <h3>Bu dönemin tahsilatları</h3>
        <FormError error={reverse.error} />
        {payments.isError ? <ErrorState error={payments.error} onRetry={() => void payments.refetch()} /> : null}
        {payments.data?.items.length === 0 ? <p className="muted text-sm">Henüz tahsilat yok.</p> : null}
        <ul className="plain-list">
          {payments.data?.items.map((p) => (
            <li key={p.id}>
              <div>
                <strong className="tabular">{formatMoney(p.amount)}</strong>
                <small className="muted block">
                  {formatDateTr(p.paymentDate)}, {PAY_METHODS[p.paymentMethod] ?? p.paymentMethod}
                  {p.receiptNo ? `, makbuz ${p.receiptNo}` : ""}
                </small>
              </div>
              <ConfirmButton
                question="Tahsilat iptal edilsin mi?"
                confirmLabel="Tahsilatı iptal et"
                pending={reverse.isPending}
                onConfirm={() => reverse.mutate(p)}
              >
                İptal et
              </ConfirmButton>
            </li>
          ))}
        </ul>
      </section>

      <section className="drawer-section">
        <Field label="Daire notu" hint="Yalnızca bu dönemin listesinde ve çıktısında görünür.">
          <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <FormError error={saveNote.error} />
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          disabled={saveNote.isPending || note.trim() === (row.note ?? "")}
          onClick={() => saveNote.mutate()}
        >
          {saveNote.isSuccess && note.trim() === (row.note ?? "") ? "Not kaydedildi" : "Notu kaydet"}
        </button>
      </section>

      {row.personId ? <ResidentCard personId={row.personId} /> : null}

      <section className="drawer-section">
        <FormError error={remove.error} />
        {row.canRemove ? (
          <ConfirmButton
            className="btn btn-danger btn-sm"
            question="Dairenin bu dönemdeki borcu silinir, devreden borcu eski dönemine döner."
            confirmLabel="Dönemden çıkar"
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
          >
            Daireyi dönemden çıkar
          </ConfirmButton>
        ) : (
          <p className="muted text-sm">
            {Number(row.paidAmount) > 0
              ? "Tahsilatı olan daire dönemden çıkarılamaz."
              : "Borcu sonraki döneme devredilen daire bu dönemden çıkarılamaz."}
          </p>
        )}
      </section>
    </Drawer>
  );
}

function ResidentCard({ personId }: { personId: number }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Person>>({});
  const profile = useQuery({
    queryKey: ["resident-profile", personId],
    enabled: open,
    queryFn: () => api<{ person: Person }>(`/residents/${personId}/profile`),
  });
  const person = profile.data ? { ...profile.data.person, ...draft } : null;
  const save = useMutation({
    mutationFn: () =>
      api(`/residents/${personId}`, {
        method: "PATCH",
        body: JSON.stringify({
          firstName: person?.firstName.trim(),
          lastName: person?.lastName.trim(),
          phone: person?.phone?.trim() || null,
          email: person?.email?.trim() || null,
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      setDraft({});
    },
  });
  const field = (key: "firstName" | "lastName" | "phone" | "email", label: string, type = "text") => (
    <Field label={label}>
      <input
        className="input"
        type={type}
        value={person?.[key] ?? ""}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </Field>
  );

  return (
    <details className="drawer-section" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Sakin bilgileri</summary>
      {profile.isError ? <ErrorState error={profile.error} onRetry={() => void profile.refetch()} /> : null}
      {person ? (
        <div className="grid gap-3 sm:grid-cols-2 mt-3">
          {field("firstName", "Ad")}
          {field("lastName", "Soyad")}
          {field("phone", "Telefon", "tel")}
          {field("email", "E-posta", "email")}
          <div className="sm:col-span-2 space-y-2">
            <FormError error={save.error} />
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              disabled={Object.keys(draft).length === 0 || save.isPending}
              onClick={() => save.mutate()}
            >
              Sakin bilgilerini kaydet
            </button>
          </div>
        </div>
      ) : null}
    </details>
  );
}
