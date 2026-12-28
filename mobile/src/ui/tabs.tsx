import Ionicons from "@expo/vector-icons/Ionicons";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { IconName } from "./kit";
import { LIT, useColors } from "./theme";

/** Alt menü: açık bölüm, ışığı yanan pencere */
export function useTabOptions() {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  return {
    headerStyle: { backgroundColor: c.night },
    headerTintColor: "#FFFFFF",
    headerShadowVisible: false,
    headerTitleAlign: "left" as const,
    headerTitleStyle: { fontSize: 20, fontWeight: "700" as const },
    tabBarStyle: { backgroundColor: c.night, borderTopWidth: 0, height: 64 + bottom, paddingTop: 6 },
    tabBarIconStyle: { height: 30 },
    tabBarActiveTintColor: "#FFFFFF",
    tabBarInactiveTintColor: "#B5B3C2",
    tabBarLabelStyle: { fontSize: 12, fontWeight: "500" as const },
  };
}

export function tabIcon(name: IconName) {
  return ({ focused }: { focused: boolean }) => (
    <View
      style={{
        width: 44,
        height: 28,
        borderRadius: 5,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: focused ? LIT : "transparent",
      }}
    >
      <Ionicons name={name} size={20} color={focused ? "#17161F" : "#B5B3C2"} />
    </View>
  );
}
