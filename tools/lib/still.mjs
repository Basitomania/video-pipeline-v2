// One thumbnail, drawn by Remotion from remotion/src/thumbnail.tsx: "Thumbnail" for a film (1920x1080), "Upright" for a Short.
import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { promisify } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "../..");   // not from checks.mjs, which reads shorts.mjs, which reads this
const sh = promisify(execFile);
// Three of these run at once, and now and then one waits for its browser forever: a minute is plenty, then once more.
export async function drawStill(id, file, propsFile, props) {
  fs.writeFileSync(propsFile, JSON.stringify(props));
  const go = () => sh("node", [path.join(ROOT, "remotion/node_modules/@remotion/cli/remotion-cli.js"), "still", "src/thumbnail.tsx", id, file, `--props=${propsFile}`, "--image-format=jpeg", "--jpeg-quality=92", "--log=error"], { cwd: path.join(ROOT, "remotion"), maxBuffer: 1 << 26, timeout: 60000, killSignal: "SIGKILL" });
  try { await go(); } catch (e) { if (!e.killed) throw e; console.warn("  a thumbnail got stuck; trying it once more"); await go(); }
}

// Lifts the person off their photo into a picture with a clear ground, with macOS's own model (tools/assets/cutout.swift). False if it finds nobody.
export function liftOff(photo, file) {
  const bin = path.join(ROOT, "tools/assets/cutout"), swift = `${bin}.swift`;
  if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(swift).mtimeMs) execFileSync("swiftc", ["-O", swift, "-o", bin], { stdio: "inherit" });
  return spawnSync(bin, [photo, file], { stdio: ["ignore", "ignore", "pipe"] }).status === 0;
}
