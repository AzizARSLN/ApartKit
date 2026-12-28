import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmButton } from "../../components/Drawer";
import { FormError, formatDateTr } from "../../components/ui";
import { api } from "../../lib/api";
import { useKurum } from "../../lib/useSite";
import { siteTitle } from "../../lib/siteTitle";

type Access = { active: boolean; login: string | null; inviteExpiresAt: string | null };

/** Sakinin mobil uygulama hesabı: kod üretme ve erişimi kapatma. */
export function AppAccess({ personId, name }: { personId: number; name: string }) {
  const qc = useQueryClient();
  const siteName = siteTitle(useKurum().data?.name ?? "");
  const [copied, setCopied] = useState(false);
  const key = ["resident-app-access", personId];
  const access = useQuery({ queryKey: key, queryFn: () => api<Access>(`/residents/${personId}/app-access`) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const invite = useMutation({
    mutationFn: () => api<{ code: string; expiresAt: string }>(`/residents/${personId}/invite`, { method: "POST" }),
    onSuccess: () => {
      setCopied(false);
      return refresh();
    },
  });
  const close = useMutation({
    mutationFn: () => api(`/residents/${personId}/app-access`, { method: "DELETE" }),
    onSuccess: () => {
      invite.reset();
      return refresh();
    },
  });

  const data = access.data;
  const message = invite.data
    ? `Merhaba ${name}, ${siteName} uygulamasına giriş kodunuz: ${invite.data.code}. Kod ${formatDateTr(
        invite.data.expiresAt,
      )} tarihine kadar geçerli. Uygulamada "Kodum var" seçeneğine dokunup kendi şifrenizi belirleyin.`
    : "";

  return (
    <section className="surface p-5 space-y-3">
      <div>
        <h2 className="text-lg">Mobil uygulama</h2>
        <p className="muted text-sm">
          {access.isLoading
            ? "Yükleniyor…"
            : data?.active
              ? `Uygulamayı kullanıyor, girişi: ${data.login ?? ""}`
              : data?.inviteExpiresAt
                ? `Kod verildi, henüz kullanılmadı. Son gün ${formatDateTr(data.inviteExpiresAt)}.`
                : "Hesabı yok. Kod verin, sakin uygulamada kendi şifresini belirlesin."}
        </p>
      </div>
      {invite.data ? (
        <div className="space-y-2" aria-live="polite">
          <p className="invite-code">{invite.data.code}</p>
          <p className="muted text-sm">Kod yalnızca şimdi görünür. Mesajı kopyalayıp sakine gönderin.</p>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => {
              // Pano yalnızca https'te çalışır; panel http'den açılıyorsa metin elle kopyalanır
              if (navigator.clipboard) void navigator.clipboard.writeText(message).then(() => setCopied(true));
              else window.prompt("Mesajı kopyalayın", message);
            }}
          >
            {copied ? "Kopyalandı" : "Mesajı kopyala"}
          </button>
        </div>
      ) : null}
      <FormError error={access.error ?? invite.error ?? close.error} />
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost btn-sm" type="button" disabled={invite.isPending} onClick={() => invite.mutate()}>
          {data?.active ? "Şifre yenileme kodu ver" : data?.inviteExpiresAt ? "Yeni kod ver" : "Giriş kodu ver"}
        </button>
        {data?.active || data?.inviteExpiresAt ? (
          <ConfirmButton
            className="btn btn-ghost btn-sm"
            question="Sakin uygulamaya giremeyecek."
            confirmLabel="Erişimi kapat"
            pending={close.isPending}
            onConfirm={() => close.mutate()}
          >
            Erişimi kapat
          </ConfirmButton>
        ) : null}
      </div>
    </section>
  );
}
