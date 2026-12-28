import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { date, iban, money, period } from "../../lib/format";
import { useSummary, useUnitChoice, type Unit } from "../../lib/resident";
import { Body, Card, Choice, CopyRow, Heading, Row, Screen } from "../../ui/kit";
import { LIT, useColors } from "../../ui/theme";

function balanceText(unit: Unit): { label: string; amount: string; note: string } {
  const open = Number(unit.open);
  if (open < 0) return { label: "Alacağınız", amount: money(-open), note: "Sonraki borcunuzdan düşülecek." };
  if (open === 0) return { label: "Borcunuz yok", amount: money(0), note: "Ödemeleriniz tamam, teşekkürler." };
  if (Number(unit.overdue) > 0) {
    return { label: "Ödenecek", amount: money(open), note: Number(unit.overdue) >= open ? "Son ödeme günü geçti." : `Bunun ${money(unit.overdue)} kısmının günü geçti.` };
  }
  return { label: "Ödenecek", amount: money(open), note: `Son ödeme günü ${date(unit.dueDate)}.` };
}

export default function Home() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const query = useSummary();
  const { unit, setId } = useUnitChoice(query.data?.units);
  const data = query.data;
  const balance = unit ? balanceText(unit) : null;

  return (
    <Screen
      query={query}
      header={
        <View style={{ backgroundColor: c.night, paddingTop: insets.top + 20, minHeight: insets.top + 60 }}>
          {data && unit && balance ? (
            <View style={s.hero}>
              <Text style={s.site}>{data.site.name}</Text>
              <View style={s.doorRow}>
                <View style={s.door}>
                  <Text style={s.doorText}>{unit.unitNo}</Text>
                </View>
                <Text style={s.owner}>{data.fullName}</Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text style={s.label}>{balance.label}</Text>
                <Text style={s.amount} adjustsFontSizeToFit numberOfLines={1}>
                  {balance.amount}
                </Text>
                <Text style={s.label}>{balance.note}</Text>
              </View>
            </View>
          ) : null}
        </View>
      }
    >
      {data && unit ? (
        <>
          {data.units.length > 1 ? (
            <Choice
              options={data.units.map((u) => ({ value: u.id, label: `Daire ${u.unitNo}` }))}
              value={unit.id}
              onChange={setId}
            />
          ) : null}
          {Number(unit.open) > 0 && data.bankAccounts.length > 0 ? (
            <>
              <Heading>Nasıl ödenir</Heading>
              <Body muted>Havale açıklamasına aşağıdaki metni yapıştırın, ödemeniz dairenizle hemen eşleşsin.</Body>
              <Card>
                <CopyRow first label="Açıklama" value={`Daire ${unit.unitNo} ${period(unit.period)} aidat`} />
                <CopyRow label="Tutar" value={money(unit.open)} copy={Number(unit.open).toFixed(2).replace(".", ",")} />
                {data.bankAccounts.map((a) => (
                  <CopyRow
                    key={a.iban}
                    label={`${a.bankName}, ${a.accountName}`}
                    value={iban(a.iban)}
                    copy={a.iban.replace(/\s/g, "")}
                  />
                ))}
              </Card>
            </>
          ) : null}
          {data.announcements.length > 0 ? (
            <>
              <Heading>Son duyurular</Heading>
              <Card>
                {data.announcements.map((a, i) => (
                  <Row
                    key={a.id}
                    first={i === 0}
                    title={a.title}
                    detail={date(a.publishedAt)}
                    onPress={() => router.push("/sakin/duyurular")}
                  />
                ))}
              </Card>
            </>
          ) : null}
          <Card>
            <Row
              first
              icon="construct-outline"
              title="Arıza veya istek bildir"
              detail={data.openTicketCount ? `${data.openTicketCount} talebiniz takipte` : undefined}
              onPress={() => router.push("/talep-yeni")}
            />
            <Row icon="car-outline" title="Park yerim" onPress={() => router.push("/otopark")} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { paddingHorizontal: 20, paddingBottom: 28, gap: 22, width: "100%", maxWidth: 640, alignSelf: "center" },
  site: { color: "#B5B3C2", fontSize: 15 },
  doorRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  door: { minWidth: 48, height: 58, borderRadius: 6, paddingHorizontal: 8, backgroundColor: LIT, alignItems: "center", justifyContent: "center" },
  doorText: { color: "#17161F", fontSize: 24, fontWeight: "700" },
  owner: { flex: 1, color: "#FFFFFF", fontSize: 20, fontWeight: "600", lineHeight: 26 },
  label: { color: "#CFCDDA", fontSize: 15, lineHeight: 21 },
  amount: { color: "#FFFFFF", fontSize: 40, lineHeight: 48, fontWeight: "700", letterSpacing: -1, fontVariant: ["tabular-nums"] },
});
