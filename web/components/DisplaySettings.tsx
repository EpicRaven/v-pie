"use client";
import { useEffect, useState } from "react";
import { onDisplay, readDisplay, setDisplay, stepZoom, TEXT_SIZES, ZOOMS, type Display } from "@/lib/display";

/** Window zoom (everything) and text size (type only). Saved on this device. */
export function DisplaySettings() {
  const [d, setD] = useState<Display>({ zoom: 1, text: 1 });
  useEffect(() => { setD(readDisplay()); return onDisplay(setD); }, []);
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  const k = mac ? "⌘" : "Ctrl";
  return <div className="card pad disp">
    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
      <div><h3 style={{ margin: 0 }}>Display</h3>
        <div className="hint">Make the whole window bigger or smaller, or only the text. Saved on this device.</div></div>
      <button className="btn sm" disabled={d.zoom === 1 && d.text === 1} onClick={() => setDisplay({ zoom: 1, text: 1 })}>Reset</button>
    </div>
    <div className="disp-row"><span className="pe-lb">Zoom</span>
      <div className="row" style={{ gap: 8, flex: 1, minWidth: 0 }}>
        <button className="btn sm disp-step" aria-label="Zoom out" disabled={d.zoom <= ZOOMS[0]} onClick={() => stepZoom(-1)}>−</button>
        <input type="range" aria-label="Zoom" min={0} max={ZOOMS.length - 1} step={1} style={{ flex: 1, minWidth: 120 }}
          value={Math.max(0, ZOOMS.findIndex((z) => z >= d.zoom - 0.001))} onChange={(e) => setDisplay({ zoom: ZOOMS[Number(e.target.value)] })} />
        <button className="btn sm disp-step" aria-label="Zoom in" disabled={d.zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => stepZoom(1)}>+</button>
        <b className="disp-val">{Math.round(d.zoom * 100)}%</b>
      </div></div>
    <div className="disp-row"><span className="pe-lb">Text size</span>
      <div className="seg" role="radiogroup" aria-label="Text size">{TEXT_SIZES.map((t) => <button key={t.v} role="radio" aria-checked={d.text === t.v}
        className={d.text === t.v ? "on" : ""} onClick={() => setDisplay({ text: t.v })}><span style={{ fontSize: `${Math.round(11 * t.v)}px` }}>{t.name}</span></button>)}</div></div>
    <div className="disp-prev"><b>Preview</b> · Atlas broke this into 2 tasks and assigned the squad.</div>
    <div className="hint" style={{ marginTop: 8 }}>Shortcuts: <kbd>{k}</kbd> <kbd>+</kbd> zoom in · <kbd>{k}</kbd> <kbd>−</kbd> zoom out · <kbd>{k}</kbd> <kbd>0</kbd> reset · {k} + scroll wheel also zooms.</div>
  </div>;
}
