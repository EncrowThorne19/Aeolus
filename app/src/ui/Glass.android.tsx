import { requireNativeView } from "expo";
import { cloneElement } from "react";
import { StyleSheet, type ViewProps } from "react-native";
import { useCovered } from "./cover";
import type { GlassPaneProps, GlassSourceProps, GlassTabsProps } from "./Glass";
import { useReducedMotion } from "./motion";
import { radius } from "./sizes";
import { useColors, useDark } from "./theme";

// The views of modules/aeolus-glass. They choose how much the phone can
// draw, and below Android 12 or in battery saver a solid tint.
type Look = ViewProps & {
  dark: boolean;
  still: boolean;
  /** Text and the bed of a selection. */
  ink: string;
  /** Where nothing shows through. */
  solid: string;
  round: number;
};
const Source = requireNativeView<
  ViewProps & {
    base: string;
    /** Something lies above it and the glass. Then no glass looks again. */
    covered: boolean;
  }
>("AeolusGlass", "Source");
const Pane = requireNativeView<Look & { kind: "bar" | "button" }>(
  "AeolusGlass",
  "Pane",
);
const Tabs = requireNativeView<
  Look & {
    selected: number;
    onPick: (event: { nativeEvent: { index: number } }) => void;
  }
>("AeolusGlass", "Tabs");

function useLook() {
  const c = useColors();
  return {
    dark: useDark(),
    still: useReducedMotion(),
    ink: c.ink,
    solid: c.stillGlass,
  };
}

export function GlassSource({ style, children }: GlassSourceProps) {
  return (
    <Source base={useColors().bg} covered={useCovered()} style={style}>
      {children}
    </Source>
  );
}

export function GlassPane({
  id,
  kind,
  round = radius.pill,
  style,
  children,
}: GlassPaneProps) {
  return (
    <Pane {...useLook()} testID={id} kind={kind} round={round} style={style}>
      {children}
    </Pane>
  );
}

/**
 * The view follows a finger that slides and reports where it lifts. A tap, a
 * key and a screen reader press the tab itself. Never both: the view cancels
 * the press before it takes over.
 */
export function GlassTabs({
  selected,
  onSelect,
  style,
  children,
}: GlassTabsProps) {
  return (
    <Tabs
      {...useLook()}
      round={radius.pill}
      selected={selected}
      onPick={({ nativeEvent }) => onSelect(nativeEvent.index)}
      style={[style, styles.row]}
    >
      {children.map((tab, index) => {
        const content = tab.props.children;
        return cloneElement(tab, {
          key: index,
          onPress: () => onSelect(index),
          // The lens is the answer to a finger. A function keeps Press from
          // drawing its own.
          children: typeof content === "function" ? content : () => content,
        });
      })}
    </Tabs>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row" } });
