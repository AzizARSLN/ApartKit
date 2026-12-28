import { router } from "expo-router";
import { Linking } from "react-native";
import { confirm } from "../../lib/confirm";
import { useSummary } from "../../lib/resident";
import { useSession } from "../../lib/session";
import { Button, Card, Heading, Row, Screen } from "../../ui/kit";

export default function More() {
  const { signOut } = useSession();
  const query = useSummary();
  const site = query.data?.site;
  return (
    <Screen query={query}>
      <Card>
        <Row first icon="car-outline" title="Otopark" onPress={() => router.push("/otopark")} />
        <Row icon="document-text-outline" title="Yönetim kararları" onPress={() => router.push("/kararlar")} />
      </Card>
      {site && (site.phone || site.email) ? (
        <>
          <Heading>Yönetime ulaşın</Heading>
          <Card>
            {site.phone ? (
              <Row first icon="call-outline" title={site.phone} onPress={() => void Linking.openURL(`tel:${site.phone}`)} />
            ) : null}
            {site.email ? (
              <Row
                first={!site.phone}
                icon="mail-outline"
                title={site.email}
                onPress={() => void Linking.openURL(`mailto:${site.email}`)}
              />
            ) : null}
          </Card>
        </>
      ) : null}
      <Heading>{query.data?.fullName}</Heading>
      <Button
        kind="quiet"
        title="Çıkış yap"
        onPress={() => confirm("Çıkış yapılsın mı?", "Yeniden girmek için şifreniz gerekir.", "Çıkış yap", () => void signOut())}
      />
      <Button kind="danger" title="Hesabımı sil" onPress={() => router.push("/hesap-sil")} />
    </Screen>
  );
}
