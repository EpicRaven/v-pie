import { emit } from "./bus.js";
import { getSetting, setSetting } from "./settings.js";

/** Your profile, every portrait and the app theme. Purely cosmetic: nothing here reaches a model prompt. */
export interface Profile { name: string; title: string }
const SYSTEM = "_system";
const small = (v: unknown, max = 2048) => v !== null && typeof v === "object" && !Array.isArray(v) && JSON.stringify(v).length <= max;
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);

export function appearance() {
  return {
    profile: getSetting<Profile>("profile", { name: "You", title: "Owner" }),
    avatars: getSetting<Record<string, unknown>>("avatars", {}),
    theme: getSetting<Record<string, unknown> | null>("theme", null),
    themes: getSetting<Record<string, unknown>[]>("themes", []),
    personas: getSetting<Record<string, Persona>>("personas", {}),
  };
}
const changed = (what: string, id?: string) => emit(SYSTEM, "appearance.changed", "you", { what, ...(id ? { id } : {}) });

export function saveProfile(p: Partial<Profile>) {
  const cur = appearance().profile;
  const next = { name: clean(p.name ?? cur.name, 40) || "You", title: clean(p.title ?? cur.title, 60) };
  setSetting("profile", next); changed("profile");
  return next;
}
export function saveAvatar(id: string, traits: unknown) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error("bad id");
  if (!small(traits)) throw new Error("portrait too large or not an object");
  const all = appearance().avatars;
  setSetting("avatars", { ...all, [id]: traits }); changed("avatar", id);
}
export function resetAvatar(id: string) {
  const { [id]: _, ...rest } = appearance().avatars;
  setSetting("avatars", rest); changed("avatar", id);
}
export function saveTheme(theme: unknown) {
  if (theme !== null && !small(theme)) throw new Error("theme too large or not an object");
  setSetting("theme", theme); changed("theme");
}
/** Your own named themes (up to 24). Saving one with an existing name replaces it. */
export function saveCustomTheme(theme: unknown) {
  if (!small(theme)) throw new Error("theme too large or not an object");
  const name = clean((theme as { name?: unknown }).name, 40);
  if (!name) throw new Error("give the theme a name");
  const rest = appearance().themes.filter((t) => t.name !== name);
  if (rest.length >= 24) throw new Error("you can keep up to 24 themes; delete one first");
  setSetting("themes", [...rest, { ...(theme as object), name }]); changed("themes");
  return name;
}
export function deleteCustomTheme(name: string) {
  setSetting("themes", appearance().themes.filter((t) => t.name !== name)); changed("themes");
}

/** How an agent talks: its mood and how much it uses emojis. This one does reach the prompt (one short line). */
export type Mood = "neutral" | "cheerful" | "calm" | "focused" | "playful" | "dry" | "warm";
export interface Persona { mood: Mood; emoji: "off" | "some" | "lots"; signature?: string }
const MOODS: Record<Mood, string> = {
  neutral: "",
  cheerful: "upbeat and positive; celebrate progress",
  calm: "calm and reassuring, even when something breaks",
  focused: "brief and to the point",
  playful: "playful and witty, with light humour",
  dry: "dry and understated",
  warm: "warm and encouraging to teammates",
};
/** One emoji (or a short emoji sequence) — nothing that could smuggle in text. */
const isEmoji = (s: string) => s.length <= 16 && /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f\s]+$/u.test(s) && /\p{Extended_Pictographic}/u.test(s);
export function getPersona(id: string): Persona | null { return appearance().personas[id] ?? null; }
export function savePersona(id: string, p: Partial<Persona>) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error("bad id");
  const mood = (p.mood && p.mood in MOODS ? p.mood : "neutral") as Mood;
  const emoji = p.emoji === "off" || p.emoji === "lots" ? p.emoji : "some";
  const sig = String(p.signature ?? "").trim();
  if (sig && !isEmoji(sig)) throw new Error("the signature must be an emoji");
  const next: Persona = { mood, emoji, ...(sig ? { signature: sig } : {}) };
  setSetting("personas", { ...appearance().personas, [id]: next }); changed("persona", id);
  return next;
}
export function resetPersona(id: string) {
  const { [id]: _, ...rest } = appearance().personas;
  setSetting("personas", rest); changed("persona", id);
}
/** The line added to an agent's system prompt. Empty when you never set a persona (prompt and cache unchanged). */
export function personaLine(id: string): string {
  const p = getPersona(id); if (!p) return "";
  const parts: string[] = [];
  if (MOODS[p.mood]) parts.push(`Your personality in team posts: ${MOODS[p.mood]}.`);
  parts.push(p.emoji === "off" ? "Don't use emojis in posts."
    : p.emoji === "lots" ? "Use emojis freely in posts to show how you feel (a few per message)."
    : "You may use an emoji now and then in posts (at most one per message) to show how you feel.");
  if (p.signature && p.emoji !== "off") parts.push(`Your signature emoji is ${p.signature}; use it when you finish something.`);
  parts.push("Keep emojis and personality out of code, file contents, commands and tool inputs.");
  return parts.join(" ");
}

/** Emoji reactions on feed posts, by you or (automatically) by agents. */
export function reactionOk(emoji: string) { return isEmoji(emoji); }
