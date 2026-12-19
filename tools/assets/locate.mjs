// Find a quoted phrase on a page image and return highlight boxes, one per line it spans.
// The words and their positions come from macOS's own text recognition (tools/assets/ocr.swift),
// so this works on a scan from any archive. It tolerates what old print and OCR do to text:
// a word broken across lines ("perpe- / tuity"), small misreadings ("Kepublic"), and punctuation.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "ocr");

// Build the OCR helper on first use (needs Xcode's Swift, which macOS developer machines have).
function ensureOcr() {
  const src = path.join(here, "ocr.swift");
  if (fs.existsSync(bin) && fs.statSync(bin).mtimeMs >= fs.statSync(src).mtimeMs) return;
  execFileSync("swiftc", ["-O", src, "-o", bin], { stdio: "inherit" });
}

// OCR a page once; the result is cached beside the image as <image>.ocr.json.
export function ocrPage(image) {
  const cache = `${image}.ocr.json`;
  if (fs.existsSync(cache) && fs.statSync(cache).mtimeMs >= fs.statSync(image).mtimeMs) return JSON.parse(fs.readFileSync(cache, "utf8"));
  ensureOcr();
  const out = execFileSync(bin, [image], { maxBuffer: 64 * 1024 * 1024 }).toString();
  fs.writeFileSync(cache, out);
  return JSON.parse(out);
}

const norm = (w) => w.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]/gu, "");
// Two OCR'd words match if equal, or (for longer words) one letter apart.
function close(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// Returns [[l, t, r, b], ...] (one box per line) or null if the phrase is not on the page.
export function locate(ocr, phrase) {
  const want = phrase.split(/\s+/).map(norm).filter(Boolean);
  if (!want.length) return null;
  const words = [];
  ocr.lines.forEach((line, li) => line.words.forEach((w, wi) => {
    const n = norm(w.text);
    if (n) words.push({ n, box: w.box, line: li, last: wi === line.words.length - 1, first: wi === 0 });
  }));
  for (let start = 0; start < words.length; start++) {
    const used = [];
    let i = start, k = 0;
    while (k < want.length && i < words.length) {
      const w = words[i];
      if (close(w.n, want[k])) { used.push(w); i++; k++; continue; }
      // A word broken at the end of a line: its two halves together make the wanted word.
      const next = words[i + 1];
      if (w.last && next?.first && close(w.n + next.n, want[k])) { used.push(w, next); i += 2; k++; continue; }
      // Old law books and state papers have margin notes that OCR reads into the start of a line
      // ("grantedinperpetuity• the use, ..."): when a phrase runs onto a new line, skip up to two
      // stray words at its start.
      if (k > 0 && w.first) {
        const skip = [1, 2].find((n) => words[i + n] && words[i + n].line === w.line && close(words[i + n].n, want[k]));
        if (skip) { i += skip; continue; }
      }
      break;
    }
    if (k === want.length) {
      const byLine = Object.values(Object.groupBy(used, (w) => w.line));
      return byLine.map((ws) => [Math.min(...ws.map((w) => w.box[0])), Math.min(...ws.map((w) => w.box[1])),
        Math.max(...ws.map((w) => w.box[2])), Math.max(...ws.map((w) => w.box[3]))]);
    }
  }
  return null;
}

// CLI for checking a page by hand: node tools/assets/locate.mjs <image> "<phrase>"
if (import.meta.url === `file://${process.argv[1]}`) {
  // --read <image>: only reads the page, so that its words are there for the Studio (<image>.ocr.json).
  if (process.argv[2] === "--read") { ocrPage(path.resolve(process.argv[3])); process.exit(0); }
  const [image, phrase] = process.argv.slice(2);
  console.log(JSON.stringify(locate(ocrPage(path.resolve(image)), phrase)));
}
