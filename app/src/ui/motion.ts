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
 * a part that appears in its place, and a whole screen that only fades.
 */
const durations = {
  enter: 340,
  leave: 220,
  close: 200,
  settle: 200,
  appear: 180,
  fade: 180,
};
const easings: Partial<Record<Move, (at: number) => number>> = {
  leave,
  close,
  fade: close,
};
export type Move = keyof typeof durations;

/** The way of a sheet out of what was pressed, and back. See genie.web.ts. */
export const flight = { open: 440, close: 360 };

/**
 * The value of some frames ago. What closes is seen to move first, and only
 * after that the page below takes part again. A browser then computes the style
 * of everything in it anew, which would hold up these frames. Whoever uses
 * the keys needs the focus there for the next one, so then nothing waits. A
 * tab that is not in front draws one frame in a second. The page does not wait
 * for these, because what closes is gone by then.
 */
export function usePainted<T extends object | string | undefined>(value: T) {
  const still = useReducedMotion();
  const [painted, setPainted] = useState<T>(value);
  if (painted !== value && (still || byKey())) setPainted(value);
  useEffect(() => {
    let frames = 4;
    let frame = requestAnimationFrame(function next() {
      if (!--frames) return setPainted(value);
      frame = requestAnimationFrame(next);
    });
    const timer = setTimeout(() => setPainted(value), durations.close);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [value]);
  return painted;
}

/**
 * By then a surface that comes from below looks still: with "enter" it has all
 * but three hundredths of its way, and with the spring of the app all but
 * half a hundredth. What takes long to draw and the keyboard wait for it.
 */
export const arrival = nativeDriver ? 280 : 180;

/**
 * Moves something to another place, from wherever it is and with the speed that
 * it has. It looks still after about 200 ms. `done` as for move(). It ends
 * within `rest` of its place, in the unit of the value.
 */
export function travel(
  value: Animated.Value,
  toValue: number,
  done?: () => void,
  // A pane is out of sight and a control in its place long before the last
  // thousandth.
  rest = 0.004,
) {
  if (reduced.get()) {
    value.setValue(toValue);
    return done?.();
  }
  Animated.spring(value, {
    toValue,
    stiffness: 380,
    // Nine tenths of what would keep it from swinging at all.
    damping: 2 * 0.9 * Math.sqrt(380),
    mass: 1,
    restDisplacementThreshold: rest,
    restSpeedThreshold: rest * 12.5,
    useNativeDriver: nativeDriver,
  }).start(({ finished }) => {
    if (finished) done?.();
  });
}

/**
 * Takes a surface below the edge of the window, in about 210 ms. It sets off as
 * gently as travel() does, or with the `speed` of the finger that threw it, in
 * units for each second. It passes the edge instead of coming to rest there, so
 * that nothing waits for a movement that is out of sight.
 */
export function drop(
  value: Animated.Value,
  toValue: number,
  speed: number,
  done: () => void,
) {
  if (reduced.get()) {
    value.setValue(toValue);
    return done();
  }
  Animated.spring(value, {
    toValue,
    velocity: speed,
    stiffness: 380,
    damping: 2 * 0.8 * Math.sqrt(380),
    mass: 1,
    overshootClamping: true,
    useNativeDriver: nativeDriver,
  }).start(({ finished }) => {
    if (finished) done();
  });
}

/**
 * Move at once under reduced motion, except for a mere "fade". `done` runs
 * unless a later move takes over.
 */
export function move(
  value: Animated.Value,
  toValue: number,
  kind: Move,
  done?: () => void,
) {
  Animated.timing(value, {
    toValue,
    duration: reduced.get() && kind !== "fade" ? 0 : durations[kind],
    easing: easings[kind] ?? enter,
    useNativeDriver: nativeDriver,
  }).start(({ finished }) => {
    if (finished) done?.();
  });
}
