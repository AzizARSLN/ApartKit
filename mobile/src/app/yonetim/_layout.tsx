import { Tabs } from "expo-router";
import { tabIcon, useTabOptions } from "../../ui/tabs";

export default function StaffTabs() {
  return (
    <Tabs screenOptions={useTabOptions()}>
      <Tabs.Screen name="index" options={{ title: "Özet", tabBarIcon: tabIcon("grid-outline") }} />
      <Tabs.Screen name="daireler" options={{ title: "Daireler", tabBarIcon: tabIcon("business-outline") }} />
      <Tabs.Screen name="talepler" options={{ title: "Talepler", tabBarIcon: tabIcon("construct-outline") }} />
      <Tabs.Screen name="duyurular" options={{ title: "Duyurular", tabBarIcon: tabIcon("megaphone-outline") }} />
    </Tabs>
  );
}
