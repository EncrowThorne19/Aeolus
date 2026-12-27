import type { RefObject } from "react";
import type { ViewInstance } from "react-native";

/** The views around a sheet: what fills its layer, itself and its heading. */
export type Parts = Record<
  "layer" | "sheet" | "heading",
  RefObject<ViewInstance | null>
>;
/**
 * The way of a sheet in the middle of the window out of what was pressed and
 * back into it. `done` runs at the end. Both return false if there is no such
 * way, and then the sheet fades. It hides itself while it is on its way.
 */
export type Genie = {
  open(done: () => void): boolean;
  close(done: () => void): boolean;
};

/** Only a browser has it. The app fades such a sheet. */
export const genie = (_parts: Parts): Genie => ({
  open: () => false,
  close: () => false,
});
