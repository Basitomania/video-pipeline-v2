// The film played live from its timeline, with the same code that renders it. In a frame of its own: the shots settle
// their size (a film or a Short) once, as they load.
import { createElement, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { PlayerRef } from "@remotion/player";
import type { Timeline } from "@engine/types";

const q = new URLSearchParams(location.search), project = q.get("project") ?? "", tall = q.get("format") === "tall", tell = (m: object) => parent.postMessage({ from: "player", ...m }, location.origin);
window.remotion_inputProps = JSON.stringify({ project, ...(tall ? { format: "tall" } : {}) }); window.remotion_staticBase = "/media/public";
await import("@engine/size"); // reads the format now, before the player library changes how it can be read
const [{ Player }, { Documentary }] = await Promise.all([import("@remotion/player"), import("@engine/Documentary")]);

// The keys the Preview page listens for, also when the film itself was clicked.
addEventListener("keydown", (e) => { if (/^[nN<>]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); tell({ key: e.key }); } });

function Stage() {
  const ref = useRef<PlayerRef>(null), [tl, setTl] = useState<Timeline | null>(null), raw = useRef(""), [bad, setBad] = useState(""), first = useRef(Number(q.get("frame") ?? 0)), [rate, setRate] = useState(1), [part, setPart] = useState<{ in: number; out: number } | null>(null); // part: the one chapter it keeps to
  const load = async () => { try { const r = await fetch(`/media/public/${project}/timeline.json`, { cache: "no-store" }); if (!r.ok) throw new Error(); const t = await r.text(); if (t !== raw.current) { raw.current = t; first.current = ref.current?.getCurrentFrame() ?? first.current; setTl(JSON.parse(t)); } setBad(""); } catch { if (!raw.current) setBad("There is no preview yet"); } };
  useEffect(() => { void load(); const f = (e: MessageEvent) => { if (e.origin !== location.origin) return; const m = e.data; if (m?.to !== "player") return; const r = ref.current;
    if (m.do === "seek") { first.current = m.frame; r?.seekTo(m.frame); } else if (m.do === "toggle") r?.toggle(); else if (m.do === "pause") r?.pause(); else if (m.do === "speed") setRate(Math.min(4, Math.max(0.25, Number(m.rate) || 1))); else if (m.do === "part") setPart(m.out > m.in ? { in: m.in, out: m.out } : null); else if (m.do === "reload") void load(); }; addEventListener("message", f); return () => removeEventListener("message", f); }, []);
  useEffect(() => { const r = ref.current; if (!tl || !r) return; const on = (e: { detail: { frame: number } }) => tell({ frame: e.detail.frame }), play = () => tell({ playing: true }), stop = () => tell({ playing: false }), err = (e: { detail: { error: Error } }) => tell({ error: e.detail.error.message });
    r.addEventListener("frameupdate", on); r.addEventListener("play", play); r.addEventListener("pause", stop); r.addEventListener("error", err); r.seekTo(Math.min(first.current, tl.durationInFrames - 1)); tell({ ready: true, frame: first.current, frames: tl.durationInFrames, fps: tl.fps });
    return () => { r.removeEventListener("frameupdate", on); r.removeEventListener("play", play); r.removeEventListener("pause", stop); r.removeEventListener("error", err); }; }, [tl]);
  const end = tl ? tl.durationInFrames - 1 : 0, out = part ? Math.min(part.out, end) : end, from = part && part.in < out ? part.in : 0;
  useEffect(() => { const r = ref.current; if (!tl || !r) return; const at = r.getCurrentFrame(); if (at < from || at > out) { first.current = from; r.seekTo(from); } }, [tl, from, out]);
  if (bad || !tl) return <p style={{ color: "#a39d95", font: "14px system-ui", display: "grid", placeItems: "center", height: "100%", margin: 0 }}>{bad || "Loading the preview…"}</p>;
  return createElement(Player as any, { ref, component: Documentary, inputProps: { project, timeline: tl }, durationInFrames: tl.durationInFrames, fps: tl.fps, compositionWidth: tl.width, compositionHeight: tl.height, style: { width: "100%", height: "100%" }, playbackRate: rate, inFrame: from || null, outFrame: out < end ? out : null, clickToPlay: true, spaceKeyToPlayOrPause: true, numberOfSharedAudioTags: 2,
    errorFallback: ({ error }: { error: Error }) => <div style={{ color: "#f2948c", font: "28px system-ui", padding: 60 }}>This shot could not be drawn: {error.message}</div> });
}
createRoot(document.getElementById("root")!).render(<Stage />);
