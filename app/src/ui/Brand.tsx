import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, G, LinearGradient, Rect, Stop } from "react-native-svg";
import { Glyph } from "./Icon";
import { useColors } from "./theme";

/** The two-tone wind mark, on a darker tile in the light scheme. */
export function Brand({ size = 34 }: { size?: number }) {
  const id = "mark" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const { brandTop, brandBottom, brandInk, white } = useColors();
  return (
    <View
      pointerEvents="none"
      aria-hidden
      style={[styles.tile, { width: size, height: size }]}
    >
      <Svg
        style={StyleSheet.absoluteFill}
        width={size}
        height={size}
        viewBox="0 0 32 32"
      >
        <Defs>
          <LinearGradient id={id} x1="22%" y1="0%" x2="78%" y2="100%">
            <Stop offset="0" stopColor={brandTop} />
            <Stop offset="1" stopColor={brandBottom} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="32" height="32" rx={10} fill={`url(#${id})`} />
        <Rect
          x=".7"
          y=".7"
          width="30.6"
          height="30.6"
          rx={9.3}
          stroke={white}
          strokeOpacity=".19"
          strokeWidth="1.4"
          fill="none"
        />
        <G
          transform="translate(3 3) scale(1.08)"
          fill="none"
          stroke={brandInk}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Glyph name="wind" />
        </G>
      </Svg>
    </View>
  );
}
const styles = StyleSheet.create({
  tile: { flexShrink: 0, alignItems: "center", justifyContent: "center" },
});
