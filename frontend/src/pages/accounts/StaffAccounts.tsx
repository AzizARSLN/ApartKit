import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { ConfirmButton, Field } from "../../components/Drawer";
import { ErrorState, FormError, LoadingRows } from "../../components/ui";
import { api } from "../../lib/api";
import { type Invite, staffInviteMessage } from "../../lib/invite";
import { roleLabels, STAFF_ROLES } from "../../lib/roles";
import { InviteResult } from "./InviteResult";

type Staff = { id: number; fullName: string; email: string | null; status: string; roles: string[] };

export function StaffAccounts({ siteName }: { siteName: string }) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const isAdmin = !!session?.user.roles.some((r) => r === "TENANT_ADMIN" || r === "SUPER_ADMIN");
  const roles = STAFF_ROLES.filter((r) => isAdmin || r.value !== "TENANT_ADMIN");
  const [form, setForm] = useState({ fullName: "", email: "", role: "ACCOUNTANT" });
  const [issued, setIssued] = useState<(Invite & { fullName: string }) | null>(null);
  const list = useQuery({ queryKey: ["staff-accounts"], queryFn: () => api<Staff[]>("/staff-accounts") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["staff-accounts"] });

  const create = useMutation({
    mutationFn: () => api<Invite>("/staff-accounts", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: (invite) => {
      setIssued({ ...invite, fullName: form.fullName });
      setForm({ fullName: "", email: "", role: form.role });
      return refresh();
    },
  });
  const reissue = useMutation({
    mutationFn: (s: Staff) => api<Invite>(`/staff-accounts/${s.id}/invite`, { method: "POST" }),
    onSuccess: (invite, s) => setIssued({ ...invite, fullName: s.fullName }),
  });
  const setRole = useMutation({
    mutationFn: (v: { id: number; role: string }) =>
      api(`/staff-accounts/${v.id}`, { method: "PATCH", body: JSON.stringify({ role: v.role }) }),
    onSuccess: refresh,
  });
  const close = useMutation({
    mutationFn: (id: number) => api(`/staff-accounts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setIssued(null);
      return refresh();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <div className="space-y-5">
      <form className="surface p-5 staff-form" onSubmit={onSubmit}>
        <Field label="Ad soyad">
          <input
            className="input"
            required
            minLength={2}
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
        </Field>
        <Field label="E-posta">
          <input
            className="input"
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
        <Field label="Yetki" hint={STAFF_ROLES.find((r) => r.value === form.role)?.hint}>
          <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <button className="btn" disabled={create.isPending}>
          Hesap aç
        </button>
      </form>
      <FormError error={create.error ?? reissue.error ?? setRole.error ?? close.error} />
      {issued ? (
        <InviteResult
          key={issued.code}
          title={`${issued.fullName} için giriş kodu`}
          code={issued.code}
          message={staffInviteMessage(siteName, issued.fullName, issued)}
        />
      ) : null}

      {list.isLoading ? <LoadingRows /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      <ul className="bare-list surface staff-list" hidden={!list.data?.length}>
        {list.data?.map((s) => {
          const self = s.id === session?.user.id;
          const locked = self || s.roles.includes("SUPER_ADMIN") || (!isAdmin && s.roles.includes("TENANT_ADMIN"));
          return (
            <li key={s.id}>
              <div className="min-w-0">
                <p className="font-semibold">
                  {s.fullName}
                  {self ? " (siz)" : ""}
                </p>
                <p className="muted text-sm break-words">
                  {s.email}
                  {s.status === "INVITED" ? ", kodunu henüz kullanmadı" : ""}
                </p>
              </div>
              {locked ? (
                <span>{roleLabels(s.roles)}</span>
              ) : (
                <div className="staff-actions">
                  <select
                    className="select"
                    aria-label={`${s.fullName} yetkisi`}
                    value={s.roles[0]}
                    disabled={setRole.isPending}
                    onChange={(e) => setRole.mutate({ id: s.id, role: e.target.value })}
                  >
                    {roles.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    disabled={reissue.isPending}
                    onClick={() => reissue.mutate(s)}
                  >
                    {s.status === "INVITED" ? "Yeni kod ver" : "Şifre yenileme kodu"}
                  </button>
                  <ConfirmButton
                    question="Bu kişi panele giremeyecek."
                    confirmLabel="Hesabı kapat"
                    pending={close.isPending}
                    onConfirm={() => close.mutate(s.id)}
                  >
                    Kapat
                  </ConfirmButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
