import { router } from "expo-router";
import { View } from "react-native";
import { date } from "../../lib/format";
import { useSession } from "../../lib/session";
import { useSiteQuery } from "../../lib/staff";
import { Badge, Body, Button, Card, Empty, Heading, Screen } from "../../ui/kit";

type Item = { id: number; title: string; body: string; status: string; publishedAt: string | null };

export default function StaffAnnouncements() {
  const { can } = useSession();
  const query = useSiteQuery<Item[]>("announcements", (id) => `/announcements?siteId=${id}`);
  return (
    <Screen query={query}>
      {can("announcement:write") ? (
        <Button title="Duyuru yaz" icon="add" onPress={() => router.push("/duyuru-yeni")} />
      ) : null}
      {query.data?.map((a) => (
        <Card key={a.id}>
          <View style={{ paddingVertical: 10, gap: 6, alignItems: "flex-start" }}>
            <Heading>{a.title}</Heading>
            {a.status === "PUBLISHED" ? (
              <Body muted>{date(a.publishedAt)}</Body>
            ) : (
              <Badge label={a.status === "DRAFT" ? "Taslak" : "Yayından kaldırıldı"} tone="quiet" />
            )}
            <Body>{a.body}</Body>
          </View>
        </Card>
      ))}
      {query.data?.length === 0 ? <Empty title="Henüz duyuru yok" /> : null}
    </Screen>
  );
}
