import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { date } from "../../lib/format";
import { Body, Card, Empty, Heading, Screen } from "../../ui/kit";
import { View } from "react-native";

type Item = { id: number; title: string; body: string; publishedAt: string | null };

export default function Announcements() {
  const query = useQuery({ queryKey: ["me", "announcements"], queryFn: () => api<Item[]>("/me/announcements") });
  return (
    <Screen query={query}>
      {query.data?.map((a) => (
        <Card key={a.id}>
          <View style={{ paddingVertical: 10, gap: 6 }}>
            <Heading>{a.title}</Heading>
            <Body muted>{date(a.publishedAt)}</Body>
            <Body>{a.body}</Body>
          </View>
        </Card>
      ))}
      {query.data?.length === 0 ? <Empty title="Duyuru yok" detail="Yönetim duyuru yayınlayınca burada görürsünüz." /> : null}
    </Screen>
  );
}
