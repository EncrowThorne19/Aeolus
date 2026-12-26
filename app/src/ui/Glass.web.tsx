// SPDX-License-Identifier: AGPL-3.0-only
// The material and the lens are ported from Janus. Copyright (C) 2026 Troy
// Mitchell, GPL-3.0-only there and with the author's permission AGPL-3.0-only
// here. scripts/glass.mjs draws the pictures from the same source.
import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { stands, useReducedMotion } from "./motion";
import { canBlur, useSolidControls } from "./platform";
import { radius } from "./sizes";
import { useColors, useDark } from "./theme";

export type GlassSourceProps = {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};
export type GlassPaneProps = {
  id?: string;
  kind: "bar" | "button";
  round?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};
export type GlassTab = ReactElement<{
  onPress?: unknown;
  children?: unknown;
}>;
export type GlassTabsProps = {
  selected: number;
  /** Once for each tap, key, action of a screen reader or release of the lens. */
  onSelect: (index: number) => void;
  /** Without padding. The tabs share the whole bar. */
  style?: StyleProp<ViewStyle>;
  /**
   * A Press for each tab with its role, its name and `flex: 1`, drawn as if it
   * was the selected one. The bar adds onPress and dims the others.
   */
  children: GlassTab[];
};

/**
 * Only Chromium bends what is behind an element. The others accept a `url()`
 * there, also in CSS.supports, and Firefox then draws no part of the filter. No
 * script can read the pixels behind an element, so nothing but the engine's
 * name tells. Chrome on iOS calls itself CriOS and is WebKit.
 */
const bends = canBlur && /Chrome\//.test(navigator.userAgent);

// How much veil a point needs, by its brightness in steps of a twentieth. Ink
// at three quarters then keeps a contrast of 4.5 on any content. A light veil
// raises the weighted sum of the encoded channels to 0.74. A dark one lowers
// the sum of their squares to 0.1, for which the brightness of a grey stands.
const steps = Array.from({ length: 21 }, (_, i) => i / 20);
const veil = (need: (brightness: number) => number) =>
  steps.map((y) => Math.max(0.42, need(y)).toFixed(3)).join(" ");

/** What differs between the two schemes. An alpha follows a color of the theme. */
const tones = {
  light: {
    veil: veil((y) => (0.74 - y) / Math.max(1 - y, 0.001)),
    // The most of it, where one veil has to do for any content
    plain: "bd",
    shadow: (blur: number, spread: number) =>
      `0 5px ${blur}px ${spread}px #0000001a, 0 0 4px #00000012`,
    edge: "url(/glass-light.svg) 31 fill",
    bed: "14",
    lens: "#ffffff99",
    /** The opacity of a tab that is not selected */
    quiet: 0.74,
  },
  dark: {
    veil: veil((y) => (y * y - 0.1) / Math.max(y * y - 0.0086, 0.001)),
    plain: "e8",
    shadow: (blur: number, spread: number) =>
      `0 4px ${blur}px ${spread}px #00000080`,
    edge: "url(/glass-dark.svg) 31 fill",
    bed: "24",
    lens: "#ffffff24",
    quiet: 0.76,
  },
};
const useTone = () => tones[useDark() ? "dark" : "light"];

/** What the glass lies on. A browser finds it by itself. */
export function GlassSource({ style, children }: GlassSourceProps) {
  return <View style={style}>{children}</View>;
}

/**
 * A piece of glass above moving content. For the bar of a phone and what floats
 * beside it, never for a list: each piece filters again whenever something
 * moves below it. No element around it may have an opacity, a filter or a
 * mask, or the glass sees nothing below that element.
 */
export function GlassPane({
  ref,
  id,
  kind,
  round = radius.pill,
  style,
  children,
}: GlassPaneProps & { ref?: RefObject<HTMLElement | null> }) {
  const { paper, stillGlass } = useColors();
  const tone = useTone();
  const solid = useSolidControls() ? paper : canBlur ? undefined : stillGlass;
  const local = useRef<HTMLElement>(null);
  const node = ref ?? local;
  const [[width, height], setSize] = useState([0, 0]);
  useLayoutEffect(() => {
    const measure = () => {
      const { offsetWidth, offsetHeight } = node.current!;
      setSize((now) =>
        now[0] === offsetWidth && now[1] === offsetHeight
          ? now
          : [offsetWidth, offsetHeight],
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node.current!);
    return () => observer.disconnect();
  }, [node]);
  useEffect(() => swell(node.current!), [node]);
  // The pictures are for round ends. A pane with corners keeps the plain form.
  const bent = bends && !solid && height > 0 && round * 2 >= height;
  // A new name for a new size, or Chromium could keep the old picture.
  const filter = ["glass", useId(), width, height]
    .join("-")
    .replace(/\W/g, "_");
  const bar = kind === "bar";
  const body = {
    borderRadius: round,
    boxShadow: bar ? tone.shadow(26, 12) : tone.shadow(17, 8),
    ...(solid
      ? { backgroundColor: solid }
      : bent
        ? { backdropFilter: `${frost} url(#${filter})` }
        : {
            backgroundColor: paper + tone.plain,
            backdropFilter: `${frost} saturate(1.35)`,
            WebkitBackdropFilter: `${frost} saturate(1.35)`,
          }),
  } as ViewStyle;
  return (
    <View
      ref={node as unknown as RefObject<ViewInstance | null>}
      testID={id}
      style={style}
    >
      {bent && (
        <Bend
          id={filter}
          width={width}
          height={height}
          depth={bar ? 1 : 0.85}
          veil={tone.veil}
        />
      )}
      <View aria-hidden pointerEvents="none" style={[styles.fill, body]} />
      <Edge round={round} />
      {children}
    </View>
  );
}

// Janus names the radius of the blur, 6 for a bar. CSS wants the deviation.
const frost = "blur(3.6px)";

/** The light on the rim: the picture of a disc, cut and stretched at its middle */
function Edge({ round }: { round: number }) {
  // Like a radius, the width shrinks by itself where it has no room.
  const edge = {
    borderStyle: "solid",
    borderImage: `${useTone().edge} / ${round}px`,
  } as ViewStyle;
  return <View aria-hidden pointerEvents="none" style={[styles.fill, edge]} />;
}

/**
 * Bend the content at the rim, make it vivid and lay the veil over it. The
 * pictures say for each point where its light comes from, red across and green
 * down. They have a height of 64 points and grow with the pane.
 */
function Bend(props: {
  id: string;
  width: number;
  height: number;
  /** The thickness of the slab compared to a bar */
  depth: number;
  veil: string;
}) {
  const { width, height } = props;
  const { paper } = useColors();
  const picture = (href: string, x: number, width: number) => (
    <feImage
      key={x}
      href={href}
      x={x}
      y={0}
      width={width}
      height={height}
      preserveAspectRatio="none"
      result={"at" + x}
    />
  );
  const parts = [
    picture("/glass-disc.svg", 0, Math.min(width, height)),
    ...(width > height
      ? [
          picture("/glass-disc.svg", width - height, height),
          picture("/glass-side.svg", height / 2, width - height),
        ]
      : []),
  ];
  return (
    <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
      <filter
        id={props.id}
        filterUnits="userSpaceOnUse"
        x={0}
        y={0}
        width={width}
        height={height}
        colorInterpolationFilters="sRGB"
      >
        <feColorMatrix type="saturate" values="1.35" result="vivid" />
        {/* Bends nothing until the pictures are there. */}
        <feFlood floodColor="#808000" result="flat" />
        {parts}
        <feMerge result="map">
          <feMergeNode in="flat" />
          {parts.map(({ key, props }) => (
            <feMergeNode key={key} in={props.result} />
          ))}
        </feMerge>
        <feDisplacementMap
          in="vivid"
          in2="map"
          scale={reach * props.depth}
          xChannelSelector="R"
          yChannelSelector="G"
          result="bent"
        />
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .2126 .7152 .0722 0 0" />
        <feComponentTransfer result="amount">
          <feFuncA type="table" tableValues={props.veil} />
        </feComponentTransfer>
        <feFlood floodColor={paper} />
        <feComposite operator="in" in2="amount" result="veil" />
        <feMerge>
          <feMergeNode in="bent" />
          <feMergeNode in="veil" />
        </feMerge>
      </filter>
    </svg>
  );
}
/** From one end of the scale of the pictures to the other, in pixels */
const reach = 52.7;

// Two springs of Janus as curves, which go on in the compositor while a new
// screen keeps the script busy: to answer a finger, with a damping of 0.75 and
// a stiffness of 700, and to travel, with 0.9 and 380. Each stays within three
// percent of its spring.
const answer = "240ms cubic-bezier(0.1, -0.17, 0.25, 1.36)";
const travel = "340ms cubic-bezier(0.23, 0.16, 0.2, 1.1)";

/** Glass gives way to a finger by three points on each side. */
function swell(node: HTMLElement) {
  const end = new AbortController();
  node.addEventListener(
    "pointerdown",
    () => {
      if (stands()) return;
      const { offsetWidth, offsetHeight, style } = node;
      style.transition = "transform " + answer;
      style.transform = `scale(${1 + 6 / offsetWidth}, ${1 + 6 / offsetHeight})`;
    },
    { signal: end.signal },
  );
  // A mouse can be released anywhere.
  for (const type of ["pointerup", "pointercancel"])
    window.addEventListener(type, () => (node.style.transform = ""), {
      signal: end.signal,
    });
  return () => end.abort();
}

/**
 * A bar of equal tabs with a bed under the selected one. A finger that stays or
 * slides holds a lens instead, which selects where it is lifted and gives up
 * well above or below the bar.
 */
export function GlassTabs({
  selected,
  onSelect,
  style,
  children,
}: GlassTabsProps) {
  const { ink } = useColors();
  const tone = useTone();
  const still = useReducedMotion();
  const bar = useRef<HTMLElement>(null);
  const count = children.length;
  const now = useRef({ selected, onSelect });
  const rest = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    now.current = { selected, onSelect };
  });
  useLayoutEffect(() => {
    const lens = follow(bar.current!, count, tone.quiet, now);
    rest.current = lens.rest;
    return lens.stop;
  }, [count, tone]);
  useLayoutEffect(() => rest.current!(), [selected, count, tone, still]);
  return (
    <GlassPane kind="bar" ref={bar} style={[style, styles.bar]}>
      <View
        aria-hidden
        pointerEvents="none"
        style={[styles.place, { width: `${100 / count}%` }]}
      >
        <View style={[styles.bed, { backgroundColor: ink + tone.bed }]} />
        <View
          style={[
            styles.lens,
            { backgroundColor: tone.lens, boxShadow: tone.shadow(13, 6) },
          ]}
        >
          <Edge round={radius.pill} />
        </View>
      </View>
      {children.map((tab, index) => {
        const content = tab.props.children;
        return cloneElement(tab, {
          key: index,
          onPress: () => onSelect(index),
          // The lens is the answer to a finger. A function keeps Press from
          // drawing its own.
          children: typeof content === "function" ? content : () => content,
        });
      })}
    </GlassPane>
  );
}

/** After this time or way a finger holds the lens, in milliseconds and points. */
const hold = 120;
const slop = 6;
/** So far above or below the bar it gives up. */
const escape = 56;

/**
 * Move the bed and the lens of a bar. A finger moves in every frame, so all of
 * this is written to the elements, and React sets none of the same properties.
 */
function follow(
  bar: HTMLElement,
  count: number,
  quiet: number,
  now: RefObject<Pick<GlassTabsProps, "selected" | "onSelect">>,
) {
  /** The finger that is down */
  let finger: { id: number; x: number; y: number } | undefined;
  let held = false;
  let away = false;
  let timer = 0;
  let frame = 0;
  let drawn = false;
  // In tabs from the first one: where the lens is, where the finger wants it,
  // how far it still has to catch up and its speed for each second.
  let at = 0;
  let aim = 0;
  let behind = 0;
  let speed = 0;
  /** From 0 for the bed to 1 for the lens */
  let size = 0;
  let before = 0;
  /** Until this moment a click belongs to the finger that was lifted. */
  let mute = 0;

  const elements = () => {
    const [place, ...tabs] = [...bar.children].slice(-1 - count);
    return [place, ...place.children, ...tabs] as HTMLElement[];
  };
  const nearest = () => Math.min(Math.max(Math.round(aim), 0), count - 1);
  function draw(moves: boolean) {
    const [place, bed, lens, ...tabs] = elements();
    const show = (node: HTMLElement, opacity: number, transform: string) => {
      node.style.transition = moves
        ? `transform ${travel}, opacity ${travel}`
        : "none";
      node.style.opacity = String(opacity);
      node.style.transform = transform;
    };
    const stretch = Math.min(Math.abs(speed) / 30, 0.18);
    show(place, 1, `translateX(${at * 100}%)`);
    show(bed, 1 - 0.8 * size, "none");
    // The lens grows out of the bed.
    const wide = (0.8 + 0.2 * size) * (1 + stretch);
    const high = (0.72 + 0.28 * size) * (1 - 0.7 * stretch);
    show(lens, Math.min(1.4 * size, 1), `scale(${wide}, ${high})`);
    const chosen = held ? nearest() : now.current.selected;
    tabs.forEach((tab, i) => {
      const zoom = 1 + 0.14 * size * Math.max(0, 1 - Math.abs(at - i));
      show(tab, i === chosen ? 1 : quiet, `scale(${zoom})`);
    });
  }
  function rest() {
    if (held) return;
    at = aim = now.current.selected;
    size = speed = 0;
    draw(drawn && !stands());
    drawn = true;
  }
  function step(time: number) {
    const past = Math.min(Math.max(time - before, 1), 50);
    before = time;
    const near = (rate: number) => Math.exp(-past / rate);
    behind = Math.abs(behind) < 0.002 ? 0 : behind * near(45);
    size = size > 0.995 ? 1 : 1 - (1 - size) * near(45);
    const pace = ((aim + behind - at) / past) * 1000;
    speed = pace + (speed - pace) * near(40);
    if (Math.abs(speed) < 0.05) speed = 0;
    at = aim + behind;
    draw(false);
    // A lens that stands still draws nothing.
    frame = behind || speed || size < 1 ? requestAnimationFrame(step) : 0;
  }
  function move(x: number, y: number) {
    const box = bar.getBoundingClientRect();
    const tab = ((x - box.left) / box.width) * count - 0.5;
    const gone = Math.max(box.top - y, y - box.bottom) > escape;
    aim = gone
      ? now.current.selected
      : Math.min(Math.max(tab, -0.12), count - 0.88);
    // The lens catches up once and is then where the finger is.
    if (gone !== away) behind = at - aim;
    away = gone;
    if (stands()) {
      at = aim;
      size = 1;
      draw(false);
    } else if (!frame) {
      before = performance.now();
      frame = requestAnimationFrame(step);
    }
  }
  function take() {
    clearTimeout(timer);
    if (!finger || held) return;
    held = true;
    away = false;
    // The bed can still be on its way.
    const box = bar.getBoundingClientRect();
    const from = elements()[0].getBoundingClientRect().left - box.left;
    at = (from / box.width) * count;
    bar.setPointerCapture(finger.id);
    move(finger.x, finger.y);
    behind = at - aim;
  }
  function lift(selects: boolean) {
    clearTimeout(timer);
    finger = undefined;
    if (!held) return;
    cancelAnimationFrame(frame);
    frame = 0;
    held = false;
    mute = performance.now() + 350;
    if (selects && !away) now.current.onSelect(nearest());
    // By then the new selection is known. Without one the bed goes back.
    requestAnimationFrame(rest);
  }

  const end = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ) =>
    bar.addEventListener(type, listener, { capture: true, signal: end.signal });
  on("pointerdown", (event) => {
    if (finger || !event.isPrimary || event.button) return;
    mute = 0;
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY };
    timer = window.setTimeout(take, hold);
  });
  on("pointermove", ({ pointerId, clientX: x, clientY: y }) => {
    if (pointerId !== finger?.id) return;
    if (!held && Math.hypot(x - finger.x, y - finger.y) < slop) return;
    finger = { id: pointerId, x, y };
    if (held) move(x, y);
    else take();
  });
  on("pointerup", ({ pointerId }) => pointerId === finger?.id && lift(true));
  on(
    "pointercancel",
    ({ pointerId }) => pointerId === finger?.id && lift(false),
  );
  // The lens has already done what the click of the same finger would do. The
  // click of a key counts no presses.
  on("click", (event) => {
    if (!event.detail || event.timeStamp >= mute) return;
    event.preventDefault();
    event.stopPropagation();
  });
  // A long press opens no menu, and a slide pulls no side panel in.
  on("contextmenu", (event) => finger && event.preventDefault());
  for (const type of ["touchmove", "mousemove"] as const)
    on(type, (event) => held && event.stopPropagation());
  return {
    rest,
    stop() {
      end.abort();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    },
  };
}

const styles = StyleSheet.create({
  fill: StyleSheet.absoluteFill,
  // A finger on the bar neither scrolls the page nor selects a text.
  bar: {
    flexDirection: "row",
    touchAction: "none",
    userSelect: "none",
  } as ViewStyle,
  place: { position: "absolute", left: 0, top: 0, bottom: 0 },
  bed: { position: "absolute", inset: 4, borderRadius: radius.pill },
  lens: { position: "absolute", inset: -7, borderRadius: radius.pill },
});
