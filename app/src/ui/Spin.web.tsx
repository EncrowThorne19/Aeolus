import { StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";

// An animation of the page itself. No script runs for its frames. Only a style
// sheet can hold it, and an Animated.View would make inline styles of that.
const styles = StyleSheet.create({
  turns: {
    animationKeyframes: {
      from: { transform: "rotate(0deg)" },
      to: { transform: "rotate(360deg)" },
    },
    animationDuration: "1250ms",
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
  } as ViewStyle,
});

export const Spin = (props: { runs: boolean; style: ViewProps["style"] }) => (
  <View style={[props.style, props.runs && styles.turns]} />
);
