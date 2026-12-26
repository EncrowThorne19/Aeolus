import { useEffect } from "react";
import { Animated, Easing, type ViewProps } from "react-native";
import { nativeDriver } from "./platform";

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
const rotate = turn.interpolate({
  inputRange: [0, 1],
  outputRange: ["0deg", "360deg"],
});
let turning = 0;
function start() {
  if (!turning++) {
    loop.reset();
    loop.start();
  }
  return () => {
    if (!--turning) loop.stop();
  };
}

/**
 * A view that turns while it `runs`. Without that it takes no part, or Android
 * would draw the window anew for every frame of the others.
 */
export function Spin(props: { runs: boolean; style: ViewProps["style"] }) {
  const { runs, style } = props;
  useEffect(() => (runs ? start() : undefined), [runs]);
  return <Animated.View style={[style, runs && { transform: [{ rotate }] }]} />;
}
