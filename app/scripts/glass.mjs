// SPDX-License-Identifier: AGPL-3.0-only
// Draw the pictures of src/ui/Glass.web.tsx. The numbers and the path of the
// light are those of a bar in Janus. Copyright (C) 2026 Troy Mitchell, ported
// from GPL-3.0-only with the author's permission.
// The SVGs are committed. Run this again after a change and look at the glass.
// Usage: node app/scripts/glass.mjs
import { writeFileSync } from "node:fs";

// Each picture is a disc of this radius. The component cuts it in the middle.
const radius = 32;
/** The rounded edge of the slab and the thickness below it, in points */
const edge = 22;
const depth = 18;
const index = 1.5;

/** How far inside a ray meets the content that enters `inset` from the rim. */
function shift(inset) {
  const u = 1 - Math.min(inset / edge, 1);
  // A superellipse of the fourth order leaves the flat middle without a kink.
  const rest = Math.max(1 - u ** 4, 0.0001);
  const height = rest ** 0.25;
  const lean = (u ** 3 * height) / rest;
  const inside = lean / Math.hypot(1, lean) / index;
  const bent = inside / Math.sqrt(1 - inside * inside);
  return ((lean - bent) / (1 + lean * bent)) * (depth + edge * height);
}

const insets = [22, 20, 18, 16, 14, 12, 10, 8, 6, 5, 4, 3, 2, 1.5, 1, 0.5, 0.2];
/** Along the radius, and the shift there for each part of the radius */
const profile = [...insets, 0].map((inset) => {
  const at = 1 - inset / radius;
  return { at, bend: shift(inset) / at };
});
const most = Math.max(...profile.map(({ bend }) => bend));
console.log("reach in Glass.web.tsx:", (2 * most).toFixed(1));

const short = (value) => String(+value.toFixed(3));
const stops = (all) =>
  all
    .map(
      ([at, color, opacity]) =>
        `<stop offset="${short(at)}" stop-color="${color}"` +
        (opacity === undefined ? "/>" : ` stop-opacity="${short(opacity)}"/>`),
    )
    .join("");
function write(name, width, content) {
  const file = new URL(`../public/glass-${name}.svg`, import.meta.url);
  writeFileSync(
    file,
    `<!-- Written by app/scripts/glass.mjs. SPDX-License-Identifier: AGPL-3.0-only -->
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="64" viewBox="0 0 ${width} 64" preserveAspectRatio="none">
  ${content.join("\n  ")}
</svg>
`,
  );
}

// Red runs across and green down, and the middle of both bends nothing. Each
// grows with the way from the middle, so a flat color over them only has to
// leave as much as the profile needs.
const whole = "M0 0h64v64H0z";
write("disc", 64, [
  `<linearGradient id="x">${stops([
    [0, "#f00"],
    [1, "#000"],
  ])}</linearGradient>`,
  `<linearGradient id="y" x2="0" y2="1">${stops([
    [0, "#0f0"],
    [1, "#000"],
  ])}</linearGradient>`,
  `<radialGradient id="flat">${stops(
    profile.map(({ at, bend }) => [at, "#808000", 1 - bend / most]),
  )}</radialGradient>`,
  `<path fill="url(#x)" d="${whole}"/>`,
  `<path fill="url(#y)" d="${whole}" style="mix-blend-mode:screen"/>`,
  `<path fill="url(#flat)" d="${whole}"/>`,
]);
// The straight part between two halves of the disc
const half = profile.toReversed().map(({ at, bend }) => {
  const green = (bend / most) * at * 127.5;
  return [at, green];
});
const green = (value) => `rgb(128 ${Math.round(127.5 + value)} 0)`;
write("side", 1, [
  `<linearGradient id="y" x2="0" y2="1">${stops([
    ...half.map(([at, value]) => [(1 - at) / 2, green(value)]),
    ...half.toReversed().map(([at, value]) => [(1 + at) / 2, green(-value)]),
  ])}</linearGradient>`,
  '<path fill="url(#y)" d="M0 0h1v64H0z"/>',
]);

// The light falls from above, a little from the left. A gradient along its
// direction gives each point of a disc what depends on how far it faces it.
const angle = -0.55;
const along = [Math.sin(angle), -Math.cos(angle)].flatMap((way, i) => [
  `${"xy"[i]}1="${short(0.5 + way / 2)}"`,
  `${"xy"[i]}2="${short(0.5 - way / 2)}"`,
]);
const facings = [1, 0.9, 0.8, 0.65, 0.5, 0.3, 0, -0.3, -0.5, -0.65, -0.8, -0.9];
const inward = [0, 0.25, 0.5, 0.75, 1];
const place = (u) => 1 - (edge * (1 - u)) / radius;
for (const [name, width, strength, volume, shade] of [
  ["light", 1.2, 0.95, 0.05, 0.07],
  ["dark", 1, 0.62, 0.06, 0],
]) {
  const shine = (facing) =>
    strength *
    (0.18 + 0.82 * Math.abs(facing) ** 2.5 * (facing > 0 ? 1 : 0.62));
  const disc = '<circle cx="32" cy="32" r="32"';
  write(name, 64, [
    `<linearGradient id="shine" ${along.join(" ")}>${stops(
      [...facings, -1].map((f) => [(1 - f) / 2, "#fff", shine(f)]),
    )}</linearGradient>`,
    `<linearGradient id="volume" ${along.join(" ")}>${stops([
      [0, "#fff", volume],
      [0.5, "#fff", 0],
      [0.5, "#000", 0],
      [1, "#000", volume],
    ])}</linearGradient>`,
    `<radialGradient id="round">${stops(
      inward.map((u) => [place(u), "#fff", u * u]),
    )}</radialGradient>`,
    `<mask id="edge">${disc} fill="url(#round)"/></mask>`,
    `${disc} fill="url(#volume)" mask="url(#edge)"/>`,
    ...(shade
      ? [
          `<radialGradient id="shade">${stops(
            inward.map((u) => [place(u), "#000", shade * u ** 3]),
          )}</radialGradient>`,
          `${disc} fill="url(#shade)"/>`,
        ]
      : []),
    `<circle cx="32" cy="32" r="${32 - width / 2}" fill="none" stroke="url(#shine)" stroke-width="${width}"/>`,
  ]);
}
