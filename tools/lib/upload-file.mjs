// The file you hand to YouTube, under the title of the video instead of the name of its project. YouTube has said that the name of
// the file does not matter for being found; it is there so that you pick the right one.
//
//   out/package/<p>/upload/<title>.mp4        out/package/<p>/shorts/S1/<title>.mp4
//
// It is the render itself under a second name (a hard link), so it takes no space. The names it made are kept in .made.json beside
// it: only those are ever taken away again.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./checks.mjs";
import { fileOf } from "./editor.mjs";
import { titleOf } from "./shorts-now.mjs";

// A title as a file name every system takes: no : / ? and the like, no dots at its ends, not too long.
export function uploadName(title, otherwise = "video") {
  let s = String(title ?? "").normalize("NFC").replace(/\s*[:|]\s+/g, " - ").replace(/["“”]/g, "'").replace(/[\/\\:*?<>|\p{C}]/gu, " ").replace(/\s+/g, " ").trim().replace(/^[.\s]+|[.\s]+$/g, "");
  while (Buffer.byteLength(s) > 200) s = [...s].slice(0, -1).join("").trim();
  return s || otherwise;
}
const place = (project, what) => { const pack = path.join(ROOT, "out", "package", path.basename(project)); return what === "film" ? path.join(pack, "upload") : path.join(pack, "shorts", what); };
const titleFor = (project, what) => (what === "film" ? titleOf(project) : JSON.parse(fs.readFileSync(path.join(project, "shorts.json"), "utf8")).shorts.find((s) => s.id === what)?.title);
export const nameNow = (project, what = "film") => `${uploadName(titleFor(project, what), `${path.basename(project)}${what === "film" ? "" : `-${what}`}`)}.mp4`;

// Gives the newest render its title, and takes back the names an older one had. Returns the file for YouTube, or null without a render.
export function nameForUpload(project, what = "film") {
  const src = fileOf(project, what), dir = place(project, what); if (!src) return null;
  const name = nameNow(project, what), other = what === "film" ? null : path.join(path.dirname(dir), `${what}.reels-tiktok.mp4`), want = { [name]: src, ...(other && fs.existsSync(other) ? { [name.replace(/\.mp4$/, " (Reels and TikTok).mp4")]: other } : {}) };
  fs.mkdirSync(dir, { recursive: true }); const list = path.join(dir, ".made.json"); let made = []; try { made = JSON.parse(fs.readFileSync(list, "utf8")); } catch {}
  for (const f of made) if (!want[f] && path.basename(f) === f) fs.rmSync(path.join(dir, f), { force: true });
  for (const [f, from] of Object.entries(want)) {
    const to = path.join(dir, f), a = fs.statSync(from), b = fs.existsSync(to) ? fs.statSync(to) : null; if (b && ((b.ino === a.ino && b.dev === a.dev) || (b.size === a.size && Math.abs(b.mtimeMs - a.mtimeMs) < 1000))) continue;
    const tmp = path.join(dir, `.${process.pid}.tmp`); fs.rmSync(tmp, { force: true }); try { fs.linkSync(from, tmp); } catch { fs.copyFileSync(from, tmp, fs.constants.COPYFILE_FICLONE); fs.utimesSync(tmp, a.atime, a.mtime); } fs.renameSync(tmp, to); // a disk that knows no links gets a copy
  }
  fs.writeFileSync(list, JSON.stringify(Object.keys(want))); return path.join(dir, name);
}
