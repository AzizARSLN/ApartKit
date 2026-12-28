import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { ConfirmButton, Drawer, Field } from "../components/Drawer";
import { ErrorState, FormError, formatDateTr, LoadingRows, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { type Invite, staffInviteMessage } from "../lib/invite";
import { siteTitle } from "../lib/siteTitle";
import { InviteResult } from "./accounts/InviteResult";

type Site = {
  id: number;
  name: string;
  code: string;
  status: string;
  createdAt: string;
  unitCount: number;
  appUserCount: number;
};
type Created = Invite & { name: string; adminName: string };

function NewSite({ onClose, onCreated }: { onClose: () => void; onCreated: (site: Created) => void }) {
  const [form, setForm] = useState({ name: "", code: "", address: "", adminName: "", adminEmail: "" });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
  const create = useMutation({
    mutationFn: () => api<Invite & { name: string }>("/platform/sites", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: (site) => onCreated({ ...site, adminName: form.adminName }),
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }
  return (
    <Drawer title="Yeni site" subtitle="Site boş açılır; daireleri ve sakinleri kendi yöneticisi ekler." onClose={onClose}>
      <form className="drawer-section space-y-4" onSubmit={onSubmit}>
        <Field label="Site adı">
          <input className="input" data-autofocus required minLength={2} value={form.name} onChange={set("name")} />
        </Field>
        <Field label="Site kodu" hint="Kısa ve benzersiz, örn. YILDIZ. Harf, rakam ve tire.">
          <input
            className="input"
            required
            pattern="[A-Za-z0-9\-]{3,32}"
            title="3-32 karakter; Türkçe harf kullanmayın"
            value={form.code}
            onChange={set("code")}
          />
        </Field>
        <Field label="Adres">
          <input className="input" value={form.address} onChange={set("address")} />
        </Field>
        <Field label="Yöneticinin adı soyadı">
          <input className="input" required minLength={2} value={form.adminName} onChange={set("adminName")} />
        </Field>
        <Field label="Yöneticinin e-postası">
          <input className="input" type="email" required value={form.adminEmail} onChange={set("adminEmail")} />
        </Field>
        <FormError error={create.error} />
        <button className="btn" disabled={create.isPending}>
          Siteyi aç
        </button>
      </form>
    </Drawer>
  );
}

/** Yalnızca sistem sahibi görür. */
export function SitesPage() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const sites = useQuery({ queryKey: ["platform-sites"], queryFn: () => api<Site[]>("/platform/sites") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["platform-sites"] });
  const setStatus = useMutation({
    mutationFn: (v: { id: number; status: string }) =>
      api(`/platform/sites/${v.id}`, { method: "PATCH", body: JSON.stringify({ status: v.status }) }),
    onSuccess: refresh,
  });

  return (
    <div className="page">
      <PageHeader
        title="Siteler"
        description="Her sitenin daireleri, borçları ve hesapları ayrıdır; siteler birbirini görmez."
        actions={
          <button className="btn" type="button" onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden /> Yeni site
          </button>
        }
      />
      {created ? (
        <InviteResult
          key={created.code}
          title={`${created.name} açıldı. ${created.adminName} için giriş kodu`}
          code={created.code}
          message={staffInviteMessage(created.name, created.adminName, created)}
        />
      ) : null}
      <FormError error={setStatus.error} />
      {sites.isLoading ? <LoadingRows /> : null}
      {sites.isError ? <ErrorState error={sites.error} onRetry={() => void sites.refetch()} /> : null}
      <ul className="bare-list surface staff-list" hidden={!sites.data?.length}>
        {sites.data?.map((s) => (
          <li key={s.id}>
            <div className="min-w-0">
              <p className="font-semibold">
                {siteTitle(s.name)}
                {s.status === "ACTIVE" ? "" : " (durduruldu)"}
              </p>
              <p className="muted text-sm">
                Kod {s.code}, {s.unitCount} daire, {s.appUserCount} sakin uygulamada, {formatDateTr(s.createdAt)}
              </p>
            </div>
            {s.id === session?.user.tenantId ? null : s.status === "ACTIVE" ? (
              <ConfirmButton
                question="Bu siteden kimse giriş yapamayacak. Kayıtlar silinmez."
                confirmLabel="Siteyi durdur"
                pending={setStatus.isPending}
                onConfirm={() => setStatus.mutate({ id: s.id, status: "SUSPENDED" })}
              >
                Durdur
              </ConfirmButton>
            ) : (
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate({ id: s.id, status: "ACTIVE" })}
              >
                Yeniden aç
              </button>
            )}
          </li>
        ))}
      </ul>
      {creating ? (
        <NewSite
          onClose={() => setCreating(false)}
          onCreated={(site) => {
            setCreating(false);
            setCreated(site);
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}
