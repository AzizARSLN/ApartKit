import { Tabs } from "expo-router";
import { tabIcon, useTabOptions } from "../../ui/tabs";

export default function ResidentTabs() {
  return (
    <Tabs screenOptions={useTabOptions()}>
      <Tabs.Screen name="index" options={{ title: "Dairem", headerShown: false, tabBarIcon: tabIcon("home-outline") }} />
      <Tabs.Screen name="hesap" options={{ title: "Hesap", tabBarIcon: tabIcon("receipt-outline") }} />
      <Tabs.Screen name="talepler" options={{ title: "Talepler", tabBarIcon: tabIcon("construct-outline") }} />
      <Tabs.Screen name="duyurular" options={{ title: "Duyurular", tabBarIcon: tabIcon("megaphone-outline") }} />
      <Tabs.Screen name="diger" options={{ title: "Diğer", tabBarIcon: tabIcon("menu-outline") }} />
    </Tabs>
  );
}
