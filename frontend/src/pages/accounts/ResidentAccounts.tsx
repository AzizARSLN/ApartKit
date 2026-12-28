import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, FormError, formatDateTr, LoadingRows } from "../../components/ui";
import { api } from "../../lib/api";
import { copyText, residentInviteMessage } from "../../lib/invite";
import { printHtmlDocument } from "../../lib/printHtml";
import { roleLabels } from "../../lib/roles";
import { buildSlipsHtml, type IssuedInvite } from "./slips";

type Account = {
  personId: number;
  fullName: string;
  unitNo: string;
  roles: string[];
  status: "ACTIVE" | "INVITED" | "NONE";
  login: string | null;
  inviteExpiresAt: string | null;
};

const FILTERS = [
  { value: "", label: "Hepsi" },
  { value: "NONE", label: "Kod verilmedi" },
  { value: "INVITED", label: "Kod bekliyor" },
  { value: "ACTIVE", label: "Kullanıyor" },
];

function statusText(a: Account): string {
  if (a.status === "ACTIVE") return `Kullanıyor (${a.login ?? ""})`;
  if (a.status === "INVITED") return `Kod verildi, son gün ${formatDateTr(a.inviteExpiresAt)}`;
  return "Kod verilmedi";
}

export function ResidentAccounts({ siteName }: { siteName: string }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("");
  /** null: kullanıcı seçime dokunmadı, kodu olmayan herkes seçili sayılır */
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const accounts = useQuery({ queryKey: ["app-accounts"], queryFn: () => api<Account[]>("/app-accounts") });
  const all = useMemo(() => accounts.data ?? [], [accounts.data]);
  const selected = useMemo(
    () => new Set(all.filter((a) => (picked ? picked.has(a.personId) && a.status !== "ACTIVE" : a.status === "NONE")).map((a) => a.personId)),
    [all, picked],
  );
  const visible = all.filter((a) => !filter || a.status === filter);
  const selectable = visible.filter((a) => a.status !== "ACTIVE");
  const replacing = all.filter((a) => selected.has(a.personId) && a.status === "INVITED").length;

  const issue = useMutation({
    mutationFn: () =>
      api<IssuedInvite[]>("/app-accounts/invites", {
        method: "POST",
        body: JSON.stringify({ personIds: [...selected] }),
      }),
    onSuccess: () => {
      setPicked(new Set());
      setCopiedId(null);
      return qc.invalidateQueries({ queryKey: ["app-accounts"] });
    },
  });

  function toggle(ids: number[], on: boolean) {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setPicked(next);
  }

  if (accounts.isLoading) return <LoadingRows />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />;
  if (all.length === 0) {
    return <EmptyState title="Dairesi olan sakin yok" hint="Önce Sakinler sayfasından daireleri ve sakinleri ekleyin." />;
  }

  return (
    <div className="space-y-5">
      <p className="muted max-w-2xl">
        Her sakine tek kullanımlık bir kod verin. Sakin kodu uygulamaya yazar, telefonunu ve şifresini kendi belirler.
        Yetkisi dairesinden gelir: malik ya da kiracı olarak yalnızca kendi dairesini görür.
      </p>

      {issue.data ? (
        <section className="surface issued" aria-live="polite">
          <div className="issued-head">
            <div>
              <h2>{issue.data.length} giriş kodu hazır</h2>
              <p className="muted">Kodlar yalnızca şimdi görünür. Sayfadan çıkmadan yazdırın ya da kopyalayın.</p>
            </div>
            <button
              className="btn"
              type="button"
              onClick={() => printHtmlDocument(buildSlipsHtml(siteName, issue.data), "giris-kodlari")}
            >
              <Printer size={18} aria-hidden /> Kâğıtları yazdır
            </button>
          </div>
          <ul className="bare-list issued-list">
            {issue.data.map((i) => (
              <li key={i.personId}>
                <span className="door-plate">{i.unitNo}</span>
                <span className="min-w-0 truncate">{i.fullName}</span>
                <code>{i.code}</code>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  aria-label={`${i.fullName} için mesajı kopyala`}
                  onClick={() =>
                    void copyText(residentInviteMessage(siteName, i.fullName, i)).then((ok) => ok && setCopiedId(i.personId))
                  }
                >
                  {copiedId === i.personId ? "Kopyalandı" : "Mesajı kopyala"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tabs" role="group" aria-label="Duruma göre">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
              {f.label} <span className="count">{all.filter((a) => !f.value || a.status === f.value).length}</span>
            </button>
          ))}
        </div>
        <button className="btn" type="button" disabled={selected.size === 0 || issue.isPending} onClick={() => issue.mutate()}>
          {issue.isPending ? "Hazırlanıyor…" : `Seçili ${selected.size} kişiye kod ver`}
        </button>
      </div>
      {replacing > 0 ? (
        <p className="text-sm text-[var(--warm-ink)]">Seçili {replacing} kişinin önceki kodu geçersiz olacak.</p>
      ) : null}
      <FormError error={issue.error} />

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Listedekilerin hepsini seç"
                  disabled={selectable.length === 0}
                  checked={selectable.length > 0 && selectable.every((a) => selected.has(a.personId))}
                  onChange={(e) => toggle(selectable.map((a) => a.personId), e.target.checked)}
                />
              </th>
              <th>Daire</th>
              <th>Ad soyad</th>
              <th>Yetki</th>
              <th>Durum</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr key={a.personId}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${a.fullName} seç`}
                    disabled={a.status === "ACTIVE"}
                    checked={selected.has(a.personId)}
                    onChange={(e) => toggle([a.personId], e.target.checked)}
                  />
                </td>
                <td className="tabular font-medium">{a.unitNo}</td>
                <td>{a.fullName}</td>
                <td>{roleLabels(a.roles)}</td>
                <td>{statusText(a)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
