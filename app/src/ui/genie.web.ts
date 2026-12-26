import type { Genie, Parts } from "./genie";
import { flight, stands } from "./motion";

type Box = { x: number; y: number; w: number; h: number };

// What was pressed, as long as the page answers that press. Whatever opens
// later, for example after a request, comes from nowhere.
type Source = { node: HTMLElement; at?: [x: number, y: number] };
let pressed: Source | undefined;
const targets = "a, button, [role=button], [role=link], [tabindex]";
function press(event: MouseEvent | KeyboardEvent) {
  const node = (event.target as Element).closest?.<HTMLElement>(targets);
  if (!node) return;
  pressed = { node };
  // A key has no place of its own.
  if ("clientX" in event && event.detail) {
    const { x, y } = node.getBoundingClientRect();
    pressed.at = [event.clientX - x, event.clientY - y];
  }
  setTimeout(() => (pressed = undefined));
}
window.addEventListener("click", press, true);
window.addEventListener("keydown", press, true);

/** The part of a row or a card around the press, if it is on the screen. */
function origin({ node, at }: Source, layer: Element): Box | undefined {
  const { testid } = node.dataset;
  // The list can have drawn its row again meanwhile.
  const now =
    node.isConnected || !testid
      ? node
      : [
          ...document.querySelectorAll(`[data-testid="${CSS.escape(testid)}"]`),
        ].find((other) => !layer.contains(other));
  if (!now?.checkVisibility()) return;
  const r = now.getBoundingClientRect();
  const w = Math.min(r.width, 150);
  const h = Math.min(r.height, 56);
  const [x, y] = at ?? [r.width * 0.3, r.height / 2];
  const box = {
    x: Math.max(r.x, Math.min(r.right - w, r.x + x - w / 2)),
    y: Math.max(r.y, Math.min(r.bottom - h, r.y + y - h / 2)),
    w,
    h,
  };
  const [cx, cy] = [box.x + w / 2, box.y + h / 2];
  const holds = (e: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }) => cx >= e.left && cx <= e.right && cy >= e.top && cy <= e.bottom;
  if (!holds({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }))
    return;
  // A list hides the rows beyond its edges.
  for (let n = now.parentElement; n; n = n.parentElement)
    if (
      getComputedStyle(n).overflow !== "visible" &&
      !holds(n.getBoundingClientRect())
    )
      return;
  return box;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where a line across the sheet is, and between which two points it extends. */
type Line = [at: number, from: number, to: number];
/**
 * The matrix that puts a strip of this size between two lines. One is longer
 * than the other, so it lies as if it were turned away from the reader.
 */
function between(w: number, h: number, across: boolean, a: Line, b: Line) {
  const wide = a[2] - a[1];
  const far = wide / (b[2] - b[1]);
  const long = across ? w : h;
  const [on, aside, depth, size, x, y] = [
    (far * b[0] - a[0]) / long,
    (far * b[1] - a[1]) / long,
    (far - 1) / long,
    wide / (across ? h : w),
    across ? a[0] : a[1],
    across ? a[1] : a[0],
  ].map((n) => Math.round(n * 1e6) / 1e6);
  return across
    ? `matrix3d(${on},${aside},0,${depth},0,${size},0,0,0,0,1,0,${x},${y},0,1)`
    : `matrix3d(${size},0,0,0,${aside},${on},0,${depth},0,0,1,0,${x},${y},0,1)`;
}

/** How far behind the near end the far end of the sheet is. */
const LAG = 0.62;
/**
 * The sheet on its way: the line at the fraction `v` of its length. `t` is 0 at
 * the source and 1 in place. The end near the source goes last on the way out.
 */
function outline(from: Box, to: Box) {
  const dx = from.x + from.w / 2 - (to.x + to.w / 2);
  const dy = from.y + from.h / 2 - (to.y + to.h / 2);
  const across =
    Math.abs(dx) / to.w > Math.abs(dy) / to.h && Math.abs(dx) > to.w / 2;
  const turned = across ? dx > 0 : dy > 0;
  const along = ({ x, y, w, h }: Box) => (across ? [x, w, y, h] : [y, h, x, w]);
  const [a, long, b, wide] = along(from);
  const [a1, long1, b1, wide1] = along(to);
  const line = (v: number, t: number): Line => {
    const lead = turned ? v : 1 - v;
    const q = smooth(clamp(t * (1 + LAG) - LAG * lead));
    const width = smooth(clamp(q * 1.08));
    return [
      lerp(a + v * long, a1 + v * long1, q),
      lerp(b, b1, width),
      lerp(b + wide, b1 + wide1, width),
    ];
  };
  return { across, line };
}

/** How open the sheet is at a part of the time, and the reverse of the first. */
const opened = (raw: number) => 1 - (1 - raw) ** 1.7;
const closed = (raw: number) => 1 - raw ** 1.35;
const reached = (t: number) => 1 - (1 - t) ** (1 / 1.7);

const px = (n: number) => n + "px";
function part(style: Partial<CSSStyleDeclaration>) {
  const node = document.createElement("div");
  Object.assign(node.style, { position: "absolute", ...style });
  return node;
}

const STRIPS = 40;
/** They overlap a little, so that nothing shines through between them. */
const SEAM = 0.6;
/** Lengths of the lines of text in percent. Nothing is a wider gap. */
const LINES = [52, 78, 71, 34, 0, 80, 66, 75, 48, 0, 73, 82, 39];
/**
 * The sheet as it looks from afar: paper, the text of its heading and grey
 * lines. It comes as strips, each with all that it shows.
 */
function strips(parts: Parts, to: Box, across: boolean) {
  const [sheet, heading] = [parts.sheet, parts.heading].map(
    ({ current }) => current as unknown as HTMLElement,
  );
  const look = getComputedStyle(sheet);
  const { x, y } = sheet.getBoundingClientRect();
  const paper = part({
    left: "0",
    top: "0",
    width: px(to.w),
    height: px(to.h),
    boxSizing: "border-box",
    overflow: "hidden",
    background: look.backgroundColor,
    border: "1px solid " + look.borderTopColor,
    borderRadius: look.borderTopLeftRadius,
  });
  const names: { node: Node; top: number; bottom: number }[] = [];
  // react-native-web marks each text like this.
  for (const text of heading.querySelectorAll<HTMLElement>("[dir=auto]")) {
    const r = text.getBoundingClientRect();
    const node = text.cloneNode() as HTMLElement;
    node.textContent = text.textContent;
    for (const { name } of [...node.attributes])
      if (name !== "class" && name !== "style") node.removeAttribute(name);
    const [left, top] = [r.x - x - 1, r.y - y - 1];
    const width = px(Math.ceil(r.width) + 1);
    const place = { left: px(left), top: px(top), width, margin: "0" };
    Object.assign(node.style, { position: "absolute", ...place });
    names.push({ node, top, bottom: top + r.height });
  }
  // One path for all lines, because each strip has a copy of them.
  let d = "";
  const first = heading.offsetHeight + 20;
  for (let i = 0; first + i * 26 < to.h - 35; i++) {
    const width = LINES[i % LINES.length];
    if (width) d += `M34 ${first + i * 26}h${(width / 100) * to.w - 11}`;
  }
  const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  lines.style.position = "absolute";
  const path = document.createElementNS(lines.namespaceURI!, "path");
  for (const [node, name, value] of [
    [lines, "width", to.w],
    [lines, "height", to.h],
    [path, "d", d],
    [path, "stroke", look.borderTopColor],
    [path, "stroke-width", 11],
    [path, "stroke-linecap", "round"],
  ] as const)
    node.setAttribute(name, String(value));
  lines.append(path);
  paper.append(lines);
  const size = (across ? to.w : to.h) / STRIPS;
  const [w, h] = across ? [size + SEAM, to.h] : [to.w, size + SEAM];
  return Array.from({ length: STRIPS }, (_, i) => {
    const node = part({
      left: "0",
      top: "0",
      width: px(w),
      height: px(h),
      overflow: "hidden",
      transformOrigin: "0 0",
      willChange: "transform",
    });
    const own = paper.cloneNode(true) as HTMLElement;
    own.style[across ? "left" : "top"] = px(-i * size);
    for (const { node, top, bottom } of names)
      if (across || (bottom > i * size && top < i * size + h))
        own.append(node.cloneNode(true));
    node.append(own);
    return { node, w, h };
  });
}

/**
 * Bends the strips between the two places. The compositor plays all of it by
 * itself, however busy the page is meanwhile. Between two different matrices a
 * browser would take both apart, and the strips would part from each other. So
 * each has a matrix for every eight milliseconds and jumps to the next one.
 */
function play(
  stage: HTMLElement,
  parts: Parts,
  from: Box,
  to: Box,
  opens: boolean,
) {
  const { across, line } = outline(from, to);
  const duration = opens ? flight.open : flight.close;
  const steps = Math.ceil(duration / 8);
  const times = Array.from({ length: steps + 1 }, (_, i) =>
    (opens ? opened : closed)(i / steps),
  );
  const timing = { duration, fill: "both" } as const;
  const lines = Array.from({ length: STRIPS + 1 }, (_, i) =>
    times.map((t) => line(i / STRIPS, t)),
  );
  const moves = strips(parts, to, across).map(({ node, w, h }, i) => {
    stage.append(node);
    const transform = lines[i].map((a, k) => {
      const [at, ...ends] = lines[i + 1][k];
      return between(w, h, across, a, [at + SEAM, ...ends]);
    });
    return node.animate({ transform, easing: "steps(1)" }, timing);
  });
  const fades = opens
    ? { opacity: [0, 1, 1], offset: [0, 0.1, 1] }
    : { opacity: [1, 1, 0], offset: [0, 0.86, 1] };
  return [stage.animate(fades, timing), ...moves];
}

type Flight = {
  layer: Element;
  /** What it comes from or goes to. */
  node: HTMLElement;
  /** How open the sheet is. */
  at(): number;
  /** Back to where it began. False if it has arrived. */
  turn(done: () => void): boolean;
  end(): void;
};
/** There is never more than one. */
let flying: Flight | undefined;

function fly(
  parts: Parts,
  source: Source,
  from: Box,
  opens: boolean,
  done: () => void,
) {
  const layer = parts.layer.current as unknown as HTMLElement;
  const sheet = parts.sheet.current as unknown as HTMLElement;
  const { x, y } = layer.getBoundingClientRect();
  const r = sheet.getBoundingClientRect();
  const to = { x: r.x - x, y: r.y - y, w: r.width, h: r.height };
  const stage = part({ inset: "0", pointerEvents: "none" });
  stage.ariaHidden = "true";
  stage.dataset.testid = "flight";
  const runs = play(
    stage,
    parts,
    { ...from, x: from.x - x, y: from.y - y },
    to,
    opens,
  );
  // The same row pressed again: it turns round.
  const before = flying?.node === source.node ? flying.at() : 0;
  flying?.end();
  if (opens) {
    if (before)
      for (const run of runs) run.currentTime = reached(before) * flight.open;
    // The sheet is there already but not visible. Nobody means to press in it.
    const cover = part({
      left: px(to.x),
      top: px(to.y),
      width: px(to.w),
      height: px(to.h),
      pointerEvents: "auto",
    });
    cover.onmousedown = (event) => event.preventDefault();
    stage.append(cover);
  }
  layer.append(stage);
  let arrives = opens;
  let over = false;
  const own: Flight = {
    layer,
    node: source.node,
    at: () =>
      (opens ? opened : closed)(
        Number(runs[0].currentTime) / (opens ? flight.open : flight.close),
      ),
    turn(next) {
      if (over) return false;
      done = next;
      arrives = false;
      // Before its first frame there is nothing to take back.
      if (!runs[0].currentTime) own.end();
      else for (const run of runs) run.reverse();
      return true;
    },
    end() {
      for (const run of runs) run.cancel();
      stage.remove();
      if (flying === own) flying = undefined;
      const early = !over;
      over = true;
      if (early) done();
    },
  };
  flying = own;
  runs[0].onfinish = () => {
    if (!arrives) return own.end();
    over = true;
    done();
    // The sheet itself is below it by now.
    runs[0].onfinish = null;
    const last = stage.animate(
      { opacity: [1, 0] },
      { duration: 90, fill: "both" },
    );
    last.onfinish = () => own.end();
    runs.push(last);
  };
}

export function genie(parts: Parts): Genie {
  let source: Source | undefined;
  function start(opens: boolean, done: () => void) {
    const layer = parts.layer.current as unknown as HTMLElement;
    if (!opens && flying?.layer === layer && flying.turn(done)) return true;
    const from = source && !stands() && origin(source, layer);
    if (from) fly(parts, source!, from, opens, done);
    else if (flying?.layer === layer) flying.end();
    return !!from;
  }
  return {
    open(done) {
      source = pressed;
      return start(true, done);
    },
    close: (done) => start(false, done),
  };
}
