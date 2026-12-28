import { View } from "react-native";
import { LIT, WARM, WINDOW } from "./theme";

const FLOORS = [2, 4, 5, 3];
const LIT_WINDOWS = new Set(["0-1", "1-0", "1-2", "2-1", "2-3", "3-0", "3-2"]);

/** Uygulama ikonundaki bina: kademeli yükselen pencereler */
export function Skyline({ size }: { size: number }) {
  const gap = size * 0.04;
  const height = size / 5 - gap;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: "row", alignItems: "flex-end", gap, height: size }}
    >
      {FLOORS.map((floors, column) => (
        <View key={column} style={{ gap }}>
          {Array.from({ length: floors }, (_, i) => floors - 1 - i).map((floor) => {
            const key = `${column}-${floor}`;
            return (
              <View
                key={floor}
                style={{
                  width: height * 0.86,
                  height,
                  borderRadius: height * 0.12,
                  backgroundColor: key === "2-4" ? WARM : LIT_WINDOWS.has(key) ? LIT : WINDOW,
                }}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}
