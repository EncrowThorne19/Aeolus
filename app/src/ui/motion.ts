import { useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";
import { byKey, nativeDriver } from "./platform";
import { store } from "./store";

const reduced = store(false);
void AccessibilityInfo.isReduceMotionEnabled().then(reduced.set, () => {});
AccessibilityInfo.addEventListener("reduceMotionChanged", reduced.set);

export const useReducedMotion = () =>
  useSyncExternalStore(reduced.subscribe, reduced.get, reduced.get);

/** The same outside of a component, at this moment. */
export const stands = reduced.get;

const enter = Easing.bezier(0.22, 1, 0.36, 1);
const leave = Easing.bezier(0.4, 0, 0.8, 0.25);
// Answers a press in its first frame, and its way is still seen where a phone
// shows only a few of them.
const close = Easing.bezier(0.39, 0.575, 0.565, 1);

/**
 * In milliseconds: a surface that comes or goes, a drawer or a sheet that
 * closes, something that ends where the finger left it or that changes sides,
 * and a part that fades in place.
 */
const durations = {
  enter: 340,
  leave: 220,
  close: 200,
  settle: 200,
  appear: 180,
};
const easings: Partial<Record<Move, (at: number) => number>> = { leave, close };
export type Move = keyof typeof durations;

/**
 * The last value that was painted. What closes begins to move first, and only
 * after that the page below takes part again. A browser then computes the style
 * of everything in it anew, which would hold up the first frame. Whoever uses
 * the keys needs the focus there for the next one, so then nothing waits.
 */
export function usePainted<T extends object | string | undefined>(value: T) {
  const still = useReducedMotion();
  const [painted, setPainted] = useState<T>(value);
  if (painted !== value && (still || byKey())) setPainted(value);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setPainted(value));
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [value]);
  return painted;
}

/** By then what comes with "enter" has all but three hundredths of its way. */
export const arrival = 180;

/** Move at once under reduced motion. `done` runs unless a later move takes over. */
export function move(
  value: Animated.Value,
  toValue: number,
  kind: Move,
  done?: () => void,
) {
  Animated.timing(value, {
    toValue,
    duration: reduced.get() ? 0 : durations[kind],
    easing: easings[kind] ?? enter,
    useNativeDriver: nativeDriver,
  }).start(({ finished }) => {
    if (finished) done?.();
  });
}

// Every spinner turns together, so any number of them costs one animation.
const turn = new Animated.Value(0);
const loop = Animated.loop(
  Animated.timing(turn, {
    toValue: 1,
    duration: 1250,
    easing: Easing.linear,
    useNativeDriver: nativeDriver,
  }),
);
let turning = 0;
export const spin = turn.interpolate({
  inputRange: [0, 1],
  outputRange: ["0deg", "360deg"],
});
export function startSpin() {
  if (!turning++) {
    // In a browser a stopped loop does not start again before this.
    loop.reset();
    loop.start();
  }
  return () => {
    if (!--turning) loop.stop();
  };
}
