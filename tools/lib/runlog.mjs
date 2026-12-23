// One event log for every pipeline step: projects/<slug>/runs/events.jsonl, one JSON object per line.
// tools/status.mjs turns it into the status page.
//
//   import { startRun } from "../lib/runlog.mjs";
//   const log = startRun(project, "plan", { tool: "plan" });   // logs start, and end (ok/failed) on exit
//   log.step("C1-S3", { status: "ok", ms, cached, out, data });  // one unit of work (a scene, a model stage)
//   log.cost(usd, { step, detail });                             // money spent (Claude, ElevenLabs)
//   log.check({ name, ok, detail });                             // a check after the stage
//   log.approval({ step, file, source, licence, mb });           // a download that was approved
//
// Every console.warn / console.error while the run is open is also logged as a warning or error. A warning
// that names a scene id ("  C1-S3: ..." or "... in C1-S15") is filed under that scene. Events are written synchronously
// (append), so a crash loses nothing logged before it.
import fs from "node:fs";
import path from "node:path";
import { keepOutside } from "./outside.mjs";

let current = null;
export const currentRun = () => current;

const SCENE = /^\s*(C\d+-S\d+|S\d+-\d+)\b/;

// Command arguments are logged without secrets: a flag that names one (--key, --api-token, --secret=...) keeps its
// name but its value becomes "***", whether it is given as "--key=value" or as the next argument; and any argument
// that looks like a key on its own (sk-..., xi-..., a JWT, or a long unbroken run of letters and digits) is
// replaced too.
const SECRET_FLAG = /(^-+|[-_])(api[-_]?)?(key|token|secret|password|passwd|pass|auth|bearer|cookie)s?($|[-_=])/i;
const SECRET_VALUE = /^(sk[-_]|xi[-_]|eyJ)|^[A-Za-z0-9_\-]{32,}$/;
export function redactArgv(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    const m = a.match(/^(--?[^=\s]+)=(.*)$/);
    if (m && SECRET_FLAG.test(m[1])) { out.push(`${m[1]}=***`); continue; }
    if (/^--?[A-Za-z]/.test(a) && SECRET_FLAG.test(a)) {
      out.push(a);
      if (i + 1 < argv.length && !/^--?[A-Za-z]/.test(String(argv[i + 1]))) { out.push("***"); i++; }
      continue;
    }
    out.push(SECRET_VALUE.test(a) ? "***" : a);
  }
  return out;
}

export function startRun(project, stage, { tool = stage, argv = process.argv.slice(2) } = {}) {
  const dir = path.join(path.resolve(project), "runs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "events.jsonl");
  const t0 = Date.now();
  const run = `${new Date(t0).toISOString().replace(/[:.]/g, "-")}-${tool}`;
  let spent = 0, warnings = 0, errors = 0, ended = false, failedChecks = 0;
  const write = (ev) => fs.appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), run, stage, tool, ...ev }) + "\n");

  // Keep the terminal output as it was, and copy warnings and errors into the log.
  const orig = { warn: console.warn, error: console.error };
  const capture = (type) => (...a) => {
    orig[type === "warn" ? "warn" : "error"](...a);
    const msg = a.map((x) => (x instanceof Error ? x.message : typeof x === "string" ? x : JSON.stringify(x))).join(" ").trim();
    if (!msg) return;
    if (type === "warn") warnings++; else errors++;
    // Filed under the scene it names: at the start ("  C1-S3: ...") or anywhere ("not spoken in C1-S15").
    const lead = msg.match(SCENE)?.[1], named = lead ?? msg.match(/\b(C\d+-S\d+[a-z]?)\b/)?.[1];
    write({ type, step: named, msg: (lead ? msg.replace(SCENE, "").replace(/^:\s*/, "") : msg.replace(/^warning:\s*/i, "")).slice(0, 500) });
  };
  console.warn = capture("warn");
  console.error = capture("error");

  write({ type: "start", argv: redactArgv(argv) });
  const seen = keepOutside(path.resolve(project), { run, tool, argv: redactArgv(argv) }); // shown in the Studio while it goes, when that did not start it

  const end = (status, extra = {}) => {
    if (ended) return;
    ended = true;
    console.warn = orig.warn; console.error = orig.error;
    write({ type: "end", status, ms: Date.now() - t0, cost_usd: +spent.toFixed(4), warnings, errors, failed_checks: failedChecks, ...extra });
    seen?.({ ended: new Date().toISOString(), status, cost: +spent.toFixed(4) });
    if (current === api) current = null;
  };
  process.on("exit", (code) => end(code === 0 ? "ok" : "failed", code ? { code } : {}));
  // A thrown error (or a rejected top-level await) is logged before the process dies.
  process.on("uncaughtException", (e) => {
    if (["BudgetStop", "NotApproved", "Waiting"].includes(e?.name)) { write({ type: "error", msg: e.message }); orig.error(`\n${e.message}`); end(e.name === "NotApproved" ? "refused" : "failed", { code: 3 }); process.exit(3); } // a limit or a missing yes, not a fault
    write({ type: "error", msg: String(e?.stack ?? e).slice(0, 2000) });
    orig.error(e);
    process.exit(1);
  });

  const api = {
    run, file,
    step(step, f = {}) { write({ type: "step", step, status: f.status ?? "ok", ...f }); },
    // Time a unit of work: await log.timed("C1-S3", async () => {...}, { cached })
    async timed(step, fn, f = {}) {
      const s = Date.now();
      try { const r = await fn(); api.step(step, { ms: Date.now() - s, ...f }); return r; }
      catch (e) { api.step(step, { status: "failed", ms: Date.now() - s, msg: String(e?.message ?? e).slice(0, 500), ...f }); throw e; }
    },
    cost(usd, f = {}) { if (!usd) return; spent += usd; write({ type: "cost", cost_usd: +usd.toFixed(4), ...f }); seen?.({ cost: +spent.toFixed(4) }); },
    check(c) { if (!c.ok) failedChecks++; write({ type: "check", name: c.name, ok: !!c.ok, level: c.level ?? (c.ok ? "ok" : "fail"), detail: c.detail ?? "", step: c.step }); },
    checks(list) { for (const c of list) api.check(c); return list; },
    approval(f) { write({ type: "approval", ...f }); },
    end,
  };
  current = api;
  return api;
}

export function readEvents(project) {
  const file = path.join(path.resolve(project), "runs", "events.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

// The log, by run, in the order they started. A step that was refused for want of a yes did nothing, so it says nothing about the film.
export function runsOf(events) {
  const runs = new Map();
  for (const e of events) {
    if (!runs.has(e.run)) runs.set(e.run, { run: e.run, stage: e.stage, tool: e.tool, t: e.t, events: [], cost: 0 });
    const r = runs.get(e.run); r.events.push(e);
    if (e.type === "cost") r.cost += e.cost_usd;
    if (e.type === "end") Object.assign(r, { end: e, status: e.status, ms: e.ms });
  }
  for (const r of runs.values()) if (!r.end) r.status = "running or killed";
  return [...runs.values()].filter((r) => r.status !== "refused").sort((a, b) => a.t.localeCompare(b.t));
}
// The last of them as the Studio lists them, newest first, each with what it warned about.
export const rowsOf = (list) => list.slice(-80).reverse().map(({ run, tool, stage, t, status, ms, cost, events }) => ({ run, tool, stage, t, status, ms, cost, argv: events.find((e) => e.type === "start")?.argv ?? [],
  notes: events.filter((e) => ["warn", "error"].includes(e.type) || (e.type === "check" && e.level !== "ok")).slice(0, 40).map((e) => ({ level: e.type === "error" || e.level === "fail" ? "fail" : "warn", step: e.step ?? null, text: e.type === "check" ? `${e.name}: ${e.detail}` : e.msg })) }));
