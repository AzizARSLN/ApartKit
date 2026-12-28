import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { confirm } from "../lib/confirm";
import { useSession } from "../lib/session";
import type { IconName } from "./kit";

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 48,
        height: 48,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Ionicons name={icon} size={22} color="#FFFFFF" />
    </Pressable>
  );
}

/** Yönetim ekranlarının sağ üstü: kendi dairesine geçiş ve çıkış */
export function HeaderActions() {
  const { session, hasBothViews, showResidentView, signOut } = useSession();
  return (
    <View style={{ flexDirection: "row", paddingRight: 6 }}>
      {hasBothViews ? (
        <Action
          icon="home-outline"
          label="Kendi daireme geç"
          onPress={() => {
            showResidentView(true);
            router.replace("/");
          }}
        />
      ) : null}
      <Action
        icon="log-out-outline"
        label="Çıkış yap"
        onPress={() => confirm("Çıkış yapılsın mı?", session?.user.fullName ?? "", "Çıkış yap", () => void signOut())}
      />
    </View>
  );
}
