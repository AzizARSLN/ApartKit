import { Tabs } from "expo-router";
import { HeaderActions } from "../../ui/HeaderActions";
import { useSession } from "../../lib/session";
import { tabIcon, useTabOptions } from "../../ui/tabs";

export default function StaffTabs() {
  const { can } = useSession();
  const options = useTabOptions();
  // Yetkinin yetmediği bölüm menüde görünmez
  const needs = (permission: string) => (can(permission) ? {} : { href: null });
  return (
    <Tabs screenOptions={{ ...options, headerRight: () => <HeaderActions /> }}>
      <Tabs.Screen name="index" options={{ title: "Özet", tabBarIcon: tabIcon("grid-outline"), ...needs("report:finance") }} />
      <Tabs.Screen name="daireler" options={{ title: "Daireler", tabBarIcon: tabIcon("business-outline"), ...needs("person:read") }} />
      <Tabs.Screen name="talepler" options={{ title: "Talepler", tabBarIcon: tabIcon("construct-outline"), ...needs("ticket:manage") }} />
      <Tabs.Screen name="duyurular" options={{ title: "Duyurular", tabBarIcon: tabIcon("megaphone-outline") }} />
    </Tabs>
  );
}
