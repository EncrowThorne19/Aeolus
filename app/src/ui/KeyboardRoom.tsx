import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useCovered } from "./cover";
import { useKeyboard } from "./insets";

/**
 * Ends above the keyboard. Below a sheet it makes room only for a keyboard that
 * was there before. One that a field of the sheet opens would have the whole
 * page laid out and drawn again, twice and mostly while the sheet moves.
 */
export function KeyboardRoom(props: {
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const own = useKeyboard();
  const covered = useCovered();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      enabled={own || !covered}
      pointerEvents="box-none"
      style={props.style}
    >
      {/* What has a fixed place in it would ignore the padding. */}
      <View pointerEvents="box-none" style={styles.fill}>
        {props.children}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
