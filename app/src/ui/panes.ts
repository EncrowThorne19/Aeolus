import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, useWindowDimensions } from "react-native";
import { travel, useReducedMotion } from "./motion";
import type { Side } from "./sizes";

/** The three views of a phone, from left to right. */
export type Pane = Side | "content";
const order: Record<Pane, number> = { left: 0, content: 1, right: 2 };

/**
 * One view of a phone gives way to another. The one that goes fades and moves
 * on by an eighth of the width, and the next one comes from the other side. A
 * press on the way there turns both round where they are.
 */
export function usePanes(shown: Pane) {
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  // From -1, gone to the left, to 1, gone to the right. 0 is in its place.
  const [at] = useState(() => {
    const value = (pane: Pane) =>
      new Animated.Value(Math.sign(order[pane] - order[shown]));
    return {
      left: value("left"),
      content: value("content"),
      right: value("right"),
    };
  });
  const [seen, setSeen] = useState(shown);
  const [leaving, setLeaving] = useState<Pane[]>([]);
  if (seen !== shown) {
    setSeen(shown);
    if (!still) setLeaving([...leaving.filter((p) => p !== shown), seen]);
  }
  const last = useRef(shown);
  const going = useRef(new Set<Pane>()).current;
  // In the frame that draws the change, before anything else has time to run.
  useLayoutEffect(() => {
    const from = last.current;
    if (from === shown) return;
    last.current = shown;
    const way = Math.sign(order[shown] - order[from]);
    if (!going.delete(shown)) at[shown].setValue(way);
    travel(at[shown], 0);
    going.add(from);
    travel(at[from], -way, () => {
      going.delete(from);
      setLeaving((all) => all.filter((p) => p !== from));
    });
  }, [shown]);
  const styles = useMemo(() => {
    const style = (pane: Pane) => ({
      opacity: at[pane].interpolate({
        inputRange: [-1, 0, 1],
        outputRange: [0, 1, 0],
        extrapolate: "clamp",
      }),
      transform: [
        {
          translateX: at[pane].interpolate({
            inputRange: [-1, 1],
            outputRange: [-width / 8, width / 8],
          }),
        },
      ],
    });
    return {
      left: style("left"),
      content: style("content"),
      right: style("right"),
    };
  }, [at, width]);
  return { leaving, styles };
}
