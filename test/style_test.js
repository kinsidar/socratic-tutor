// Check the page's colour tokens without a browser: the two dark-theme blocks agree, every light colour has a
// dark value, text and controls keep WCAG contrast in both themes, and nothing turns on smooth scrolling.
const fs = require("node:fs"), path = require("node:path");
const file = process.argv[2] || path.join(__dirname, "..", "index.html");
const html = fs.readFileSync(file, "utf8");
const failures = [];
const fail = message => failures.push(message);

const style = html.match(/<style>([\s\S]*?)<\/style>/);
if (!style) { console.error("FAILED: no <style> block in " + file); process.exit(1); }
const css = style[1].replace(/\/\*[\s\S]*?\*\//g, "");

// Each theme block as a map of declarations, with whitespace in values collapsed.
function block(name, re) {
  const m = css.match(re);
  const decls = new Map();
  if (!m) { fail("the " + name + " block is missing"); return decls; }
  for (const part of m[1].split(";")) {
    const i = part.indexOf(":");
    if (i > 0) decls.set(part.slice(0, i).trim(), part.slice(i + 1).trim().replace(/\s+/g, " "));
  }
  return decls;
}
const light = block("light :root", /:root\s*\{([^}]*)\}/);
const darkMedia = block("prefers-color-scheme: dark", /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}\s*\}/);
const darkAttr = block("[data-theme=\"dark\"]", /:root\[data-theme="dark"\]\s*\{([^}]*)\}/);

// (a) The device-preference dark theme and the chosen dark theme set the same tokens to the same values.
for (const k of new Set([...darkMedia.keys(), ...darkAttr.keys()])) {
  if (!darkMedia.has(k)) fail(k + " is set for [data-theme=\"dark\"] but not for prefers-color-scheme: dark");
  else if (!darkAttr.has(k)) fail(k + " is set for prefers-color-scheme: dark but not for [data-theme=\"dark\"]");
  else if (darkMedia.get(k) !== darkAttr.get(k)) fail(k + " differs between the dark blocks: " + darkMedia.get(k) + " and " + darkAttr.get(k));
}
if (light.get("color-scheme") !== "light") fail("the light :root does not set color-scheme: light");
if (darkMedia.get("color-scheme") !== "dark" || darkAttr.get("color-scheme") !== "dark") fail("a dark block does not set color-scheme: dark");

// (b) Colour tokens are #rrggbb, and every light colour is given again for dark.
function colours(name, decls) {
  const out = {};
  for (const [k, v] of decls) {
    if (!k.startsWith("--") || !/^#|^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i.test(v)) continue;
    if (/^#[0-9a-f]{6}$/i.test(v)) out[k.slice(2)] = v.toLowerCase();
    else fail(name + " " + k + " is " + v + "; colour tokens must be #rrggbb");
  }
  return out;
}
const themes = { light: colours("light", light), dark: colours("dark", darkMedia) };
colours("[data-theme=\"dark\"]", darkAttr);
for (const k of Object.keys(themes.light)) if (!(k in themes.dark)) fail("--" + k + " has a light value but no dark one");
for (const k of ["paper", "surface", "ink", "muted", "rule", "accent", "accent-soft", "on-accent", "good", "warn", "bad"]) {
  for (const t of ["light", "dark"]) if (!(k in themes[t])) fail("the " + t + " theme has no --" + k);
}

// (c) WCAG contrast. Text needs 4.5:1; field edges, focus rings and filled meter segments need 3:1.
const TEXT = 4.5, PART = 3;
const PAIRS = [
  ["ink", "paper", TEXT], ["ink", "surface", TEXT], ["muted", "paper", TEXT], ["muted", "surface", TEXT],
  ["accent", "surface", TEXT], ["accent", "paper", TEXT], ["on-accent", "accent", TEXT],
  ["good", "surface", TEXT], ["warn", "surface", TEXT], ["bad", "surface", TEXT],
  // Other places text sits: cards, code, bubbles, hovered controls, the focus row, the pressed tier, buttons, the mark.
  ["ink", "raised", TEXT], ["ink", "sunken", TEXT], ["ink", "fill", TEXT], ["ink", "fill-2", TEXT],
  ["ink", "accent-soft", TEXT], ["ink", "thumb", TEXT],
  ["ink-2", "paper", TEXT], ["ink-2", "surface", TEXT], ["ink-2", "raised", TEXT], ["ink-2", "fill", TEXT],
  ["muted", "raised", TEXT], ["muted", "sunken", TEXT], ["muted", "fill", TEXT], ["muted", "fill-2", TEXT],
  ["muted", "accent-soft", TEXT], ["accent", "raised", TEXT], ["accent", "accent-soft", TEXT],
  ["on-accent", "accent-hover", TEXT], ["on-accent", "bad", TEXT],
  ["good", "paper", TEXT], ["warn", "paper", TEXT], ["bad", "paper", TEXT],
  ["good", "accent-soft", TEXT], ["warn", "accent-soft", TEXT], ["bad", "accent-soft", TEXT],
  ["paper", "ink", TEXT],
  ["field", "surface", PART], ["field", "paper", PART], ["field", "raised", PART],
  // Field-tone rings also outline empty meter slots in the focus row, the chosen tier's thumb and a hovered topic's track.
  ["field", "accent-soft", PART], ["field", "fill", PART],
  ["accent", "fill", PART], ["accent", "fill-2", PART], ["accent", "seg-focus", PART], ["good", "fill-2", PART]
];
// Tinted labels (chips, the done pill, the connection error) sit on a wash of their own colour mixed into what is
// behind them, as color-mix(in srgb, colour N%, transparent) composites; [colour, share, backdrop].
const TINTED = [["good", 0.10, "surface"], ["bad", 0.06, "surface"], ["warn", 0.09, "fill"]];
for (const c of ["accent", "good", "warn", "bad"]) for (const bg of ["paper", "surface", "accent-soft"]) TINTED.push([c, 0.09, bg]);
function mixed(a, share, b) {
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const x = rgb(a), y = rgb(b);
  return "#" + x.map((v, i) => Math.round(v * share + y[i] * (1 - share)).toString(16).padStart(2, "0")).join("");
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
let checked = 0;
for (const t of ["light", "dark"]) {
  for (const [fg, bg, min] of PAIRS) {
    const a = themes[t][fg], b = themes[t][bg];
    if (!a || !b) { fail(t + ": cannot check --" + fg + " on --" + bg + " because a token is missing"); continue; }
    const ratio = contrast(a, b);
    checked++;
    if (ratio < min) fail(t + ": --" + fg + " " + a + " on --" + bg + " " + b + " is " + ratio.toFixed(2) + ":1, needs " + min + ":1");
  }
  for (const [c, share, bg] of TINTED) {
    const a = themes[t][c], b = themes[t][bg];
    if (!a || !b) { fail(t + ": cannot check --" + c + " on its tint over --" + bg + " because a token is missing"); continue; }
    const wash = mixed(a, share, b), ratio = contrast(a, wash);
    checked++;
    if (ratio < TEXT) fail(t + ": --" + c + " " + a + " on its " + share * 100 + "% tint over --" + bg + " (" + wash + ") is " + ratio.toFixed(2) + ":1, needs " + TEXT + ":1");
  }
}

// The page must not call a font service. The stacks already name a device font after Inter and Geist Mono.
if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(html)) fail("the page loads a font from Google");
if (/10\.5px|font-size:16\.5px/.test(html)) fail("a label or the phone question is still below the readable size");
if (/start-hold[^{]*\{[^}]*position\s*:\s*fixed/.test(css)) fail("the Start control is a fixed overlay");
if (/\.feedback[^{]*\{[^}]*font-size\s*:\s*12\.5px/.test(css)) fail("feedback is still 12.5px");

// (d) Smooth scrolling would animate the jump that puts each new question at the top of the thread.
if (/(^|[^\w-])scroll-behavior\s*:\s*smooth/i.test(html)) fail("scroll-behavior: smooth is set; the thread must jump, not glide");

if (failures.length) {
  failures.forEach(f => console.error("FAILED: " + f));
  process.exit(1);
}
console.log("all style checks passed; dark themes match on " + darkMedia.size + " declarations, " +
  Object.keys(themes.light).length + " colour tokens per theme, " + checked + " contrast pairs");
