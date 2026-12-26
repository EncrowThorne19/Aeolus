import { cloneElement, type ReactElement, type ReactNode } from "react";
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { radius } from "./sizes";
import { Frost } from "./Surfaces";
import { themed } from "./theme";

export type GlassSourceProps = {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};
export type GlassPaneProps = {
  id?: string;
  /** What a hand holds, or a button that gives way to a finger. */
  kind: "bar" | "button";
  round?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};
export type GlassTab = ReactElement<{
  onPress?: unknown;
  children?: unknown;
}>;
export type GlassTabsProps = {
  selected: number;
  /** Once for each tap, key, action of a screen reader or release of the lens. */
  onSelect: (index: number) => void;
  /** Without padding. The tabs share the whole bar. */
  style?: StyleProp<ViewStyle>;
  /** A Press for each tab with its role, its name and `flex: 1`. The bar adds onPress. */
  children: GlassTab[];
};

// iOS and any platform without a file of its own. Nothing shows through here.

/**
 * What the glass of a screen lies on. Put the glass beside it and after it,
 * never inside: it would have to show itself.
 */
export function GlassSource({ style, children }: GlassSourceProps) {
  return <View style={style}>{children}</View>;
}

/** A piece of glass above the content of the nearest GlassSource. */
export function GlassPane({
  id,
  round = radius.pill,
  style,
  children,
}: GlassPaneProps) {
  return (
    <View testID={id} style={style}>
      <Frost round={round} />
      {children}
    </View>
  );
}

/** A bar of equal tabs with a bed under the selected one. */
export function GlassTabs({
  selected,
  onSelect,
  style,
  children,
}: GlassTabsProps) {
  const styles = useStyles();
  const share = 100 / children.length;
  const place: ViewProps["style"] = {
    left: `${selected * share}%`,
    width: `${share}%`,
  };
  return (
    <GlassPane kind="bar" style={[style, styles.row]}>
      <View pointerEvents="none" style={[styles.place, place]}>
        <View style={styles.bed} />
      </View>
      {children.map((tab, index) =>
        cloneElement(tab, { key: index, onPress: () => onSelect(index) }),
      )}
    </GlassPane>
  );
}

const useStyles = themed((c) => ({
  row: { flexDirection: "row" },
  place: { ...StyleSheet.absoluteFill, right: undefined, padding: 4 },
  bed: { flex: 1, borderRadius: radius.pill, backgroundColor: c.active },
}));
