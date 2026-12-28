import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ConfirmButton } from "../../components/Drawer";
import { EmptyState, FormError, formatDateTr } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { periodLabel } from "../../lib/dates";
import { unitLabel, type UnitOption } from "../../lib/units";

export type IncomeTx = {
  id: number;
  transactionDate: string;
  senderName: string | null;
  description: string | null;
  amount: string;
  matchStatus: string;
  matchClassification: string | null;
  matchedUnitId: number | null;
  openDebt: string | null;
  openDebtPeriod: string | null;
  approvalProblem: "NO_OPEN_CHARGES" | "OVERPAYMENT_NOT_ALLOWED" | "OLDER_THAN_DEBT" | null;
};

type Group = "ready" | "check" | "done" | "ignored";

const GROUPS: Array<[Group | "all", string]> = [
  ["all", "Tümü"],
  ["ready", "Onaya hazır"],
  ["check", "Kontrol edilecek"],
  ["done", "Onaylanan"],
  ["ignored", "Aidat değil"],
];

const FAILURES: Record<string, string> = {
  NO_OPEN_CHARGES: "dairenin açık borcu yok",
  OVERPAYMENT_NOT_ALLOWED: "ödeme dairenin açık borcundan fazla",
  UNIT_REQUIRED: "daire seçilmemiş",
  ALREADY_MATCHED: "daha önce onaylanmış",
  TX_IGNORED: "aidat değil olarak işaretli",
};

function groupOf(tx: IncomeTx): Group {
  if (tx.matchStatus === "MATCHED") return "done";
  if (tx.matchStatus === "IGNORED") return "ignored";
  return tx.matchStatus === "SUGGESTED" && !tx.approvalProblem ? "ready" : "check";
}

/** Satırın neden beklediğini, yöneticinin ne yapacağını da belirterek söyler. */
function reasonOf(tx: IncomeTx): string {
  if (tx.matchStatus === "MATCHED") return "Borçtan düşüldü";
  if (tx.matchStatus === "IGNORED") return "Tahsilata girmez";
  if (!tx.matchedUnitId) return "Daire bulunamadı, listeden seçin";
  if (tx.approvalProblem === "NO_OPEN_CHARGES") return "Dairenin açık borcu yok";
  if (tx.approvalProblem === "OVERPAYMENT_NOT_ALLOWED") {
    return `Ödeme, açık borçtan (${formatMoney(tx.openDebt ?? "0")}) fazla`;
  }
  if (tx.approvalProblem === "OLDER_THAN_DEBT") {
    return `Ödeme eski tarihli, onaylarsanız ${periodLabel(tx.openDebtPeriod ?? "")} borcundan düşer`;
  }
  if (tx.matchStatus === "REVIEW_REQUIRED") return "Yazan daire ile gönderenin adı farklı, daireyi doğrulayın";
  return tx.matchClassification === "MANUAL" ? "Daireyi siz seçtiniz" : "Otomatik eşleşti";
}

export function IncomeReview({
  items,
  units,
  search,
  onNotice,
}: {
  items: IncomeTx[];
  units: UnitOption[];
  search: string;
  onNotice: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Group | "all">("all");
  const [picked, setPicked] = useState<number[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const nameOf = (tx: IncomeTx) => tx.senderName ?? "Gönderen belli değil";

  const refresh = async () => {
    await Promise.all(
      ["bank-tx", "bank-periods", "billing-periods", "period-statement"].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
  };

  const assign = useMutation({
    mutationFn: ({ id, unitId }: { id: number; unitId: number | null }) =>
      api(`/banking/transactions/${id}/assign`, { method: "POST", body: JSON.stringify({ unitId }) }),
    onSuccess: refresh,
  });
  const ignore = useMutation({
    mutationFn: (id: number) => api(`/banking/transactions/${id}/ignore`, { method: "POST", body: "{}" }),
    onSuccess: async (_res, id) => {
      setPicked((prev) => prev.filter((x) => x !== id));
      await refresh();
    },
  });

  const canPick = (tx: IncomeTx) =>
    !!tx.matchedUnitId &&
    !["MATCHED", "IGNORED"].includes(tx.matchStatus) &&
    (!tx.approvalProblem || tx.approvalProblem === "OLDER_THAN_DEBT");
  const chosen = items.filter((t) => picked.includes(t.id) && canPick(t));
  const older = chosen.filter((t) => t.approvalProblem === "OLDER_THAN_DEBT").length;
  const total = chosen.reduce((sum, t) => sum + Math.round(Number(t.amount) * 100), 0) / 100;

  const approve = useMutation({
    mutationFn: () =>
      api<{ results: Array<{ transactionId: number; status: string; reason?: string }> }>("/banking/bulk-collect", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ transactionIds: chosen.map((t) => t.id), strategy: "OLDEST_FIRST" }),
      }),
    onSuccess: async (res) => {
      const failed = res.results.filter((r) => r.status !== "SUCCESS");
      setFailures(
        failed.map((r) => {
          const tx = items.find((t) => t.id === r.transactionId);
          return `${tx ? nameOf(tx) : r.transactionId}: ${FAILURES[r.reason ?? ""] ?? "işlenemedi"}`;
        }),
      );
      setPicked([]);
      onNotice(`${res.results.length - failed.length} ödeme onaylandı ve dairelerin borcundan düşüldü.`);
      await refresh();
    },
  });

  const counts = items.reduce<Record<string, number>>(
    (acc, t) => ({ ...acc, [groupOf(t)]: (acc[groupOf(t)] ?? 0) + 1 }),
    { all: items.length },
  );
  const q = search.trim().toLocaleLowerCase("tr");
  const visible = items.filter((t) => {
    if (filter !== "all" && groupOf(t) !== filter) return false;
    if (!q) return true;
    const unit = t.matchedUnitId ? unitById.get(t.matchedUnitId) : undefined;
    return [t.senderName, t.description, t.amount, unit ? unitLabel(unit) : ""]
      .join(" ")
      .toLocaleLowerCase("tr")
      .includes(q);
  });
  const readyIds = items.filter((t) => groupOf(t) === "ready").map((t) => t.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tabs" role="group" aria-label="Ödemeleri süz">
          {GROUPS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <span className="count">{counts[key] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            disabled={readyIds.length === 0}
            onClick={() => setPicked(readyIds)}
          >
            Hazır olanları seç
          </button>
          <ConfirmButton
            className="btn btn-sm"
            disabled={chosen.length === 0}
            pending={approve.isPending}
            question={`${chosen.length} ödeme, toplam ${formatMoney(String(total))} dairelerin borcundan düşülecek.${
              older ? ` ${older} tanesi eski tarihli.` : ""
            }`}
            confirmLabel="Onayla"
            onConfirm={() => approve.mutate()}
          >
            {approve.isPending ? "Onaylanıyor…" : `Seçilen ${chosen.length} ödemeyi onayla`}
          </ConfirmButton>
        </div>
      </div>
      <FormError error={approve.error ?? assign.error ?? ignore.error} />
      {failures.length > 0 ? (
        <div className="waitlist" role="alert">
          <h3>Onaylanamayan {failures.length} ödeme</h3>
          <ul className="plain-list">
            {failures.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {visible.length === 0 ? (
        <EmptyState
          title={items.length === 0 ? "Bu dönemde gelen ödeme yok" : "Bu süzgeçte ödeme yok"}
          hint={items.length === 0 ? "Bankadan indirdiğiniz Excel dosyasını yukarıdan yükleyin." : undefined}
        />
      ) : (
        <div className="table-wrap">
          <table className="data plain bank-review">
            <thead>
              <tr>
                <th>
                  <span className="sr-only">Seç</span>
                </th>
                <th>Gönderen ve açıklama</th>
                <th className="money">Tutar</th>
                <th>Daire</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((tx) => {
                const group = groupOf(tx);
                const closed = group === "done" || group === "ignored";
                const busy = assign.isPending && assign.variables?.id === tx.id;
                return (
                  <tr key={tx.id}>
                    <td className="pick">
                      {closed ? null : (
                        <input
                          type="checkbox"
                          aria-label={`${nameOf(tx)} ödemesini seç`}
                          disabled={!canPick(tx)}
                          checked={picked.includes(tx.id) && canPick(tx)}
                          onChange={(e) =>
                            setPicked((prev) => (e.target.checked ? [...prev, tx.id] : prev.filter((x) => x !== tx.id)))
                          }
                        />
                      )}
                    </td>
                    <td className="payer">
                      <strong>{nameOf(tx)}</strong>
                      <small className="muted block">{tx.description}</small>
                    </td>
                    <td className="money">
                      {formatMoney(tx.amount)}
                      <small className="muted block">{formatDateTr(tx.transactionDate)}</small>
                    </td>
                    <td className="flat">
                      {closed ? (
                        tx.matchedUnitId ? unitLabel(unitById.get(tx.matchedUnitId) ?? { unitNo: "?" }) : "Yok"
                      ) : (
                        <select
                          className="select"
                          aria-label={`${nameOf(tx)} ödemesinin dairesi`}
                          value={tx.matchedUnitId ?? ""}
                          disabled={busy}
                          onChange={(e) =>
                            assign.mutate({ id: tx.id, unitId: e.target.value ? Number(e.target.value) : null })
                          }
                        >
                          <option value="">Daire seçin</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {unitLabel(u)}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="state">
                      <span
                        className={`badge ${
                          { ready: "badge-ok", check: "badge-warn", done: "badge-ok", ignored: "badge-quiet" }[group]
                        }`}
                      >
                        {{ ready: "Hazır", check: "Kontrol", done: "Onaylandı", ignored: "Aidat değil" }[group]}
                      </span>
                      <small className="muted block">{reasonOf(tx)}</small>
                      {group === "ignored" ? (
                        <button className="link text-sm" type="button" onClick={() => assign.mutate({ id: tx.id, unitId: null })}>
                          Geri al
                        </button>
                      ) : group !== "done" ? (
                        <button className="link text-sm" type="button" onClick={() => ignore.mutate(tx.id)}>
                          Aidat değil
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
