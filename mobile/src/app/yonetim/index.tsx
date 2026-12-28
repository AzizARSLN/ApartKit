import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { confirm } from "../../lib/confirm";
import { money, period } from "../../lib/format";
import { useSession } from "../../lib/session";
import { useDashboard, useKurum, useSiteQuery } from "../../lib/staff";
import { Button, Card, Heading, Row, Screen } from "../../ui/kit";
import { useColors } from "../../ui/theme";

type Debtor = { unitId: number; unitNo: string; residentName: string | null; openAmount: string };

export default function StaffHome() {
  const c = useColors();
  const { signOut, session } = useSession();
  const kurum = useKurum();
  const dashboard = useDashboard();
  const debtors = useSiteQuery<Debtor[]>("debtors", (id) => `/reports/debtors?siteId=${id}`);
  const d = dashboard.data;
  const now = new Date();
  const month = period(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);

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
          <Card>
            <Row
              first
              icon="cash-outline"
              title="Banka ödemeleri"
              detail={d.pendingBankCount ? `${d.pendingBankCount} ödeme bekliyor` : "Bekleyen ödeme yok"}
              onPress={() => router.push("/banka")}
            />
            <Row
              icon="construct-outline"
              title="Talepler"
              detail={d.openTicketCount ? `${d.openTicketCount} açık talep` : "Açık talep yok"}
              onPress={() => router.push("/yonetim/talepler")}
            />
            <Row icon="megaphone-outline" title="Duyuru yaz" onPress={() => router.push("/duyuru-yeni")} />
          </Card>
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
          <Button
            kind="quiet"
            title="Çıkış yap"
            onPress={() =>
              confirm("Çıkış yapılsın mı?", session?.user.fullName ?? "", "Çıkış yap", () => void signOut())
            }
          />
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
