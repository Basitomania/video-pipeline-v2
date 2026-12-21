import { cn } from "cn";

// A tool's output, coloured by what each line says, so the eye finds the faults first. The tools print plain text for a
// terminal; nothing here changes a word of it, and copying the log still gives the text as it was written.
type Tone = "fail" | "warn" | "ok" | "maybe" | "fix" | null;

// What a whole line is: the word a tool starts a finding with (the editor's FIX, answer, maybe; a check's ok, warn,
// WRONG), else what it says.
const LEAD = /^(\s*)(FIX|WRONG|FAIL|answer|warn:?|warning:|check warn:?|check|maybe|ok)(?=\s)/;
const LEVEL: Record<string, Tone> = { FIX: "fail", WRONG: "fail", FAIL: "fail", answer: "warn", warn: "warn", "warn:": "warn", "warning:": "warn", "check warn": "warn", "check warn:": "warn", check: "warn", maybe: "maybe", ok: "ok" };
export function toneOf(line: string): Tone {
  const lead = LEAD.exec(line)?.[2]; if (lead) return LEVEL[lead];
  if (/^\s*(→|->)\s/.test(line)) return "fix";
  if (/\b(Error|failed|refused|Refused)\b|^Stopped before|^Not finished|could not be (read|made|found)|\(stopped:/.test(line)) return "fail";
  if (/\bwarn(ing)?\b|stays locked/i.test(line)) return "warn";
  if (/\bdone in \d|^All \d+ checks passed|^Nothing wrong|^Rendered |^Wrote |ready to publish/i.test(line)) return "ok";
  return null;
}

const EDGE: Record<NonNullable<Tone>, string> = { fail: "border-fail", warn: "border-warn", ok: "border-ok/60", maybe: "border-live/60", fix: "border-transparent" };
const WORD: Record<NonNullable<Tone>, string> = { fail: "text-fail", warn: "text-warn", ok: "text-ok", maybe: "text-live", fix: "text-muted-foreground" };

// The parts of a line worth picking out, in the order they are tried: a path, a stage in brackets, money, a shot, line,
// fact or note, a time in the film.
const PART = /(?<path>(?:\/Users\/|(?:\.\.\/)*(?:projects|out|remotion|tools|assets|studio)\/)[^\s'",)]+)|(?<stage>\[[\w-]+\])|(?<money>~?\$\d[\d,]*(?:\.\d+)?)|(?<id>\b(?:C\d+-[SL]\d+[a-z]?|S\d+-L?\d+[a-z]?|S\d+|F\d+|N\d+)\b)|(?<clock>(?<![\w:.])\d{1,2}:\d{2}(?![\w:]))/g;
const STYLE: Record<string, string> = { path: "text-muted-foreground", stage: "text-live", money: "font-semibold text-foreground", id: "text-live", clock: "text-muted-foreground" };

function Found({ text, find }: { text: string; find: string }) {
  if (!find) return <>{text}</>;
  const low = text.toLowerCase(), f = find.toLowerCase(), out: React.ReactNode[] = []; let at = 0;
  for (let i = low.indexOf(f); i >= 0; i = low.indexOf(f, i + f.length)) { out.push(text.slice(at, i), <mark key={i} className="rounded-sm bg-warn/30 text-inherit">{text.slice(i, i + f.length)}</mark>); at = i + f.length; }
  out.push(text.slice(at)); return <>{out}</>;
}

function Parts({ text, find, plain }: { text: string; find: string; plain?: boolean }) {
  if (plain) return <Found text={text} find={find} />;
  const out: React.ReactNode[] = []; let at = 0;
  for (const m of text.matchAll(PART)) {
    const kind = Object.entries(m.groups!).find(([, v]) => v)![0];
    out.push(<Found key={`t${at}`} text={text.slice(at, m.index)} find={find} />, <span key={`p${m.index}`} className={STYLE[kind]}><Found text={m[0]} find={find} /></span>); at = m.index! + m[0].length;
  }
  out.push(<Found key="end" text={text.slice(at)} find={find} />); return <>{out}</>;
}

// A finding and the fix under it wrap under their own words, not back at the edge: the tools line them up with spaces,
// which a narrow window cannot keep.
const HANG = { lead: { paddingLeft: "calc(10px + 2ch)", textIndent: "-2ch" }, fix: { paddingLeft: "calc(10px + 5ch)", textIndent: "-2ch" } };
export function LogLine({ text, find = "" }: { text: string; find?: string }) {
  const tone = toneOf(text), lead = LEAD.exec(text), label = !lead && /^([A-Z][\w ]{1,24}):(?=\s)/.exec(text);
  return (
    <div style={lead ? HANG.lead : tone === "fix" ? HANG.fix : undefined} className={cn("-ml-3 border-l-2 pl-[10px] break-words whitespace-pre-wrap", tone ? EDGE[tone] : "border-transparent", tone === "fail" && !lead && "text-fail", tone === "fix" && "text-muted-foreground")}>
      {!text ? " " : lead ? <><span className={cn("font-semibold", WORD[tone!])}>{lead[2]}</span><Parts text={text.slice(lead[0].length).replace(/^\s{3,}/, "  ")} find={find} /></>
        : tone === "fix" ? <><span className="text-live">→ </span><Parts text={text.replace(/^\s*(→|->)\s*/, "")} find={find} plain /></>
        : label ? <><span className="font-semibold">{label[1]}:</span><Parts text={text.slice(label[0].length)} find={find} plain={tone === "fail"} /></>
        : <Parts text={text} find={find} plain={tone === "fail"} />}
    </div>
  );
}
