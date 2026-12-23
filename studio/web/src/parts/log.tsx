import { cn } from "cn";
import type { Row, Tone } from "@/lib/lines";

// A tool's output, set out by what each line is (lib/lines.ts): the steps stand out, a warning or a fault more so, and
// tags, times and calls stay in the background. Nothing here changes a word the tools wrote, except that the same call
// several times in a row is one line with a count; copying the log gives the text as it was written.
const EDGE: Record<NonNullable<Tone>, string> = { fail: "border-fail bg-fail/12", warn: "border-warn bg-warn/8", ok: "border-ok/60" };
const WORD: Record<NonNullable<Tone>, string> = { fail: "text-fail", warn: "text-warn", ok: "text-ok" };

// The parts of a line worth picking out, in the order they are tried: a path, money, a shot, line, fact or note, a time
// in the film. None has a colour: colour is for results.
const PART = /(?<path>(?:\/Users\/|(?:\.\.\/)*(?:projects|out|remotion|tools|assets|studio)\/)[^\s'",)]+)|(?<money>~?\$\d[\d,]*(?:\.\d+)?)|(?<id>\b(?:C\d+-[SL]\d+[a-z]?|S\d+-L?\d+[a-z]?|S\d+|F\d+|N\d+)\b)|(?<clock>(?<![\w:.])\d{1,2}:\d{2}(?![\w:]))/g;
const STYLE: Record<string, string> = { path: "text-muted-foreground", money: "font-medium text-foreground", id: "font-medium text-foreground", clock: "text-muted-foreground" };

// Words marked where they stand: what you searched the log for, or what a piece of code looked for in a page.
export function Marked({ text, words }: { text: string; words: string[] }) {
  const w = words.filter(Boolean).sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); if (!w.length) return <>{text}</>;
  return <>{text.split(new RegExp(`(${w.join("|")})`, "gi")).map((t, i) => (i % 2 ? <mark key={i} className="rounded-sm bg-primary/25 text-foreground">{t}</mark> : t))}</>;
}
function Parts({ text, find }: { text: string; find: string }) {
  const out: React.ReactNode[] = [], words = [find]; let at = 0;
  for (const m of text.matchAll(PART)) {
    const kind = Object.entries(m.groups!).find(([, v]) => v)![0];
    out.push(<Marked key={`t${at}`} text={text.slice(at, m.index)} words={words} />, <span key={`p${m.index}`} className={STYLE[kind]}><Marked text={m[0]} words={words} /></span>); at = m.index! + m[0].length;
  }
  out.push(<Marked key="end" text={text.slice(at)} words={words} />); return <>{out}</>;
}

// A line that is too long goes on under its own words, not back at the edge: the tools line them up with spaces, which a
// narrow window cannot keep.
// The gap after a finding's word is the tools' own, so the words under each other start level; a wide one is made narrow.
const gap = (r: Row) => { const n = /^\s*/.exec(r.raw.slice(r.indent + r.lead.length))![0].length; return " ".repeat(n > 3 ? 2 : n); };
const hang = (n: number) => ({ paddingLeft: `calc(10px + ${Math.min(n, 6) + 2}ch)`, textIndent: "-2ch" });
export function LogLine({ row: r, find = "" }: { row: Row; find?: string }) {
  const plain = (t: string) => <Marked text={t} words={[find]} />, tag = r.tag && <span className="text-faint">{plain(r.tag)} </span>;
  return (
    <div style={hang(r.indent)} className={cn("-ml-3 border-l-2 pr-2 break-words whitespace-pre-wrap", r.tone ? EDGE[r.tone] : "border-transparent", r.kind === "step" && "mt-2 font-semibold text-foreground first:mt-0", r.kind === "finding" && r.tone !== "ok" && "text-foreground", r.kind === "text" && r.tone && (r.tone === "fail" ? "text-fail" : "text-foreground"), ["fix", "command", "aside"].includes(r.kind) && "text-muted-foreground", r.kind === "finished" && "text-faint")}>
      {r.kind === "blank" ? " " : r.kind === "finding" ? <><span className={cn("font-semibold", r.tone ? WORD[r.tone] : "text-muted-foreground")}>{plain(r.lead)}</span>{gap(r)}<Parts text={r.rest.replace(/\s{3,}/g, "  ")} find={find} /></>
        : r.kind === "fix" ? <><span className="text-faint">→ </span>{plain(r.rest)}</>
        : r.kind === "call" ? <>{tag}<span className={r.rest ? "text-muted-foreground" : "text-faint"}>{plain(r.lead)}</span>{r.rest && <> {plain(r.rest)}</>}{r.times > 1 && <span className="text-faint"> {r.times} times</span>}</>
        : r.kind === "finished" ? <>{tag}<span className="text-body">{plain(r.lead)}</span>{plain(r.rest)}</>
        : r.kind === "command" || r.kind === "aside" ? plain(r.lead ? `${r.lead} ${r.rest}` : r.rest)
        : r.kind === "label" ? <><span className={r.indent ? "text-muted-foreground" : "font-medium text-foreground"}>{plain(r.lead)}</span> <Parts text={r.rest} find={find} /></>
        : <>{tag}{r.kind === "step" || r.tone === "fail" ? plain(r.rest) : <Parts text={r.rest} find={find} />}</>}
    </div>
  );
}
