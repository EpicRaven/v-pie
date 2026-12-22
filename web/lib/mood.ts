import type { Mood, Persona } from "./store";

export const MOODS: { id: Mood; name: string; emoji: string; note: string }[] = [
  { id: "neutral", name: "Neutral", emoji: "🙂", note: "Plain and professional" },
  { id: "cheerful", name: "Cheerful", emoji: "😄", note: "Upbeat, celebrates progress" },
  { id: "calm", name: "Calm", emoji: "😌", note: "Reassuring, even when things break" },
  { id: "focused", name: "Focused", emoji: "🧐", note: "Brief and to the point" },
  { id: "playful", name: "Playful", emoji: "😜", note: "Witty, light humour" },
  { id: "dry", name: "Dry", emoji: "😏", note: "Understated" },
  { id: "warm", name: "Warm", emoji: "🤗", note: "Encouraging to teammates" },
];
export const SIGNATURES = ["✨", "🚀", "🎨", "🛠️", "🔍", "📝", "🧪", "⚡", "🌱", "🔥", "🎯", "🧠", "💡", "✅", "🎉", "🫡"];
export const REACTIONS = ["👍", "🎉", "❤️", "👀", "🔥", "😂", "🙏", "🚀"];

type State = "working" | "waiting" | "done" | "idle" | "failed" | "stopped" | "paused";
/** How an agent feels right now: its state, coloured by its mood. Null when it has no persona or emojis are off. */
export function feeling(state: State, p: Persona | undefined | null): string | null {
  if (!p || p.emoji === "off") return null;
  const m = p.mood;
  switch (state) {
    case "working": return m === "playful" ? "🤓" : m === "calm" ? "😌" : m === "cheerful" ? "😃" : "🤔";
    case "waiting": return "🙋";
    case "done": return p.signature || (m === "dry" ? "👌" : m === "cheerful" || m === "playful" ? "🥳" : "😊");
    case "stopped": return "✋";
    case "paused": return "⏸️";
    case "failed": return m === "calm" ? "😮‍💨" : m === "playful" ? "🙃" : "😣";
    default: return m === "focused" ? null : "💤";
  }
}
