import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { api } from "../lib/api";
import { date } from "../lib/format";
import { Body, Card, Empty, Heading, Screen } from "../ui/kit";

type Decision = { id: number; decisionNo: string; decisionDate: string; title: string; body: string };

export default function Decisions() {
  const query = useQuery({ queryKey: ["me", "decisions"], queryFn: () => api<Decision[]>("/me/decisions") });
  return (
    <Screen query={query}>
      {query.data?.map((d) => (
        <Card key={d.id}>
          <View style={{ paddingVertical: 10, gap: 6 }}>
            <Heading>{d.title}</Heading>
            <Body muted>{`Karar ${d.decisionNo}, ${date(d.decisionDate)}`}</Body>
            <Body>{d.body}</Body>
          </View>
        </Card>
      ))}
      {query.data?.length === 0 ? <Empty title="Yayınlanmış karar yok" /> : null}
    </Screen>
  );
}
