"use client";
/** Generated profile pictures for agents: head-and-shoulders portraits built from traits.
 *  Four packs share one set of traits: Studio (flat vector), Pixel (low-res, crisp), Line (ink on white)
 *  and Monogram (the initial on a tile). Everything is drawn locally from the traits; no images are fetched. */
import { useEffect, useState } from "react";

export type Pack = "studio" | "pixel" | "line" | "monogram";
export type Gender = "female" | "male";
export type Traits = {
  pack: Pack; gender: Gender; skin: number; hair: string; hairColor: number; eyes: Eyes; mouth: Mouth;
  facial: Facial; acc: Acc; top: Top; clothes: string; bg: number;
};
export type Eyes = "dot" | "smile" | "calm" | "wide";
export type Mouth = "smile" | "neutral" | "grin";
export type Facial = "none" | "stubble" | "beard" | "mustache";
export type Acc = "none" | "glasses" | "round" | "shades" | "headphones" | "earrings" | "beanie";
export type Top = "crew" | "collar" | "hoodie";

export const PACKS: { id: Pack; name: string; note: string }[] = [
  { id: "studio", name: "Studio", note: "Flat vector portraits" },
  { id: "pixel", name: "Pixel", note: "20×20 pixel art" },
  { id: "line", name: "Line", note: "Ink on white" },
  { id: "monogram", name: "Monogram", note: "The initial on a tile" },
];
export const SKINS = ["#F6D7C3", "#EBC0A0", "#D9A27E", "#B97F5C", "#8D5A3B", "#5E3B26"];
export const HAIR_COLORS = ["#2B2522", "#4A3426", "#7A5235", "#B88A56", "#D8C39A", "#9A9A9A", "#E8E4DE", "#7B3B2C", "#3F4A63"];
export const BGS = ["#EEF0FF", "#E7F0EA", "#F3EEE6", "#EDE9F5", "#E6EEF3", "#F4ECEC", "#ECEEF0", "#F1F0E4"];
export const CLOTHES = ["#4F46E5", "#334155", "#0F766E", "#9A3412", "#6D28D9", "#1E3A8A", "#3F3F46", "#A16207", "#9D174D", "#15803D"];
export const HAIR: Record<Gender, { id: string; name: string }[]> = {
  female: [{ id: "long", name: "Long" }, { id: "bob", name: "Bob" }, { id: "bun", name: "Bun" }, { id: "ponytail", name: "Ponytail" }, { id: "curls", name: "Curls" }, { id: "pixie", name: "Pixie" }],
  male: [{ id: "short", name: "Short" }, { id: "quiff", name: "Quiff" }, { id: "side", name: "Side part" }, { id: "curly", name: "Curly" }, { id: "buzz", name: "Buzz" }, { id: "bald", name: "Bald" }],
};
export const EYES: Eyes[] = ["dot", "smile", "calm", "wide"];
export const MOUTHS: Mouth[] = ["smile", "neutral", "grin"];
export const FACIAL: Facial[] = ["none", "stubble", "beard", "mustache"];
export const ACCS: Record<Gender, Acc[]> = {
  female: ["none", "glasses", "round", "shades", "headphones", "earrings", "beanie"],
  male: ["none", "glasses", "round", "shades", "headphones", "beanie"],
};
export const TOPS: Top[] = ["crew", "collar", "hoodie"];

/** Small deterministic PRNG so the same seed always gives the same portrait. */
export function rng(seed: string | number) {
  let h = typeof seed === "number" ? seed >>> 0 : 2166136261;
  if (typeof seed === "string") for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

export function randomTraits(r: () => number, gender: Gender, pack: Pack = "studio", clothes?: string): Traits {
  return {
    pack, gender, skin: Math.floor(r() * SKINS.length), hair: pick(r, HAIR[gender]).id, hairColor: Math.floor(r() * HAIR_COLORS.length),
    eyes: pick(r, EYES), mouth: pick(r, MOUTHS),
    facial: gender === "male" ? pick(r, ["none", "none", "stubble", "beard", "mustache"] as Facial[]) : "none",
    acc: r() < .45 ? "none" : pick(r, ACCS[gender]), top: pick(r, TOPS), clothes: clothes ?? pick(r, CLOTHES), bg: Math.floor(r() * BGS.length),
  };
}
/** The portrait an agent gets before anyone customises it. Same id, same face. */
export const defaultTraits = (id: string, color: string): Traits => {
  const r = rng(`vpie:${id}`);
  return randomTraits(r, r() < .5 ? "female" : "male", "studio", color);
};
/** A pack: `n` portraits of one gender in one style, from a seed you can reroll. */
export const makePack = (seed: number, gender: Gender, pack: Pack, n = 12) => {
  const r = rng(seed);
  return Array.from({ length: n }, () => randomTraits(r, gender, pack));
};

/** Repair traits from storage or an older version so rendering never breaks. */
export function normalize(t: Partial<Traits> | null | undefined, fallback: Traits): Traits {
  if (!t || typeof t !== "object") return fallback;
  const g: Gender = t.gender === "male" || t.gender === "female" ? t.gender : fallback.gender;
  const inRange = (n: unknown, len: number, d: number) => (typeof n === "number" && n >= 0 && n < len ? Math.floor(n) : d);
  return {
    pack: PACKS.some((p) => p.id === t.pack) ? t.pack! : fallback.pack, gender: g,
    skin: inRange(t.skin, SKINS.length, fallback.skin), hairColor: inRange(t.hairColor, HAIR_COLORS.length, fallback.hairColor), bg: inRange(t.bg, BGS.length, fallback.bg),
    hair: HAIR[g].some((h) => h.id === t.hair) ? t.hair! : HAIR[g][0].id,
    eyes: EYES.includes(t.eyes as Eyes) ? t.eyes! : fallback.eyes, mouth: MOUTHS.includes(t.mouth as Mouth) ? t.mouth! : fallback.mouth,
    facial: g === "male" && FACIAL.includes(t.facial as Facial) ? t.facial! : "none",
    acc: ACCS[g].includes(t.acc as Acc) ? t.acc! : "none", top: TOPS.includes(t.top as Top) ? t.top! : fallback.top,
    clothes: typeof t.clothes === "string" && /^#[0-9a-f]{6}$/i.test(t.clothes) ? t.clothes : fallback.clothes,
  };
}

/** Darken (amt < 0) or lighten a hex colour. */
function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, "0")).join("")}`;
}

/** The portrait as an SVG string (64×64 viewBox). Used for Studio and Line directly, and rasterised for Pixel. */
export function portraitSvg(t: Traits, initial = "?"): string {
  if (t.pack === "monogram")
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${t.clothes}"/>`
      + `<text x="32" y="33" text-anchor="middle" dominant-baseline="central" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="650" fill="#fff">${initial.replace(/[<&>"]/g, "")}</text></svg>`;
  const line = t.pack === "line", ink = "#27272A";
  const skin = line ? "#FFFFFF" : SKINS[t.skin], skinD = line ? "#FFFFFF" : shade(SKINS[t.skin], -.12);
  const hair = line ? ink : HAIR_COLORS[t.hairColor], hairD = shade(HAIR_COLORS[t.hairColor], -.25);
  const cloth = line ? "#FFFFFF" : t.clothes, clothD = line ? ink : shade(t.clothes, -.22);
  const bg = line ? "#FAFAFA" : BGS[t.bg];
  const st = line ? ` stroke="${ink}" stroke-width="1.2" stroke-linejoin="round"` : "";
  const featureInk = "#1F1B18", brow = line ? ink : shade(HAIR_COLORS[t.hairColor], -.35);
  const o: string[] = [`<rect width="64" height="64" fill="${bg}"/>`];

  // hair behind the head
  const back: Record<string, string> = {
    long: `<path d="M19 26C19 12 45 12 45 26L46.5 53C40 56 24 56 17.5 53Z" fill="${hair}"${st}/>`,
    bob: `<path d="M19.5 26C19.5 12 44.5 12 44.5 26L45.5 41C41 44 23 44 18.5 41Z" fill="${hair}"${st}/>`,
    ponytail: `<path d="M41 21C53 22 54 40 46.5 50C47 39 45 31 41.5 28Z" fill="${hair}"${st}/>`,
    curls: [[-150, 20], [-120, 19], [-90, 18], [-60, 19], [-30, 20], [0, 21], [30, 22], [150, 21], [180, 21], [60, 21], [120, 21]]
      .map(([a]) => { const r = (a * Math.PI) / 180; return `<circle cx="${(32 + Math.cos(r) * 13.5).toFixed(1)}" cy="${(29 + Math.sin(r) * 14).toFixed(1)}" r="5" fill="${hair}"${st}/>`; }).join("")
      + `<path d="M19 30L18 47C24 50 40 50 46 47L45 30Z" fill="${hair}"/>`,
    bun: `<circle cx="32" cy="13" r="5.8" fill="${hair}"${st}/>`,
  };
  if (back[t.hair]) o.push(back[t.hair]);
  if (t.top === "hoodie") o.push(`<path d="M17 52C19 43 45 43 47 52L47 64H17Z" fill="${clothD}"${st}/>`);
  // shoulders, neck, ears, head
  o.push(`<path d="M6 64C7 52 18 46 32 46C46 46 57 52 58 64Z" fill="${cloth}"${st}/>`);
  o.push(`<path d="M27 36H37V46.5C35 48 29 48 27 46.5Z" fill="${skinD}"${st}/>`);
  if (t.acc === "headphones") o.push(`<path d="M19.2 31C19 12.5 45 12.5 44.8 31" fill="none" stroke="${line ? ink : "#3F3F46"}" stroke-width="2.4"/>`);
  o.push(`<ellipse cx="21.4" cy="30.5" rx="2.3" ry="3.1" fill="${skinD}"${st}/><ellipse cx="42.6" cy="30.5" rx="2.3" ry="3.1" fill="${skinD}"${st}/>`);
  o.push(`<ellipse cx="32" cy="29" rx="10.6" ry="12.6" fill="${skin}"${st}/>`);
  // clothes details
  if (t.top === "crew") o.push(`<path d="M26.5 46.3Q32 51 37.5 46.3" fill="none" stroke="${clothD}" stroke-width="1.3"/>`);
  if (t.top === "collar") o.push(`<path d="M25.5 46L32 53.5L28.6 45.6ZM38.5 46L32 53.5L35.4 45.6Z" fill="#FFFFFF" opacity=".9"${line ? st : ""}/>`);
  if (t.top === "hoodie") o.push(`<path d="M29.5 48.5V56M34.5 48.5V56" stroke="${line ? ink : "#FFFFFF"}" stroke-width="1" opacity=".85"/>`);
  // facial hair under the features
  if (t.facial === "stubble") o.push(`<path d="M22.6 32C23 42 28 43.6 32 43.6S41 42 41.4 32C40 38 37 40.2 32 40.2S24 38 22.6 32Z" fill="${hair}" opacity=".28"/>`);
  if (t.facial === "beard") o.push(`<path d="M21.6 29.5C21.4 44 27 46.4 32 46.4S42.6 44 42.4 29.5C41 37 38 39.6 32 39.6S23 37 21.6 29.5Z" fill="${hair}"${st}/>`);
  // eyes, brows, nose, mouth
  const ex = [28, 36], ey = 30;
  if (t.eyes === "dot") o.push(ex.map((x) => `<circle cx="${x}" cy="${ey}" r="1.3" fill="${featureInk}"/>`).join(""));
  if (t.eyes === "wide") o.push(ex.map((x) => `<circle cx="${x}" cy="${ey}" r="1.7" fill="${featureInk}"/><circle cx="${x + .55}" cy="${ey - .55}" r=".5" fill="#fff"/>`).join(""));
  if (t.eyes === "smile") o.push(ex.map((x) => `<path d="M${x - 1.6} ${ey + .5}Q${x} ${ey - 1.3} ${x + 1.6} ${ey + .5}" fill="none" stroke="${featureInk}" stroke-width="1.1" stroke-linecap="round"/>`).join(""));
  if (t.eyes === "calm") o.push(ex.map((x) => `<path d="M${x - 1.6} ${ey}H${x + 1.6}" stroke="${featureInk}" stroke-width="1.1" stroke-linecap="round"/>`).join(""));
  o.push(`<path d="M25.8 26.4L29.9 25.9M34.1 25.9L38.2 26.4" stroke="${brow}" stroke-width="1.15" stroke-linecap="round"/>`);
  o.push(`<path d="M32.2 31.2L31.3 34.2L32.7 34.4" fill="none" stroke="${line ? ink : shade(SKINS[t.skin], -.28)}" stroke-width=".9" stroke-linecap="round" stroke-linejoin="round"/>`);
  if (!line && t.facial !== "beard") o.push(`<circle cx="25.6" cy="34.2" r="1.9" fill="#E0708A" opacity=".13"/><circle cx="38.4" cy="34.2" r="1.9" fill="#E0708A" opacity=".13"/>`);
  const lip = t.facial === "beard" ? "#F4E9E4" : line ? ink : shade(SKINS[t.skin], -.4);
  if (t.mouth === "smile") o.push(`<path d="M29.4 36.4Q32 38.6 34.6 36.4" fill="none" stroke="${lip}" stroke-width="1.15" stroke-linecap="round"/>`);
  if (t.mouth === "neutral") o.push(`<path d="M29.8 37H34.2" stroke="${lip}" stroke-width="1.15" stroke-linecap="round"/>`);
  if (t.mouth === "grin") o.push(`<path d="M29 36Q32 40 35 36Z" fill="#FFFFFF" stroke="${lip}" stroke-width="1" stroke-linejoin="round"/>`);
  if (t.facial === "mustache") o.push(`<path d="M28.6 35.6Q32 33.6 35.4 35.6Q32 35.1 28.6 35.6Z" fill="${hair}" stroke="${hair}" stroke-width=".8" stroke-linejoin="round"/>`);
  // hair in front
  const front: Record<string, string> = {
    short: `<path d="M21.1 27.5C20 14 44 14 42.9 27.5C41 21.5 36 19.2 32 19.2S23 21.5 21.1 27.5Z" fill="${hair}"${st}/>`,
    quiff: `<path d="M21.1 27.5C20 15.5 29 10.6 37.5 12.6C44 14.4 45 21.5 42.9 27.5C41.2 21 36.4 18.4 31.2 19.2C26.6 20 23.3 22.3 21.1 27.5Z" fill="${hair}"${st}/>`,
    side: `<path d="M21 28.5C19 15 42 12 44 26.5C40.5 20.5 30 21.3 24.3 20.3C23.2 23 22.2 25.4 21 28.5Z" fill="${hair}"${st}/>`,
    curly: [22, 26, 30, 34, 38, 42].map((x, i) => `<circle cx="${x}" cy="${19 + (i % 2) * 1.6 - (i > 0 && i < 5 ? 1.5 : 0)}" r="4.2" fill="${hair}"${st}/>`).join("")
      + `<path d="M21 26C20.5 20 43.5 20 43 26C40 22 24 22 21 26Z" fill="${hair}"/>`,
    buzz: `<path d="M21.4 26.5C20.6 14.5 43.4 14.5 42.6 26.5C40.4 21.4 35.5 19.6 32 19.6S23.6 21.4 21.4 26.5Z" fill="${hair}" opacity=".55"/>`,
    long: `<path d="M21 29C20 15 44 15 43 29C40.5 22 36.5 19.5 30 20.6C26 21.4 23 24 21 29Z" fill="${hair}"${st}/>`,
    bob: `<path d="M21 28C21 15 43 15 43 28C41 23 37 21.5 32 21.5S23 23 21 28Z" fill="${hair}"${st}/>`,
    bun: `<path d="M21.2 27C20.4 15 43.6 15 42.8 27C40.6 21.6 36 19.6 32 19.6S23.4 21.6 21.2 27Z" fill="${hair}"${st}/>`,
    ponytail: `<path d="M21.2 27C20.4 15 43.6 15 42.8 27C40.6 21.6 36 19.6 32 19.6S23.4 21.6 21.2 27Z" fill="${hair}"${st}/>`,
    curls: [22.5, 27, 32, 37, 41.5].map((x, i) => `<circle cx="${x}" cy="${i === 0 || i === 4 ? 21.5 : 18.6}" r="4.3" fill="${hair}"${st}/>`).join(""),
    pixie: `<path d="M21 28.5C19.6 14.5 43 13.2 43.6 26C41 20.6 34 21 27 21.4C25 23.5 22.8 25.6 21 28.5Z" fill="${hair}"${st}/><path d="M42.6 25L43.6 31L41.8 27.6Z" fill="${hair}"/>`,
    bald: "",
  };
  o.push(front[t.hair] ?? "");
  if (t.hair !== "bald" && !line) o.push(`<path d="M27 19.8Q32 18.4 37 19.8" fill="none" stroke="${hairD}" stroke-width=".7" opacity=".55"/>`);
  // accessories on top
  const frame = line ? ink : "#27272A";
  if (t.acc === "glasses") o.push(`<rect x="24.6" y="27.5" width="6.8" height="5.2" rx="1.6" fill="#fff" fill-opacity=".18" stroke="${frame}" stroke-width="1"/><rect x="32.6" y="27.5" width="6.8" height="5.2" rx="1.6" fill="#fff" fill-opacity=".18" stroke="${frame}" stroke-width="1"/><path d="M31.4 29.6H32.6" stroke="${frame}" stroke-width="1"/>`);
  if (t.acc === "round") o.push(`<circle cx="28" cy="30.1" r="3.2" fill="#fff" fill-opacity=".15" stroke="${frame}" stroke-width="1"/><circle cx="36" cy="30.1" r="3.2" fill="#fff" fill-opacity=".15" stroke="${frame}" stroke-width="1"/><path d="M31.2 29.7Q32 29.1 32.8 29.7" fill="none" stroke="${frame}" stroke-width="1"/>`);
  if (t.acc === "shades") o.push(`<path d="M24.2 27.6H31.4V30.4C31.4 32.4 30 33 28 33S24.2 32.4 24.2 30.4ZM32.6 27.6H39.8V30.4C39.8 32.4 38.4 33 36.4 33S32.6 32.4 32.6 30.4Z" fill="${frame}"/><path d="M31.4 28.4H32.6" stroke="${frame}" stroke-width="1"/>`);
  if (t.acc === "headphones") o.push(`<rect x="17.4" y="26" width="4.6" height="8.6" rx="2.2" fill="${line ? "#fff" : "#52525B"}"${line ? st : ""}/><rect x="42" y="26" width="4.6" height="8.6" rx="2.2" fill="${line ? "#fff" : "#52525B"}"${line ? st : ""}/>`);
  if (t.acc === "earrings") o.push(`<circle cx="21.4" cy="34.8" r="1.25" fill="#C99A2E"/><circle cx="42.6" cy="34.8" r="1.25" fill="#C99A2E"/>`);
  if (t.acc === "beanie") { const b = line ? "#fff" : shade(t.clothes, .35); o.push(`<path d="M20.6 25C20.2 11.2 43.8 11.2 43.4 25Z" fill="${b}"${st}/><rect x="19.6" y="22.4" width="24.8" height="4.4" rx="2.1" fill="${line ? "#fff" : shade(t.clothes, .15)}"${st}/>`); }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${o.join("")}</svg>`;
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Pixel pack: draw the portrait into a 20×20 canvas without smoothing, then show it scaled up with hard edges. */
const pixelCache = new Map<string, string>();
function usePixel(svg: string, on: boolean) {
  const [url, setUrl] = useState(() => (on ? pixelCache.get(svg) ?? null : null));
  useEffect(() => {
    if (!on) return;
    const hit = pixelCache.get(svg); if (hit) { setUrl(hit); return; }
    const img = new Image(); let live = true;
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 20;
      const g = c.getContext("2d"); if (!g) return;
      g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 20, 20);
      const d = g.getImageData(0, 0, 20, 20);   // posterize the edges so it reads as pixel art, not a blur
      for (let i = 0; i < d.data.length; i += 4) for (let k = 0; k < 3; k++) d.data[i + k] = Math.round(d.data[i + k] / 24) * 24;
      g.putImageData(d, 0, 0);
      const u = c.toDataURL(); pixelCache.set(svg, u); if (live) setUrl(u);
    };
    img.src = svgUrl(svg.replace("<svg ", `<svg shape-rendering="crispEdges" width="20" height="20" `));
    return () => { live = false; };
  }, [svg, on]);
  return url;
}

/** Draws a portrait at whatever size its box is. */
export function Portrait({ traits, initial, className, title }: { traits: Traits; initial?: string; className?: string; title?: string }) {
  const svg = portraitSvg(traits, initial);
  const px = usePixel(svg, traits.pack === "pixel");
  const src = traits.pack === "pixel" ? px ?? svgUrl(svg) : svgUrl(svg);
  return <img className={`pfp ${traits.pack === "pixel" ? "pix" : ""} ${className ?? ""}`} src={src} alt={title ?? ""} title={title} draggable={false} />;
}
