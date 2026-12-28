import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { money, period } from "../../lib/format";
import { useSession } from "../../lib/session";
import { useDashboard, useKurum, useSiteQuery } from "../../lib/staff";
import { Card, Heading, Row, Screen } from "../../ui/kit";
import { useColors } from "../../ui/theme";

type Debtor = { unitId: number; unitNo: string; residentName: string | null; openAmount: string };

export default function StaffHome() {
  const c = useColors();
  const { can } = useSession();
  const kurum = useKurum();
  const dashboard = useDashboard();
  const debtors = useSiteQuery<Debtor[]>("debtors", (id) => `/reports/debtors?siteId=${id}`);
  const d = dashboard.data;
  const now = new Date();
  const month = period(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);

  const actions = [
    {
      permission: "banking:reconcile",
      icon: "cash-outline" as const,
      title: "Banka ödemeleri",
      detail: d?.pendingBankCount ? `${d.pendingBankCount} ödeme bekliyor` : "Bekleyen ödeme yok",
      href: "/banka" as const,
    },
    {
      permission: "ticket:manage",
      icon: "construct-outline" as const,
      title: "Talepler",
      detail: d?.openTicketCount ? `${d.openTicketCount} açık talep` : "Açık talep yok",
      href: "/yonetim/talepler" as const,
    },
    {
      permission: "announcement:write",
      icon: "megaphone-outline" as const,
      title: "Duyuru yaz",
      detail: undefined,
      href: "/duyuru-yeni" as const,
    },
  ].filter((a) => can(a.permission));

  return (
    <Screen
      query={dashboard}
      header={
        d ? (
          <View style={{ backgroundColor: c.night }}>
            <View style={s.hero}>
              <Text style={s.label}>{kurum.data?.name}</Text>
              <View>
                <Text style={s.label}>{`${month} tahsilatı`}</Text>
                <Text style={s.amount} adjustsFontSizeToFit numberOfLines={1}>
                  {money(d.paymentTotalThisMonth)}
                </Text>
                <Text style={s.label}>{`Bu ayın borçlandırması ${money(d.chargeTotalThisMonth)}`}</Text>
              </View>
            </View>
          </View>
        ) : null
      }
    >
      {d ? (
        <>
          <Card>
            <Row first title="Toplam açık borç" right={money(d.openDebt)} />
            <Row title="Günü geçen" right={money(d.overdue)} />
          </Card>
          {actions.length ? (
            <Card>
              {actions.map((a, i) => (
                <Row key={a.title} first={i === 0} icon={a.icon} title={a.title} detail={a.detail} onPress={() => router.push(a.href)} />
              ))}
            </Card>
          ) : null}
          {debtors.data?.length ? (
            <>
              <Heading>En yüksek borçlar</Heading>
              <Card>
                {debtors.data.slice(0, 5).map((x, i) => (
                  <Row
                    key={x.unitId}
                    first={i === 0}
                    title={`Daire ${x.unitNo}`}
                    detail={x.residentName ?? undefined}
                    right={money(x.openAmount)}
                  />
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { padding: 20, paddingTop: 4, paddingBottom: 28, gap: 18, width: "100%", maxWidth: 640, alignSelf: "center" },
  label: { color: "#CFCDDA", fontSize: 15, lineHeight: 21 },
  amount: { color: "#FFFFFF", fontSize: 38, lineHeight: 46, fontWeight: "700", letterSpacing: -1, fontVariant: ["tabular-nums"] },
});
