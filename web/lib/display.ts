/** Window zoom and text size. Kept on this device (localStorage), not on the server: a laptop and a big
 *  monitor usually want different sizes. Zoom scales everything; text size scales only the type. */
export interface Display { zoom: number; text: number }
export const ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
export const TEXT_SIZES: { v: number; name: string }[] = [
  { v: 0.9, name: "Small" }, { v: 1, name: "Default" }, { v: 1.1, name: "Large" }, { v: 1.25, name: "Larger" }, { v: 1.4, name: "Largest" }];
const KEY = "vpie.display", DEF: Display = { zoom: 1, text: 1 };
const clamp = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);

export function readDisplay(): Display {
  try { const x = JSON.parse(localStorage.getItem(KEY) ?? "{}"); return { zoom: clamp(x.zoom, .5, 2, 1), text: clamp(x.text, .8, 1.6, 1) }; }
  catch { return DEF; }
}
export function applyDisplay(d: Display) {
  const r = document.documentElement;
  r.style.setProperty("zoom", d.zoom === 1 ? "" : String(d.zoom));
  r.style.setProperty("--fs", String(d.text));
}
const subs = new Set<(d: Display) => void>();
export function setDisplay(p: Partial<Display>) {
  const d = { ...readDisplay(), ...p };
  d.zoom = clamp(Math.round(d.zoom * 100) / 100, .5, 2, 1); d.text = clamp(d.text, .8, 1.6, 1);
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {}
  applyDisplay(d); subs.forEach((f) => f(d));
  return d;
}
export const onDisplay = (f: (d: Display) => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** One step bigger (+1), smaller (-1) or back to 100% (0). Used by Ctrl +/−/0 and the desktop View menu. */
export function stepZoom(dir: 1 | -1 | 0) {
  if (dir === 0) return setDisplay({ zoom: 1 });
  const z = readDisplay().zoom;
  const next = dir > 0 ? (ZOOMS.find((x) => x > z + 0.001) ?? ZOOMS[ZOOMS.length - 1])
    : ([...ZOOMS].reverse().find((x) => x < z - 0.001) ?? ZOOMS[0]);
  return setDisplay({ zoom: next });
}
/** Apply the saved sizes and listen for Ctrl/⌘ + = − 0 (and Ctrl + wheel). Returns an unsubscribe. */
export function installDisplay(): () => void {
  applyDisplay(readDisplay());
  (window as any).__vpieZoom = stepZoom;
  const key = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === "=" || e.key === "+") { e.preventDefault(); stepZoom(1); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); stepZoom(-1); }
    else if (e.key === "0") { e.preventDefault(); stepZoom(0); }
  };
  const wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); stepZoom(e.deltaY < 0 ? 1 : -1); };
  window.addEventListener("keydown", key); window.addEventListener("wheel", wheel, { passive: false });
  return () => { window.removeEventListener("keydown", key); window.removeEventListener("wheel", wheel); };
}
