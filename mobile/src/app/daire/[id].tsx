import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Linking, Share } from "react-native";
import { api } from "../../lib/api";
import { confirm } from "../../lib/confirm";
import { date, money, period } from "../../lib/format";
import { useSession } from "../../lib/session";
import { useKurum } from "../../lib/staff";
import { Body, Button, Card, CopyRow, Empty, ErrorText, Heading, Row, Screen } from "../../ui/kit";

type Profile = {
  person: { firstName: string; lastName: string; phone: string | null; email: string | null };
  units: Array<{ unitId: number; unitNo: string; role: string }>;
  periodSummaries: Array<{ period: string; charged: string; open: string }>;
  payments: Array<{ id: number; paymentDate: string; amount: string }>;
  totals: { open: string };
};
type Access = { active: boolean; login: string | null; inviteExpiresAt: string | null };

export default function ResidentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const siteName = useKurum().data?.name ?? "site";
  const query = useQuery({ queryKey: ["profile", id], queryFn: () => api<Profile>(`/residents/${id}/profile`) });
  const canInvite = useSession().can("person:write");
  const access = useQuery({ queryKey: ["access", id], enabled: canInvite, queryFn: () => api<Access>(`/residents/${id}/app-access`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["access", id] });
  const invite = useMutation({
    mutationFn: () => api<{ code: string; expiresAt: string }>(`/residents/${id}/invite`, { method: "POST" }),
    onSuccess: refresh,
  });
  const close = useMutation({
    mutationFn: () => api(`/residents/${id}/app-access`, { method: "DELETE" }),
    onSuccess: () => {
      invite.reset();
      return refresh();
    },
  });
  const p = query.data;
  const a = access.data;

  return (
    <Screen query={query}>
      {p ? (
        <>
          <Heading>{`${p.person.firstName} ${p.person.lastName}`}</Heading>
          <Card>
            {p.units.map((u, i) => (
              <Row key={u.unitId} first={i === 0} title={`Daire ${u.unitNo}`} detail={u.role} />
            ))}
            <Row first={!p.units.length} title="Açık borç" right={money(p.totals.open)} />
            {p.person.phone ? (
              <Row
                icon="call-outline"
                title={p.person.phone}
                detail="Ara"
                onPress={() => void Linking.openURL(`tel:${p.person.phone}`)}
              />
            ) : null}
          </Card>

          {canInvite ? (
            <>
              <Heading>Uygulama hesabı</Heading>
              <Body muted>
                {a?.active
                  ? `Kullanıyor, girişi: ${a.login ?? ""}`
                  : a?.inviteExpiresAt
                    ? `Kod verildi, henüz kullanılmadı. Son gün ${date(a.inviteExpiresAt)}.`
                    : "Hesabı yok. Kod verin, sakin kendi şifresini belirlesin."}
              </Body>
              {invite.data ? (
                <>
                  <Card>
                    <CopyRow first label="Giriş kodu" value={invite.data.code} />
                  </Card>
                  <Button
                    title="Kodu sakine gönder"
                    icon="share-outline"
                    onPress={() =>
                      void Share.share({
                        message: `Merhaba ${p.person.firstName}, ${siteName} uygulamasına giriş kodunuz: ${invite.data.code}. Kod ${date(
                          invite.data.expiresAt,
                        )} tarihine kadar geçerli. Uygulamada "Kodum var"a dokunup şifrenizi belirleyin.`,
                      })
                    }
                  />
                </>
              ) : (
                <Button
                  kind="quiet"
                  title={a?.active ? "Şifre yenileme kodu ver" : "Giriş kodu ver"}
                  busy={invite.isPending}
                  onPress={() => invite.mutate()}
                />
              )}
              {a?.active || a?.inviteExpiresAt ? (
                <Button
                  kind="danger"
                  title="Erişimi kapat"
                  busy={close.isPending}
                  onPress={() =>
                    confirm("Erişim kapatılsın mı?", "Sakin uygulamaya giremeyecek.", "Erişimi kapat", () => close.mutate(), true)
                  }
                />
              ) : null}
              <ErrorText error={access.error ?? invite.error ?? close.error} />
            </>
          ) : null}

          <Heading>Aylık durum</Heading>
          {p.periodSummaries.length ? (
            <Card>
              {p.periodSummaries.slice(0, 12).map((x, i) => (
                <Row
                  key={x.period}
                  first={i === 0}
                  title={period(x.period)}
                  detail={`Borç ${money(x.charged)}`}
                  right={Number(x.open) > 0 ? `Kalan ${money(x.open)}` : "Ödendi"}
                />
              ))}
            </Card>
          ) : (
            <Empty title="Borç kaydı yok" />
          )}
          {p.payments.length ? (
            <>
              <Heading>Son ödemeler</Heading>
              <Card>
                {p.payments.slice(0, 6).map((x, i) => (
                  <Row key={x.id} first={i === 0} title={date(x.paymentDate)} right={money(x.amount)} />
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
