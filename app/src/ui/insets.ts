import { useCallback, useRef, useSyncExternalStore } from "react";
import { Keyboard, Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCover } from "./cover";
import { store } from "./store";

const keyboard = store(false);
// iOS announces the change before the keyboard moves, Android after it. The
// iOS branch is untested.
const [shown, hidden] =
  Platform.OS === "ios"
    ? (["keyboardWillShow", "keyboardWillHide"] as const)
    : (["keyboardDidShow", "keyboardDidHide"] as const);
Keyboard.addListener(shown, () => keyboard.set(true));
Keyboard.addListener(hidden, () => keyboard.set(false));

/**
 * Whether the keyboard is there for the part that asks. One that comes while
 * something covers that part belongs to what is above.
 */
export function useKeyboard() {
  const cover = useCover();
  const own = useRef(false);
  const read = () =>
    (own.current = keyboard.get() && (own.current || !cover.get()));
  const subscribe = useCallback(
    (tell: () => void) => {
      const offs = [keyboard.subscribe(tell), cover.subscribe(tell)];
      return () => offs.forEach((off) => off());
    },
    [cover],
  );
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Where the bar of a phone stands above the lower edge, how high it is, up to
 * where it covers the content and the room that a list keeps below its last
 * row. It grows with the text, so nothing has to measure it.
 */
export function useDock() {
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const height = 64 + 20 * Math.min(1, Math.max(0, fontScale - 1));
  const below = Math.max(bottom, 12) + 8;
  return { below, height, top: below + height, room: below + height + 16 };
}

/** Room to keep free at the lower edge. The keyboard covers the system's bar. */
export function useBottom() {
  const { bottom } = useSafeAreaInsets();
  return useKeyboard() ? 0 : bottom;
}
