import { cn } from "cn";
import { readPrompt } from "@/lib/lines";

// Long text that Claude was given or gave back, set out so it can be scanned: headings, points with the word they are about,
// and rows of data in the background.
const Bold = ({ text }: { text: string }) => <>{text.split(/\*\*([^*]+)\*\*/).map((t, i) => (i % 2 ? <b key={i} className="font-medium text-foreground">{t}</b> : t))}</>;
export function Prompt({ text }: { text: string }) {
  return <div className="max-w-[80ch] text-[13px] leading-relaxed text-body [overflow-wrap:anywhere]">{readPrompt(text).map((b, i) => {
    const words = <>{b.lead && <span className="font-medium text-foreground">{b.lead} </span>}<Bold text={b.text} /></>;
    return b.kind === "head" ? <p key={i} className="mt-4 mb-1 text-sm font-medium text-foreground first:mt-0">{b.text}</p>
      : b.kind === "item" ? <div key={i} style={{ marginLeft: `${Math.min(b.indent, 6)}ch` }} className="mt-1 grid grid-cols-[1.5rem_minmax(0,1fr)]"><span className="text-faint tabular-nums">{b.mark}</span><p>{words}</p></div>
      : <p key={i} style={{ marginLeft: `${Math.min(b.indent, 6)}ch` }} className={cn(b.kind === "data" ? "mt-1 font-mono text-xs text-muted-foreground" : "mt-2 first:mt-0")}>{b.kind !== "data" ? words : b.text.startsWith("|") ? b.text.split("|").map((c) => c.trim()).filter(Boolean).join(" · ") : b.text}</p>; })}</div>;
}

// Data as it was sent: the names of the fields and the brackets stay back, so what is in them is read.
const pretty = (t: string) => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return null; } };
export function Material({ text }: { text: string }) {
  const json = /^\s*[[{]/.test(text) ? pretty(text) : null; if (!json) return <Prompt text={text} />;
  return <div className="text-[13px] leading-relaxed text-body [overflow-wrap:anywhere]">{json.split("\n").map((l, i) => { const [, gap, key = "", rest] = /^(\s*)("(?:[^"\\]|\\.)*": )?(.*)$/.exec(l)!; return <div key={i} style={{ paddingLeft: `${gap.length / 2 + 1}rem`, textIndent: "-1rem" }}>{key && <span className="text-muted-foreground">{key}</span>}<span className={cn(/^[\s[\]{},]*$/.test(rest) && "text-faint")}>{rest}</span></div>; })}</div>;
}
