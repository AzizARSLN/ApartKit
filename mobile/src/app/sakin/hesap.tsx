import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "../../lib/api";
import { date, money, PAYMENT_METHOD, period } from "../../lib/format";
import { useSummary, useUnitChoice } from "../../lib/resident";
import { Badge, Card, Choice, Empty, Heading, Row, Screen } from "../../ui/kit";
import { View } from "react-native";

type Account = {
  charges: Array<{
    id: number;
    period: string;
    typeName: string;
    amount: string;
    open: string;
    dueDate: string;
    status: string;
  }>;
  payments: Array<{ id: number; date: string; amount: string; method: string; receiptNo: string | null }>;
};

export default function AccountScreen() {
  const summary = useSummary();
  const { unit, setId } = useUnitChoice(summary.data?.units);
  const [tab, setTab] = useState<"charges" | "payments">("charges");
  const query = useQuery({
    queryKey: ["me", "account", unit?.id],
    enabled: !!unit,
    queryFn: () => api<Account>(`/me/units/${unit!.id}/account`),
  });
  const periods = useMemo(() => {
    const map = new Map<string, Account["charges"]>();
    for (const charge of query.data?.charges ?? []) {
      map.set(charge.period, [...(map.get(charge.period) ?? []), charge]);
    }
    return [...map];
  }, [query.data]);

  return (
    <Screen query={summary.data ? query : summary}>
      {summary.data && summary.data.units.length > 1 && unit ? (
        <Choice
          options={summary.data.units.map((u) => ({ value: u.id, label: `Daire ${u.unitNo}` }))}
          value={unit.id}
          onChange={setId}
        />
      ) : null}
      <Choice
        options={[
          { value: "charges", label: "Borçlar" },
          { value: "payments", label: "Ödemeler" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "charges" ? (
        periods.length === 0 ? (
          <Empty title="Henüz borç kaydı yok" />
        ) : (
          periods.map(([key, charges]) => {
            const carried = charges.every((c) => c.status === "CARRIED_FORWARD");
            const open = charges.reduce((sum, c) => sum + Math.round(Number(c.open) * 100), 0) / 100;
            return (
              <View key={key} style={{ gap: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Heading>{period(key)}</Heading>
                  {carried ? (
                    <Badge label="Sonraki aya aktarıldı" tone="quiet" />
                  ) : open > 0 ? (
                    <Badge label={`Kalan ${money(open)}`} tone="wait" />
                  ) : (
                    <Badge label={open < 0 ? `Alacak ${money(-open)}` : "Ödendi"} tone="ok" />
                  )}
                </View>
                <Card>
                  {charges.map((c, i) => (
                    <Row
                      key={c.id}
                      first={i === 0}
                      title={c.typeName}
                      detail={`Son ödeme ${date(c.dueDate)}`}
                      right={money(c.amount)}
                    />
                  ))}
                </Card>
              </View>
            );
          })
        )
      ) : query.data?.payments.length ? (
        <Card>
          {query.data.payments.map((p, i) => (
            <Row
              key={p.id}
              first={i === 0}
              title={date(p.date)}
              detail={[PAYMENT_METHOD[p.method] ?? p.method, p.receiptNo ? `Makbuz ${p.receiptNo}` : null]
                .filter(Boolean)
                .join(", ")}
              right={money(p.amount)}
            />
          ))}
        </Card>
      ) : (
        <Empty title="Henüz ödeme görünmüyor" detail="Havaleniz yönetim onayladıktan sonra burada çıkar." />
      )}
    </Screen>
  );
}
