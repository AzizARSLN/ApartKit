import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { api } from "../../lib/api";
import { date, TICKET_CATEGORY, TICKET_STATUS } from "../../lib/format";
import { Badge, Button, Card, Empty, Row, Screen } from "../../ui/kit";

type Ticket = { id: number; title: string; category: string; status: string; createdAt: string };

export default function Tickets() {
  const query = useQuery({ queryKey: ["me", "tickets"], queryFn: () => api<Ticket[]>("/me/tickets") });
  return (
    <Screen query={query}>
      <Button title="Yeni talep" icon="add" onPress={() => router.push("/talep-yeni")} />
      {query.data?.length ? (
        <Card>
          {query.data.map((t, i) => (
            <Row
              key={t.id}
              first={i === 0}
              title={t.title}
              detail={`${TICKET_CATEGORY[t.category] ?? "Diğer"}, ${date(t.createdAt)}`}
              right={<Badge {...(TICKET_STATUS[t.status] ?? { label: t.status, tone: "quiet" })} />}
              onPress={() => router.push({ pathname: "/talep/[id]", params: { id: t.id } })}
            />
          ))}
        </Card>
      ) : (
        <Empty title="Talebiniz yok" detail="Arıza, temizlik ya da başka bir isteğinizi buradan bildirin." />
      )}
    </Screen>
  );
}
