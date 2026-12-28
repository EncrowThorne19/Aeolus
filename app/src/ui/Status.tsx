import { useCallback, useSyncExternalStore } from "react";
import { AppState, View } from "react-native";
import { age, duration, since as brief } from "../../../client/model.js";
import { number } from "../../../client/text.js";
import { useCover, useCovered } from "./cover";
import { useReducedMotion } from "./motion";
import { nativeDriver } from "./platform";
import { Spin } from "./Spin";
import { Text, type TextProps } from "./Text";
import { themed, useColors, type Tone } from "./theme";

/** A quiet number beside a heading, or with a `tone` a pill that asks for attention. */
export function Badge(props: { count: number; tone?: Tone }) {
  const styles = useStyles();
  const colors = useColors();
  const count = number(props.count);
  if (!props.tone)
    return (
      <Text kind="small" style={styles.number}>
        {count}
      </Text>
    );
  return (
    <View style={[styles.pill, { backgroundColor: colors[props.tone] }]}>
      <Text kind="small" tone="bg" style={[styles.number, styles.strong]}>
        {count}
      </Text>
    </View>
  );
}

/** A state the eye finds quickly. Say the state in words nearby. */
export function Dot({ tone = "accent" }: { tone?: Tone }) {
  const styles = useStyles();
  const colors = useColors();
  return <View style={[styles.dot, { backgroundColor: colors[tone] }]} />;
}

/**
 * Something is running. It stands still under reduced motion, below a sheet, a
 * floating project or a drawer, and with `still` for what has not begun.
 */
export function Spinner(props: {
  size?: number;
  tone?: Tone;
  still?: boolean;
}) {
  const { size = 13, tone = props.still ? "muted" : "green" } = props;
  const color = useColors()[tone];
  const stands = [useReducedMotion(), useCovered(), props.still].some(Boolean);
  return (
    <Spin
      runs={!stands}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: size > 20 ? 2 : 1.5,
        borderColor: color + "40",
        borderTopColor: color,
        borderRightColor: color,
      }}
    />
  );
}

// One timer moves every clock of a kind. It rests while none is on the screen.
function timers(period: number) {
  const clocks = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  return (clock: () => void) => {
    clocks.add(clock);
    timer ??= setInterval(() => {
      if (AppState.currentState !== "background")
        for (const clock of [...clocks]) clock();
    }, period);
    return () => {
      clocks.delete(clock);
      if (clocks.size) return;
      clearInterval(timer);
      timer = undefined;
    };
  };
}
const seconds = timers(1000);
/** For what counts minutes. It is late by this much at most. */
const minutes = timers(15_000);

/**
 * In the app a clock rests below a sheet too. The page there is one picture,
 * and a single clock that goes on would have all of it drawn again while a
 * sheet moves.
 */
function useResting(subscribe: typeof seconds) {
  const cover = useCover();
  return useCallback(
    (tell: () => void) => {
      if (!nativeDriver) return subscribe(tell);
      const tick = () => {
        if (!cover.get()) tell();
      };
      const offs = [subscribe(tick), cover.subscribe(tick)];
      return () => offs.forEach((off) => off());
    },
    [cover, subscribe],
  );
}

/** How long ago `at` was, for the end of a row. It repaints with the text. */
export function useSince(at?: number) {
  const read = () => (at ? brief(Date.now() - at) : undefined);
  const run = useResting(minutes);
  return useSyncExternalStore(at ? run : still, read, read);
}

/**
 * A running time that repaints only itself. `since` is when the clock
 * started and `elapsed` what earlier intervals add, both in milliseconds.
 * Without `since` it stands still. With `ago` it tells how long that was ago.
 */
export function Elapsed(
  props: { since?: number; elapsed?: number; ago?: boolean } & Pick<
    TextProps,
    "kind" | "tone"
  >,
) {
  const styles = useStyles();
  const { since, elapsed = 0, kind = "small", tone } = props;
  const run = useResting(seconds);
  const read = () =>
    (props.ago ? age : duration)(
      elapsed + (since ? Math.max(0, Date.now() - since) : 0),
    );
  return (
    <Text kind={kind} tone={tone} style={styles.clock}>
      {useSyncExternalStore(since ? run : still, read, read)}
    </Text>
  );
}
const still = () => () => {};

const useStyles = themed(() => ({
  number: { fontVariant: ["tabular-nums"] },
  clock: { flexShrink: 0, fontVariant: ["tabular-nums"] },
  strong: { fontWeight: "600" },
  pill: {
    minWidth: 20,
    minHeight: 20,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
}));
