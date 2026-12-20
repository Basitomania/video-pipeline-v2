// One job at a time, in the order asked for: two renders at once would only slow each other down, and a plan made during
// a render would pull its files away. Output goes straight to a file, so a job carries on when the Studio is closed
// and is picked up again when it opens. Kept in projects/<p>/runs/jobs/<id>.json and .log.
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { StringDecoder } from "node:string_decoder";
import { ACTIONS, ROOT, films, projectDir } from "./actions.mjs";
import { EVALS } from "../tools/lib/evals.mjs";
import { IDEAS } from "../tools/lib/ideas.mjs";

export const bus = new EventEmitter();
const jobs = new Map(), queue = []; let current = null, n = 0;
const dirOf = (slug) => path.join(projectDir(slug), "runs", "jobs"), logOf = (j) => path.join(dirOf(j.project), `${j.id}.log`);
const keep = (j) => { const f = path.join(dirOf(j.project), `${j.id}.json`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(j)); fs.renameSync(`${f}.tmp`, f); };
const tell = (j) => { keep(j); bus.emit("job", j); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// Still the same program, not another that was given its number since.
const ours = (j) => { if (!j.pid || !alive(j.pid)) return false; try { return execFileSync("ps", ["-o", "command=", "-p", String(j.pid)]).toString().includes(j.mark); } catch { return false; } };

export const list = () => [...jobs.values()].sort((a, b) => b.queuedAt.localeCompare(a.queuedAt));
export const get = (id) => jobs.get(id);
export const busy = (slug) => (current?.project === slug ? current : null);
export function readLog(j, from = 0) {
  const f = logOf(j); if (!fs.existsSync(f)) return { text: "", from: 0, end: 0 };
  const size = fs.statSync(f).size, at = Math.max(Math.min(from, size), size - 400000), b = Buffer.alloc(size - at), fd = fs.openSync(f, "r");
  fs.readSync(fd, b, 0, b.length, at); fs.closeSync(fd); return { text: b.toString("utf8"), from: at, end: size };
}

export function add(project, action, params, approved = null) {
  const [cmd, args] = ACTIONS[action].args(project, params); // refuses bad input before anything is queued
  const same = queue.find((j) => j.project === project && j.action === action && JSON.stringify(j.params) === JSON.stringify(params));
  if (same) return same;
  const j = { id: `${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${String(++n).padStart(3, "0")}`, project, action, label: ACTIONS[action].label(params), params, approved, state: "queued", queuedAt: new Date().toISOString(), progress: null };
  Object.defineProperty(j, "run", { value: [cmd, args], enumerable: false });
  jobs.set(j.id, j); queue.push(j); tell(j); next(); return j;
}

function next() {
  if (current || !queue.length) return;
  const j = (current = queue.shift()), [cmd, args] = j.run;
  fs.mkdirSync(dirOf(j.project), { recursive: true });
  const out = fs.openSync(logOf(j), "a"), awake = process.platform === "darwin"; // a long render should not be cut off by the Mac going to sleep
  const c = spawn(awake ? "caffeinate" : cmd, awake ? ["-i", cmd, ...args] : args, { cwd: ROOT, stdio: ["ignore", out, out], detached: true, env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
  fs.closeSync(out);
  Object.assign(j, { state: "running", startedAt: new Date().toISOString(), pid: c.pid, mark: args.find((a) => /tools\//.test(a))?.match(/tools\/[\w./-]+/)?.[0] ?? cmd }); tell(j); follow(j);
  c.on("error", (e) => { fs.appendFileSync(logOf(j), `\nCould not start: ${e.message}\n`); finish(j, 1); });
  c.on("close", (code) => finish(j, code ?? 1));
}
function finish(j, code) {
  if (j.endedAt) return;
  tails.get(j.id)?.(); tails.delete(j.id);
  Object.assign(j, { endedAt: new Date().toISOString(), code, state: j.stopping ? "stopped" : code === 0 ? "done" : "failed", pid: null });
  if (j.state === "failed") j.error = readLog(j).text.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l && !/^at |^node:|^Node\.js/.test(l)).slice(-4).join("\n").slice(0, 600);
  delete j.stopping; if (current === j) current = null; tell(j); bus.emit("changed", j.project); next();
}

// New output, sent on as it is written; "7/16" in it moves the bar.
const tails = new Map();
function follow(j, from = 0) {
  let at = from; const dec = new StringDecoder("utf8");
  const read = () => {
    const f = logOf(j); if (!fs.existsSync(f)) return; const size = fs.statSync(f).size; if (size <= at) return;
    const b = Buffer.alloc(size - at), fd = fs.openSync(f, "r"); fs.readSync(fd, b, 0, b.length, at); fs.closeSync(fd);
    const start = at, text = dec.write(b); at = size; bus.emit("log", { id: j.id, from: start, end: at, text });
    const m = [...text.matchAll(/\b(\d+)\/(\d+)\b/g)].filter((m) => +m[2] > 1 && +m[1] <= +m[2]).at(-1), p = m && { done: +m[1], of: +m[2] };
    if (p && (p.done !== j.progress?.done || p.of !== j.progress?.of)) { j.progress = p; tell(j); }
  };
  const timer = setInterval(read, 250); tails.set(j.id, () => { clearInterval(timer); read(); });
}

export function stop(id) {
  const j = jobs.get(id); if (!j) return null;
  const q = queue.indexOf(j); if (q >= 0) { queue.splice(q, 1); Object.assign(j, { state: "stopped", endedAt: new Date().toISOString() }); tell(j); return j; }
  if (j !== current || !j.pid) return j;
  j.stopping = true; tell(j); const group = -j.pid; // the tool and whatever it started: Blender, Chrome, ffmpeg
  try { process.kill(group, "SIGTERM"); } catch { /* already gone */ }
  setTimeout(() => { if (!j.endedAt) try { process.kill(group, "SIGKILL"); } catch { /* already gone */ } }, 4000);
  return j;
}

// What was going on when the Studio was last closed.
export function restore() {
  for (const slug of [...films(), IDEAS, EVALS]) {
    const d = path.join(projectDir(slug), "runs", "jobs"); if (!fs.existsSync(d)) continue;
    const files = fs.readdirSync(d).filter((f) => f.endsWith(".json")).sort();
    for (const f of files.slice(0, -60)) for (const x of [f, f.replace(".json", ".log")]) fs.rmSync(path.join(d, x), { force: true }); // the last 60 are kept
    for (const f of files.slice(-60)) {
      let j; try { j = JSON.parse(fs.readFileSync(path.join(d, f), "utf8")); } catch { continue; }
      jobs.set(j.id, j);
      if (j.state === "running" && !current && ours(j)) { current = j; follow(j, fs.existsSync(logOf(j)) ? fs.statSync(logOf(j)).size : 0); const t = setInterval(() => { if (!alive(j.pid)) { clearInterval(t); finish(j, /\bexit 1\b|Error:|Fix the lines/.test(readLog(j).text.slice(-2000)) ? 1 : 0); } }, 1000); }
      else if (["running", "queued"].includes(j.state)) { Object.assign(j, { state: "stopped", endedAt: j.endedAt ?? new Date().toISOString(), error: j.state === "queued" ? "Not started: the Studio was closed" : "Cut off while the Studio was closed", pid: null }); keep(j); }
    }
  }
}
