import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder } from "react-native";
import type { Genie } from "./genie";
import { drop, move, stands, travel } from "./motion";
import { nativeDriver, touched } from "./platform";

/**
 * How a surface stands in the window: a sheet at the lower edge, a dialog in
 * the middle, a menu below its button, or a whole screen that floats, with the
 * width of a phone or in the middle of a wide window.
 */
export type Stand = "sheet" | "dialog" | "menu" | "float" | "window";

/** How far from its place one begins that floats in the browser of a phone. */
const NEAR = 96;
/** A distance in points that nobody sees. */
const REST = 0.5;
/** The size of one in the middle that has faded away. */
const SMALL = 0.96;
/** How much of the veil lies around that one. */
const PALE = 0.4;

/**
 * How a surface above the screen comes, follows a finger and goes, all in one
 * place. Each movement begins in the frame that draws the change. Spread
 * `drag` on what a finger can pull down.
 */
export function useSurfaceMotion(props: {
  stand: Stand;
  /** How far a sheet or a phone's float moves until it is out of sight. */
  range: number;
  /** It has its size. */
  ready: boolean;
  /** It takes over the veil of another one. */
  replaces: boolean;
  leaving: boolean;
  /** It only fades, once this settles. */
  yielded?: Promise<void>;
  onClose: () => void;
  /** Whether it is still open. Its owner may refuse to close it. */
  open: () => boolean;
  onGone: () => void;
  /** Where one in the middle of a wide window comes from. */
  genie: Genie;
}) {
  const { stand, ready, leaving, yielded, genie } = props;
  const now = useRef(props);
  now.current = props;
  // A keyboard takes room from a sheet and gives it back while both go. So it
  // goes as far as it ever was high, and the veil with it.
  const far = useRef(props.range);
  if (!leaving) far.current = Math.max(far.current, props.range);
  const range = leaving ? far.current : props.range;
  const floats = stand === "float" || stand === "window";
  const slides = stand === "sheet" || floats;
  /** The distance from its place, in points. */
  const way = useRef(
    new Animated.Value(stand !== "float" ? 0 : nativeDriver ? range : NEAR),
  ).current;
  const veil = useRef(new Animated.Value(floats ? 0 : 1)).current;
  /** The surface alone. It is hidden while its likeness flies. */
  const seen = useRef(new Animated.Value(stand === "window" ? 0 : 1)).current;
  /** The surface together with its veil. */
  const whole = useRef(new Animated.Value(1)).current;
  /** How fast a finger threw it down, in points for each second. */
  const thrown = useRef(0);

  // One that floats has its size from the start. In a browser it is seen in its
  // first frame and comes only a part of the way, since drawing its content can
  // hold up the rest. Another one is in its place but not visible until it has
  // its size, so that a field in it can take the focus without scrolling the
  // page.
  const [shown, setShown] = useState(floats);
  useLayoutEffect(() => {
    // It can be closed before it was laid out.
    if (!ready || leaving || floats) return;
    way.setValue(range);
    setShown(true);
  }, [ready]);
  useLayoutEffect(() => {
    if (!shown || leaving) return;
    if (stand === "window") {
      if (!genie.open(() => seen.setValue(1))) move(seen, 1, "fade");
      return move(veil, 1, "fade");
    }
    // The app moves it beside JavaScript, so it comes all the way from below. A
    // spring sets off gently, and a first frame that was late costs little.
    if (nativeDriver && slides) travel(way, 0, undefined, REST);
    else move(way, 0, stand === "menu" ? "appear" : "enter");
    move(veil, 1, "appear");
  }, [shown]);
  useLayoutEffect(() => {
    if (!leaving) return;
    const gone = () => now.current.onGone();
    // What is behind a floating one shows the same by then.
    if (yielded) return void yielded.then(() => move(whole, 0, "appear", gone));
    // As it came. At full speed from the first frame it would seem to leap.
    if (nativeDriver && slides) return drop(way, range, thrown.current, gone);
    if (stand !== "window")
      return move(way, range, stand === "menu" ? "appear" : "close", gone);
    move(veil, 0, "fade");
    if (genie.close(gone)) seen.setValue(0);
    else move(seen, 0, "fade", gone);
  }, [leaving]);

  const pan = useMemo(() => {
    const settle = (dy: number, vy: number) => {
      const { range, onClose } = now.current;
      if (dy > Math.min(110, range / 3) || (vy > 0.6 && dy > 12)) {
        thrown.current = Math.max(0, vy) * 1000;
        onClose();
      }
      // The owner may keep it open, and unmounting it takes a moment.
      setTimeout(() => {
        if (!now.current.open()) return;
        thrown.current = 0;
        move(way, 0, "settle");
      }, 40);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (event, { dx, dy }) =>
        dy > 8 && dy > Math.abs(dx) * 1.5 && touched(event),
      onPanResponderMove: (_, { dy }) => way.setValue(Math.max(0, dy)),
      onPanResponderRelease: (_, { dy, vy }) => settle(dy, vy),
      onPanResponderTerminate: () => settle(0, 0),
    });
  }, [way]);

  const between = (closed: number, open: number) =>
    way.interpolate({
      inputRange: [0, range],
      outputRange: [open, closed],
      extrapolate: "clamp",
    });
  const shade = stand === "window" ? PALE : 1;
  const scale =
    leaving && !stands()
      ? seen.interpolate({ inputRange: [0, 1], outputRange: [SMALL, 1] })
      : 1;
  return {
    shown,
    drag: pan.panHandlers,
    whole: floats && { opacity: whole },
    // Two veils that fade at the same time would be darker than one.
    veil: {
      opacity:
        props.replaces && !leaving
          ? shade
          : !shown
            ? 0
            : stand === "window"
              ? Animated.multiply(veil, shade)
              : Animated.multiply(between(0, shade), veil),
    },
    surface:
      stand === "window"
        ? { opacity: seen, transform: [{ scale }] }
        : {
            opacity: !shown ? 0 : slides ? 1 : between(0, 1),
            transform: [
              stand === "menu"
                ? { scale: between(0.94, 1) }
                : { translateY: slides ? way : between(14, 0) },
            ],
          },
  };
}
