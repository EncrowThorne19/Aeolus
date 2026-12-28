import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as Key,
  type MouseEvent,
  type RefObject,
} from "react";
import type {
  GestureResponderEvent,
  PressableProps,
  ScrollViewInstance,
  TextInputInstance,
  TextProps,
  TextStyle,
  ViewInstance,
  ViewProps,
  ViewStyle,
} from "react-native";
import { area } from "../../../client/kept.js";
import type { Anchor } from "../../../client/menu.js";
import { touch, type Side } from "./sizes";
import { store } from "./store";

export const nativeDriver = false;

// Keep the dialog at its initial size while the body moves above it.
export const sheetFrame = (initial: number, room: number) =>
  Math.min(initial, room);

/** The shadow of a sheet at the lower edge. A browser draws it only once. */
export const sheetShadow = (color: string): ViewStyle => ({
  boxShadow: `0 10px 46px ${color}`,
});

/**
 * The room above a sheet of one height, such as the search. It preserves a view
 * of the page behind. A short window or an open keyboard gives its height back
 * to the results.
 */
export const fixedTop = (available: number, _window: number) =>
  Math.max(available * 0.06, Math.min(available * 0.36, available - 514));

/** Whether a key was pressed last. The next one can follow at once. */
export const byKey = () => keyed;
let keyed = false;
window.addEventListener("keydown", () => (keyed = true), true);
window.addEventListener("pointerdown", () => (keyed = false), true);

/** The browser may still have the scroll event queued when a view leaves. */
export const scrollOffset = (list: ScrollViewInstance): number | undefined =>
  (list.getScrollableNode() as unknown as HTMLElement | null)?.scrollTop;

// Type for headings, body, and code. The system covers other scripts.
export const sans: TextStyle = { fontFamily: "Geist, System" };
export const display: TextStyle = {
  fontFamily: '"Instrument Sans", Geist, System',
};
export const canBlur =
  typeof CSS !== "undefined" &&
  (CSS.supports("backdrop-filter", "blur(1px)") ||
    CSS.supports("-webkit-backdrop-filter", "blur(1px)"));
const media = matchMedia("(prefers-reduced-transparency: reduce)");
const solid = store(media.matches);
media.addEventListener("change", (event) => solid.set(event.matches));
export const useSolidControls = () =>
  useSyncExternalStore(solid.subscribe, solid.get, solid.get);

export const backdrop = (
  canBlur
    ? {
        backdropFilter: "saturate(155%) blur(18px)",
        WebkitBackdropFilter: "saturate(155%) blur(18px)",
      }
    : {}
) as ViewStyle;
export const mono = '"Geist Mono", ui-monospace, Menlo, Consolas, monospace';

// react-native-web passes these to the page. React Native's types omit them.
export const unwrapped = { whiteSpace: "pre" } as TextStyle;
// A view that must not scroll would also keep the page from scrolling.
export const greedy = false;
export const flowing = { whiteSpace: "normal" } as TextStyle;
export const growing = { fieldSizing: "content" } as TextStyle;
export const field = { outlineStyle: "none" } as unknown as TextStyle;

export const link = (href: string) =>
  ({
    accessibilityRole: "link",
    href,
    hrefAttrs: { target: "_blank", rel: "noopener noreferrer" },
  }) as {};

export const touched = (event: GestureResponderEvent) =>
  !(event.nativeEvent as unknown as Event).type.startsWith("mouse");
// Chrome can hold the last move of a swipe back until the next one is on its
// way. There it would count as a jump from the place where the first one ended.
let began = 0;
const early = { capture: true, passive: true };
window.addEventListener("touchstart", (e) => (began = e.timeStamp), early);
window.addEventListener(
  "touchmove",
  (event) => {
    if (event.timeStamp < began) event.stopImmediatePropagation();
  },
  early,
);

export function useTip(text?: string) {
  const node = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (text) node.current!.title = text;
    else node.current!.removeAttribute("title");
  }, [text]);
  return { ref: node };
}

// react-native-web answers the space bar only for a button. The page would
// scroll instead.
const choices = ["checkbox", "radio", "switch", "tab"];
const keys = {
  onKeyDown(event: Key<HTMLElement>) {
    const { currentTarget: node, target } = event;
    if (event.key !== " " || target !== node) return;
    if (!choices.includes(node.getAttribute("role")!)) return;
    event.preventDefault();
    if (!event.repeat) node.click();
  },
} as unknown as PressableProps;
// The browser takes the focus from a button that is disabled, for example
// while it is busy. It gets it back unless something else has it by then.
// React holds its own events back while it changes the page.
let waiting: HTMLElement | undefined;
// The panel that was hidden or shown last. Its other button gets the focus.
let turned: string | undefined;
// What was removed with the focus on it. A row that moves to another group of
// its list is drawn anew there, and the focus goes with it.
let removed: string | undefined;
document.addEventListener("focusout", ({ target }) => {
  if ((target as HTMLButtonElement).disabled) waiting = target as HTMLElement;
});
const unfocused = () =>
  !document.activeElement || document.activeElement === document.body;
// Who gets the focus of a row that has left its list.
const heirs = new WeakMap<Element, HTMLElement>();
function heir(node: HTMLElement): HTMLElement {
  for (let at: Element | null = node; at; at = at.parentElement) {
    const next = heirs.get(at);
    if (next) return heir(next);
  }
  return node;
}
function focus(node: HTMLElement) {
  node = heir(node);
  node.focus({ preventScroll: true });
  waiting = document.activeElement === node ? undefined : node;
}
export function usePress(tip?: string, disabled = false) {
  const { ref } = useTip(tip);
  useLayoutEffect(() => {
    const node = ref.current!;
    if (turned && node.getAttribute("aria-controls") === turned) {
      turned = undefined;
      focus(node);
    } else if (!disabled && waiting === node && unfocused()) focus(node);
  }, [disabled]);
  useLayoutEffect(() => {
    const node = ref.current!;
    const { testid } = node.dataset;
    if (testid && testid === removed) focus(node);
    return () => {
      if (document.activeElement !== node) return;
      removed = testid;
      queueMicrotask(() => (removed = undefined));
    };
  }, []);
  return { ...keys, ref };
}

export const cut = {
  onMouseEnter({ currentTarget: node }: MouseEvent<HTMLElement>) {
    node.removeAttribute("title");
    const hidden =
      node.scrollWidth > node.clientWidth ||
      node.scrollHeight > node.clientHeight + 1;
    // A control around it says more.
    if (hidden && !node.closest("[title]")) node.title = node.innerText;
  },
} as TextProps;

export const spoken: TextProps = { accessibilityLiveRegion: "polite" };

// A browser needs a change in the text of the live region.
export function announcement(text: string): TextProps {
  return { children: text };
}

export const tabKeys = {
  onKeyDown(event: Key<HTMLElement>) {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[
      event.key
    ];
    const all = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        "[role=tab], [role=radio]",
      ),
    ];
    const at = all.indexOf(event.target as HTMLElement);
    if (!step || at < 0) return;
    event.preventDefault();
    const next = all[(at + step + all.length) % all.length];
    next.focus();
    // A press on the answer that is chosen would take it back.
    if (next.ariaChecked !== "true") next.click();
  },
} as unknown as ViewProps;

// A field keeps its key events to itself, so look at them before it.
const rowNavigation = (selector: string, ignoreOtherControls = false) =>
  ({
    onKeyDownCapture(event: Key<HTMLElement>) {
      const { currentTarget, key, nativeEvent } = event;
      const target = event.target as HTMLElement;
      if (nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
      const all = [...currentTarget.querySelectorAll<HTMLElement>(selector)];
      if (ignoreOtherControls && !all.includes(target)) return;
      const step = { ArrowUp: -1, ArrowDown: 1 }[key];
      if (step) {
        event.preventDefault();
        all.at((all.indexOf(target) + step) % all.length)?.focus();
        return;
      }
      const field = all.find((node) => node.tagName === "INPUT");
      if (!field) return;
      if (target === field) {
        if (key !== "Enter") return;
        event.preventDefault();
        all[all.indexOf(field) + 1]?.click();
      } else if (/^([^ ]|Backspace)$/u.test(key)) {
        // The letter goes where the focus is by then.
        field.focus();
      }
    },
  }) as unknown as ViewProps;
export const rowKeys = rowNavigation("input, button");
// Leave the clear action and the scope selector out of the result order.
export const resultKeys = rowNavigation('input, [role="list"] button', true);

export const unfocusing = {
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
} as unknown as PressableProps;

// Escape closes too, so the tab key can pass it by.
export const veil: PressableProps = { tabIndex: -1 };
// The browser's own menu would open above the one that is there.
export const dismissed = (close: () => void) =>
  ({
    onContextMenu(event: MouseEvent) {
      event.preventDefault();
      close();
    },
  }) as unknown as PressableProps;

const fine = matchMedia("(pointer: fine)").matches;
export const holds = !fine;
// A browser makes a click of the finger that is lifted. It would hit whatever
// has opened below it, such as a row of the menu.
export function lifted() {
  const over = new AbortController();
  const { signal } = over;
  const once = { capture: true, passive: false, signal };
  const end = (event: TouchEvent) => {
    if (event.type === "touchend") event.preventDefault();
    over.abort();
  };
  window.addEventListener("touchend", end, once);
  window.addEventListener("touchcancel", end, once);
}
export const unselectable = { userSelect: "none" } as ViewStyle;
const frame = (node: Element): Anchor => {
  const { left, top, width, height } = node.getBoundingClientRect();
  return { x: left, y: top, width, height };
};
export const bounds = (event: GestureResponderEvent) =>
  frame(event.currentTarget as unknown as Element);
export const summons = (open: (at: Anchor) => void) =>
  ({
    onContextMenu(event: MouseEvent<HTMLElement>) {
      const { clientX: x, clientY: y, target } = event;
      const { pointerType } = event.nativeEvent as PointerEvent;
      // A row has opened it by itself then. The text beside it can be selected.
      if (pointerType === "touch" && holds) return;
      const chosen = getSelection();
      if (chosen && !chosen.isCollapsed)
        if (chosen.containsNode(target as Node, true)) return;
      event.preventDefault();
      open(keyed ? frame(target as Element) : { x, y });
    },
  }) as unknown as ViewProps;
export function useNear(): [near: boolean, around: ViewProps] {
  const [hovered, hover] = useState(false);
  const [held, hold] = useState(false);
  const [around] = useState(
    () =>
      ({
        onMouseEnter: () => hover(true),
        onMouseLeave: () => hover(false),
        onFocus: ({ target }: FocusEvent) =>
          hold((target as HTMLElement).matches(":focus-visible")),
        onBlur: ({ currentTarget, relatedTarget }: FocusEvent) =>
          (currentTarget as HTMLElement).contains(relatedTarget as Node) ||
          hold(false),
      }) as unknown as ViewProps,
  );
  return fine ? [hovered || held, around] : [false, {}];
}

/** The DOM keeps the edit while the sheet publishes its next drawing. */
export function useFieldText(
  value: string,
  onChangeText: ((text: string) => void) | undefined,
  _inside: boolean,
) {
  return { value, onChangeText };
}

// Later the focus could already be somewhere else, and be taken from there.
export function useFirstFocus(
  field: RefObject<TextInputInstance | null>,
  wanted: boolean,
  _cursor?: { start: number; end: number },
  _wait?: () => number,
): (() => void) | undefined {
  useLayoutEffect(() => {
    if (wanted) focus(field.current as unknown as HTMLElement);
  }, []);
  return undefined;
}

// A row can have moved to another group of its list while it was covered.
function drawn(node: HTMLElement) {
  const { testid } = node.dataset;
  return node.isConnected || !testid ? node : (byId(testid) ?? node);
}
const byId = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(id)}"]`);
const focusable = "input, textarea, a[href], [tabindex='0']";
export const parked = { dataSet: { parked: "" }, tabIndex: -1 } as {};
export function useSurface(covered: boolean, above = false) {
  const node = useRef<HTMLElement>(null);
  const last = useRef<HTMLElement>(undefined);
  useLayoutEffect(() => {
    if (covered) return;
    const surface = node.current!;
    const remember = (event: FocusEvent) => {
      last.current = event.target as HTMLElement;
    };
    surface.addEventListener("focusin", remember);
    // A field in it can have taken the focus before.
    const { activeElement } = document;
    if (surface.contains(activeElement))
      last.current = activeElement as HTMLElement;
    // Nothing has the focus any more, or only something covered has it.
    if (unfocused() || document.activeElement!.closest("[inert]")) {
      const first = above && surface.querySelector<HTMLElement>(focusable);
      const next =
        (last.current && drawn(last.current)) ?? (first || undefined);
      // An editor out of sight stays there. Only its button and the writing
      // shortcut open it.
      if (next && !next.hasAttribute("data-parked")) focus(next);
    }
    return () => surface.removeEventListener("focusin", remember);
  }, [covered]);
  return { ref: node, inert: covered } as unknown as ViewProps;
}

export const inert = true;

export function focusFirst(view: ViewInstance | null, lost = false) {
  if (lost && !unfocused()) return;
  const node = view as unknown as HTMLElement | null;
  node?.querySelector("button")?.focus({ preventScroll: lost });
}

// The rows of every LiveRows on the page.
const rows = new Set<HTMLElement>();
export function useHeir(leaves: boolean): ViewProps {
  const node = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const row = node.current!;
    if (!leaves) {
      heirs.delete(row);
      rows.add(row);
      return () => void rows.delete(row);
    }
    const before = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    // A row can be a list itself. Then the rows in it are what counts.
    const others = [...rows]
      .filter((a) => !row.contains(a))
      .filter((a, _, all) => !all.some((b) => a !== b && a.contains(b)))
      .sort((a, b) => (before(a, b) ? -1 : 1));
    const next = others.find((other) => before(row, other)) ?? others.at(-1);
    const target = next?.querySelector<HTMLElement>(focusable);
    if (!target) return;
    heirs.set(row, target);
    // Its button can be busy, which took the focus from it.
    const at = unfocused() ? waiting : document.activeElement;
    if (at && row.contains(at)) focus(target);
  }, [leaves]);
  return { ref: node } as unknown as ViewProps;
}

export function useHeirs(heirs: (id: string) => string[]) {
  // The rows were drawn before their list.
  useLayoutEffect(() => {
    if (!removed || !unfocused()) return;
    const next = heirs(removed).flatMap((id) => byId(id) ?? [])[0];
    if (next) focus(next);
  });
}

export const dialog = (title: string): ViewProps => ({
  role: "dialog",
  "aria-modal": true,
  "aria-label": title,
});

export function useSystemBack(back: () => boolean) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && back())
        event.preventDefault();
    };
    // Fields keep their key events to themselves. Look at them first.
    document.addEventListener("keydown", press, true);
    return () => document.removeEventListener("keydown", press, true);
  }, [back]);
}

export const currentRow = (selected?: boolean) =>
  ({ "aria-current": selected ? "page" : undefined }) as ViewProps;
export const tabStop = (chosen: boolean): ViewProps => ({
  tabIndex: chosen ? 0 : -1,
});
export const settings = 686;
export const line = fine ? 36 : touch;

const stored = area(() => localStorage);
const kept = (side: Side) => stored.get("aeolus." + side);
export const folded = store({
  left: kept("left") === "hidden",
  right: kept("right") === "hidden",
});
export function fold(side: Side, hidden: boolean) {
  stored.set("aeolus." + side, hidden ? "hidden" : "shown");
  turned = "panel-" + side;
  folded.set({ ...folded.get(), [side]: hidden });
}
export const panel = (side: Side, name: string, docked: boolean) =>
  ({
    id: "panel-" + side,
    ...(!docked && { role: "dialog", "aria-modal": true, "aria-label": name }),
  }) as ViewProps;
// react-native-web draws another element for this role. On the panel itself it
// would come and go with the window, and the content would start anew.
export const landmark = (name: string) =>
  ({ role: "complementary", "aria-label": name }) as ViewProps;
export const controls = (side: Side, open: boolean) =>
  ({ "aria-controls": "panel-" + side, "aria-expanded": open }) as ViewProps;
// As long as the panel itself moves.
export const slide = {
  transitionProperty: "margin-left, margin-right",
  transitionDuration: "340ms",
  transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
} as unknown as ViewStyle;
