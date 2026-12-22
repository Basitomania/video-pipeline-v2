// A run that was not started in the Studio: in a terminal, or by Claude. So that the Studio can show it while it is going, it keeps
// what it prints, and a note of who it is, beside its project: projects/<p>/runs/outside/<run>.log and .json. The Studio reads them
// (studio/jobs.mjs) and changes nothing there. What the Studio starts itself, or another run does, is shown there already: RUN_BY says so.
import fs from "node:fs";
import path from "node:path";

export const outsideDir = (project) => path.join(project, "runs", "outside");
const KEEP = 30, write = (f, x) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(x)); fs.renameSync(`${f}.tmp`, f); };
export const metasIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : []);

// Called by startRun. Showing a run may never be the reason that it stops: what goes wrong here is left alone.
export function keepOutside(project, { run, tool, argv }) {
  const by = process.env.RUN_BY; process.env.RUN_BY = run; if (by) return null;
  try {
    const dir = outsideDir(project), file = path.join(dir, `${run}.json`), log = path.join(dir, `${run}.log`); fs.mkdirSync(dir, { recursive: true });
    for (const f of metasIn(dir).slice(0, -(KEEP - 1))) for (const x of [f, f.replace(/json$/, "log")]) fs.rmSync(path.join(dir, x), { force: true });
    const me = { run, tool, argv, by: process.env.CLAUDECODE ? "claude" : "terminal", pid: process.pid, program: path.basename(process.argv[1] ?? "node"), t: new Date().toISOString(), cost: 0 };
    fs.writeFileSync(log, ""); write(file, me);
    for (const s of [process.stdout, process.stderr]) { const say = s.write.bind(s); s.write = (text, ...rest) => { try { fs.appendFileSync(log, text); } catch { /* see above */ } return say(text, ...rest); }; }
    return (x) => { try { write(file, Object.assign(me, x)); } catch { /* see above */ } };
  } catch { return null; }
}
