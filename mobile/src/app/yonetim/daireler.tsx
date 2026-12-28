import { router } from "expo-router";
import { useState } from "react";
import { money } from "../../lib/format";
import { useResidents, useSiteQuery } from "../../lib/staff";
import { Card, Empty, Field, Row, Screen } from "../../ui/kit";

type Debtor = { unitNo: string; openAmount: string };

export default function Residents() {
  const query = useResidents();
  const debtors = useSiteQuery<Debtor[]>("debtors", (id) => `/reports/debtors?siteId=${id}`);
  const [search, setSearch] = useState("");
  const debts = new Map(debtors.data?.map((d) => [d.unitNo, d.openAmount]));
  const q = search.trim().toLocaleLowerCase("tr");
  const items = (query.data?.items ?? [])
    .filter((r) => {
      const text = `${r.unitNo ?? ""} ${r.firstName} ${r.lastName}`.toLocaleLowerCase("tr");
      return !q || (/^\d+$/.test(q) ? r.unitNo === q : text.includes(q));
    })
    .sort((a, b) => (a.unitNo ?? "").localeCompare(b.unitNo ?? "", "tr", { numeric: true }));
  return (
    <Screen query={query}>
      <Field label="Daire no veya ad ara" value={search} onChangeText={setSearch} autoCorrect={false} />
      {items.length ? (
        <Card>
          {items.map((r, i) => {
            const debt = r.unitNo ? debts.get(r.unitNo) : undefined;
            return (
              <Row
                key={r.id}
                first={i === 0}
                title={`${r.unitNo ?? "Dairesiz"}  ${r.firstName} ${r.lastName}`}
                detail={debt ? `Açık borç ${money(debt)}` : undefined}
                onPress={() => router.push({ pathname: "/daire/[id]", params: { id: r.id } })}
              />
            );
          })}
        </Card>
      ) : (
        <Empty title="Eşleşen sakin yok" />
      )}
    </Screen>
  );
}
