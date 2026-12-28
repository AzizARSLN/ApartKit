import { useColorScheme } from "react-native";

const light = {
  bg: "#F5F4EF",
  card: "#FFFFFF",
  ink: "#17161F",
  muted: "#62606F",
  line: "#E0DED6",
  night: "#17161F",
  accent: "#4B3DD6",
  onAccent: "#FFFFFF",
  field: "#FFFFFF",
  okBg: "#DCEFE8",
  ok: "#08604D",
  waitBg: "#FBE3DB",
  wait: "#94300F",
  quietBg: "#E9E7E0",
  danger: "#B01C3F",
};

export type Colors = typeof light;

const dark: Colors = {
  bg: "#100F17",
  card: "#1B1A25",
  ink: "#F2F1F7",
  muted: "#A5A3B5",
  line: "#2F2D3C",
  night: "#08080C",
  accent: "#A9A0FF",
  onAccent: "#12101F",
  field: "#1B1A25",
  okBg: "#123A31",
  ok: "#6FE0C0",
  waitBg: "#46231A",
  wait: "#FFB8A3",
  quietBg: "#2B2937",
  danger: "#FF8FA7",
};

export const LIT = "#F6E7C8";
export const WARM = "#E2502C";
export const WINDOW = "#34323F";

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}
