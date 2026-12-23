// What each line of a tool's output is, so the page can show the steps, the results and the machinery apart. The tools
// print plain text for a terminal; this only reads it. No page code in here, so the tests can run it as it is.
export type Tone = "fail" | "warn" | "ok" | null;
export type Kind = "blank" | "step" | "finding" | "fix" | "call" | "finished" | "aside" | "command" | "label" | "text";
// lead: the word, name or tag the line opens with. rest: what follows it. times: how many lines in a row said the same.
export type Row = { raw: string; kind: Kind; tone: Tone; indent: number; lead: string; rest: string; tag: string; times: number };

// The word a tool starts a finding with: the editor's FIX, answer and maybe, a check's ok, warn and FAIL. It stands in a
// column of its own (two spaces after it) or has a colon, which a sentence that happens to start with it does not.
const LEAD = /^((?:check )?(?:warn|warning|fail|info):|(?:FIX|WRONG|FAIL|answer|warn|check|look|maybe|ok)(?=\s{2}))\s+/;
const LEVEL: Record<string, Tone> = { FIX: "fail", WRONG: "fail", FAIL: "fail", fail: "fail", answer: "warn", warn: "warn", warning: "warn", check: "warn", look: "warn", ok: "ok", maybe: null, info: null };

// What a line says when it has no such word. A film's own words are in here too ("Why did the first company fail?"), so a
// word alone is not enough: it has to stand where the tools put it, and what is inside quotation marks never counts.
const FAIL = [/^(?:\w*Error|Failed|Command failed|Stopped before|Not finished|Blender stopped)\b/, /\b\w*Error: /, /\(stopped:/, /\bcould not be (?:read|made|found|reached|measured|kept)\b/, /^(?:[\w./-]+: )?(?:\w+ ){0,3}failed(?=\s*(?:$|[:(;.,]))/, /\b[1-9]\d{0,2} (?:\w+ )?failed\b/, /\b[1-9]\d{0,2} of \d+ \w+ failed\b/, /\brefused (?:\(|the request)/, /\bwere? not rendered\b/];
const NONE = /^(?:[\w./-]+: )?(?:no|none|nothing|0)\b[^.]*\bfailed\b/i;
const UNREADY = /^(?:nearly|almost|not (?:yet |quite )?)\s*ready\b|\b(?:not|isn't|never|almost|nearly)\b[^.]{0,20}\bready to publish\b/i, READY = /^(?:(?:the|this) (?:film|short|video) is |it is |it's )?ready to publish\b(?!,? (?:but|once|except|if|when|after|apart|as soon))/i;
const WARN = /^(?:\S+ )?(?:warn|warning): |\bWARNING\b|\bstays locked\b/, OK = /^All \d+ checks passed|^Nothing wrong|^Rendered |^Wrote /;
const said = (t: string): Tone => { const s = t.replace(/"[^"]*"|“[^”]*”/g, "…"); return !NONE.test(s) && FAIL.some((r) => r.test(s)) ? "fail" : UNREADY.test(s) || WARN.test(s) ? "warn" : READY.test(s) || OK.test(s) ? "ok" : null; };

export function readLine(raw: string): Row {
  const text = raw.trim(), indent = raw.length - raw.trimStart().length, row = (kind: Kind, more: Partial<Row> = {}): Row => ({ raw, kind, tone: null, indent, lead: "", rest: text, tag: "", times: 1, ...more }); let m;
  if (!text) return row("blank");
  // What Claude looked for is not a result, whatever words are in it.
  if ((m = /^(\[[\w-]+\]) (web_search|web_fetch|\w*code_execution):\s*(.*)$/.exec(text))) return row("call", { tag: m[1], lead: m[2], rest: m[3] });
  if ((m = /^(\[[\w-]+\]) (done in [\d.]+ ?\w+)(.*)$/.exec(text))) return row("finished", { tag: m[1], lead: m[2], rest: m[3] });
  if ((m = /^(\[[\w-]+\]) (.*)$/.exec(text))) return row("text", { tag: m[1], rest: m[2], tone: said(m[2]) });
  if ((m = LEAD.exec(text))) return row("finding", { lead: m[1], rest: text.slice(m[0].length), tone: LEVEL[m[1].replace(/^check (?=\w)/, "").replace(":", "")] });
  if ((m = /^(?:→|->)\s+(.*)$/.exec(text))) return row("fix", { rest: m[1] });
  if (indent && /^(?:\d+\/\d+\s|at .+:\d+:\d+\)?$)/.test(text)) return row("aside");
  if (!indent && (m = /^(Preview|Then|and|Review):\s+(.*)$/.exec(text))) return row("command", { lead: `${m[1]}:`, rest: m[2] });
  const tone = said(text); if (!tone && (m = /^([A-Za-z][\w ]{1,24}):\s+(.*)$/.exec(text)) && !/^S\d+$|\s{2}/.test(m[1])) return row("label", { lead: `${m[1]}:`, rest: m[2] });
  return row("text", { tone });
}
export const toneOf = (line: string) => readLine(line).tone;

// A whole log. A line is the start of a step when what follows it is set in under it, when it ends in "...", or when it
// says what is being done ("Checking every line"), so the step a run broke off in, or is at now, is seen too. The same
// call several times in a row, mostly code with nothing to say about it, is one line with how many it was.
export function readLog(lines: string[], fold = true): Row[] {
  const rows = lines.map(readLine), under = (r: Row, next?: Row) => !!next && next.indent > 0 && (r.kind === "label" ? ["call", "finished"] : ["call", "finished", "aside", "label", "text"]).includes(next.kind) && !/^at |^S?\S+: done in /.test(next.rest) && !/: done in /.test(r.raw), out: Row[] = [];
  rows.forEach((r, i) => {
    const step = !r.indent && !r.tone && !r.tag && ["text", "label"].includes(r.kind) && r.raw.length < 160 && (/\.\.\.$/.test(r.raw) || /^S\d+: /.test(r.raw) || /^(?!Nothing)[A-Z][a-z]+ing\b[^.]*$/.test(r.raw) || under(r, rows[i + 1])), last = out.at(-1);
    if (step) out.push({ ...r, kind: "step", lead: "", rest: r.raw.trim() });
    else if (fold && r.kind === "call" && last?.kind === "call" && last.raw === r.raw) last.times++;
    else out.push(r);
  });
  return out;
}

// The words a piece of code looks for, to mark them in what it printed: its strings, without addresses, names of fields,
// source numbers and patterns that are more than plain words.
export function soughtIn(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const before = code.slice(0, m.index).replace(/\b[rbfu]$/, ""), after = code.slice(m.index + m[0].length);
    if (/^\s*:/.test(after) || (/[\w)\]]\[$/.test(before) && after.startsWith("]")) || /(?:\bget|\bopen|with|join|split|replace)\($/.test(before)) continue;
    for (const w of m[2].split("|")) { const t = w.trim(); if (t.length > 3 && /[\p{L}\d]/u.test(t) && !/[\\[\](){}*+?^$<>=]|:\/\/|^\/|^[\w-]+\.\w{2,4}$/.test(t)) out.add(t); }
  }
  return [...out];
}

// Instructions and research notes, told apart line by line: a heading, a point in a list with the word it is about, a row
// of data, or a sentence. Every word stays; only the marks of a list or a heading are taken off, as the page draws them.
export type Block = { kind: "head" | "item" | "data" | "para"; indent: number; mark: string; lead: string; text: string };
export function readPrompt(text: string): Block[] {
  const lead = (t: string): [string, string] => { const m = /^(\*\*[^*]{2,60}\*\*:?|[^:.*]{2,40}:)\s+(.*)$/.exec(t); return m && !/^https?:/.test(m[1]) ? [m[1].replace(/\*\*/g, ""), m[2]] : ["", t]; };
  return text.split("\n").filter((l) => l.trim() && !/^\s*(?:\|[\s:|-]+\||-{3,}|```\w*)\s*$/.test(l)).map((l) => {
    const t = l.trim(), indent = l.length - l.trimStart().length, row = (kind: Block["kind"], more: Partial<Block> = {}): Block => ({ kind, indent, mark: "", lead: "", text: t, ...more }); let m;
    if (/^[{[|]/.test(t) && /[}\]|],?$/.test(t)) return row("data");
    if ((m = /^#{1,6}\s+(.*)$/.exec(t)) || (m = /^\*\*([^*]+)\*\*:?$/.exec(t))) return row("head", { text: m[1] });
    if ((m = /^(-|\*|\d+[.)])\s+(.*)$/.exec(t))) { const [a, b] = lead(m[2]); return row("item", { mark: /\d/.test(m[1]) ? m[1] : "•", lead: a, text: b }); }
    if (!indent && t.length <= 70 && /:$/.test(t) && !/^[A-Z]\d+-/.test(t)) return row("head");
    if ((m = /^([A-Z]\d+(?:-[LS]?\d+[a-z]?)?:)\s+(.*)$/.exec(t))) return row("para", { lead: m[1], text: m[2] });
    return row("para");
  });
}
