#!/usr/bin/env node
// Real social media posts for scenes, captured through each platform's own public embed (never recreated): the post
// is rendered in headless Chrome exactly as the platform draws it, screenshotted, and handed to the document shot,
// which tilts it on the dark ground and sweeps a highlighter over the quoted words as the narrator says them.
//
//   node tools/assets/social.mjs --project projects/<p>             # lists the posts the film would show; captures nothing
//   node tools/assets/social.mjs --project projects/<p> --capture [--only C2-S32]   # after you approve them
//
// Which scenes: any scene with "post_url", plus quote and document scenes whose cited source is itself a post.
// "post_quote" (optional) is the phrase to highlight as written in the post, e.g. the original Spanish when the
// narration translates it; otherwise the scene's quote is used. The highlight is timed to the words the narrator
// says ("post_say", else the scene's quote, else the quoted line in its on-screen text). Platforms: X/Twitter (publish.x.com oEmbed),
// Bluesky (embed.bsky.app) and Mastodon-style servers (/api/oembed). Truth Social refuses automated requests:
// save a screenshot of the post yourself as assets/<scene>.post.png and run again to highlight it. The same for a long
// post, which an embed cuts short: add "post_own": true to the scene, and "post_by" when the credit is not the account's.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { ocrPage, locate } from "./locate.mjs";
import { startRun } from "../lib/runlog.mjs";
import { postKey, postScenes, requireDownloads } from "../lib/approvals.mjs";
import { platformOf, lookup, inPicture } from "../lib/posts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(import.meta.url)("playwright-core");
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
if (!opt("--project")) { console.error("usage: social.mjs --project projects/<p> [--capture] [--only <scene>]"); process.exit(1); }
const project = path.resolve(opt("--project")), dir = path.join(project, "assets"), only = opt("--only");
const log = startRun(project, "assets", { tool: args.includes("--capture") ? "social" : "social-list" });
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

// ---------------------------------------------------------------- capture
function chromePath() {
  const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
  const shells = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort() : [];
  return shells.length ? path.join(cache, shells.at(-1), "chrome-headless-shell-mac-arm64", "chrome-headless-shell") : undefined;
}

async function capture(browser, url, out) {
  if (platformOf(url)?.refuse) throw new Error(`${platformOf(url).refuse}; save a screenshot as ${path.basename(out)}`);
  const o = await lookup(url);
  const page = await browser.newPage({ viewport: { width: 640, height: 1400 }, deviceScaleFactor: 3 });
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:24px;background:#fff">
    <div id="post" style="width:550px">${o.html}</div>${o.script ? `<script async src="${o.script}"></script>` : ""}</body></html>`, { waitUntil: "load" });
  // The platform's script swaps the quote for its own rendering in a frame; wait until that frame has settled.
  let last = 0, steady = 0;
  for (let i = 0; i < 60 && steady < 4; i++) {
    await page.waitForTimeout(500);
    const h = await page.evaluate(() => { const f = document.querySelector("#post iframe"); return f ? f.getBoundingClientRect().height : 0; });
    steady = h > 120 && Math.abs(h - last) < 2 ? steady + 1 : 0;
    last = h;
  }
  if (last <= 120) { await page.close(); throw new Error(`${o.platform} did not render the post (it may need sign-in, or be deleted)`); }
  await page.waitForTimeout(1500); // images inside the post
  await page.locator("#post iframe").first().screenshot({ path: out });
  await page.close();
  return { platform: o.platform, author: o.author, authorUrl: o.authorUrl, date: o.date };
}

// ---------------------------------------------------------------- scenes
const targets = postScenes(project, only);
if (!targets.length) { console.log('No post scenes (a "post_url", or a quote/document scene citing a post).'); process.exit(0); }

const assets = fs.existsSync(path.join(dir, "assets.json")) ? J(path.join(dir, "assets.json")) : {};
// Without --capture: what each post is, as its platform shows it today, for a person to approve.
if (!args.includes("--capture")) {
  for (const { s, url } of targets) {
    const done = assets[s.id]?.post === url ? "captured" : "not captured yet";
    console.log(`\n${s.id} (${done}): ${url}`);
    if (platformOf(url)?.refuse) { console.log(`  ${platformOf(url).refuse}: save a screenshot as assets/${s.id}.post.png yourself`); continue; }
    try { const p = await lookup(url); console.log(`  ${p.author} on ${p.platform}${p.date ? `, ${p.date}` : ""}: ${inPicture(p.text) ? "a picture (its words are read when it is captured)" : `"${p.text.slice(0, 280)}${p.text.length > 280 ? "…" : ""}"`}${s.post_quote ? `\n  highlight: "${s.post_quote}", as the narrator says ${s.post_say || s.quote ? `"${s.post_say || s.quote}"` : "the line on screen"}` : ""}`); }
    catch (e) { console.warn(`${s.id}: ${e.message}`); }
  }
  console.log(`\n${targets.length} post(s). Nothing captured. If they are right: node tools/approve.mjs posts --project ${path.relative(root, project)}\nthen: node tools/assets/social.mjs --project ${path.relative(root, project)} --capture`);
  process.exit(0);
}
const mine = (s) => s.post_own && fs.existsSync(path.join(dir, `${s.id}.post.png`)); // your own screenshot: nothing is fetched
requireDownloads(project, targets.filter(({ s, url }) => assets[s.id]?.post !== url && !mine(s)).map(({ s, url }) => ({ key: postKey(s.id, url), scene: s.id, title: url })), "posts");
const browser = await chromium.launch({ executablePath: chromePath() });
const credits = [];
for (const { s, url } of targets) {
  const name = `${s.id}.post.png`, file = path.join(dir, name);
  let info = { platform: platformOf(url)?.name ?? "web", author: "", date: "" };
  try {
    if (!mine(s) && !(platformOf(url)?.refuse && fs.existsSync(file))) info = await capture(browser, url, file);
  } catch (e) { console.warn(`${s.id}: ${e.message}`); if (!fs.existsSync(file)) continue; }
  // Highlight the quoted words where they appear in the post (text or image), found by on-device OCR.
  const phrase = (s.post_quote || s.quote || "").replace(/^["“'‘]|["”'’]$/g, "");
  let highlights = [];
  if (phrase) {
    const boxes = locate(ocrPage(file), phrase);
    if (boxes) {
      // Timed to the words the narrator says: a translation in the scene's quoted on-screen text, else the quote.
      const spoken = s.post_say || s.quote || (s.on_screen_text ?? []).map((t) => t.trim().match(/^["“'‘](.+?)["”'’]?\.?["”'’]?$/)?.[1]).find(Boolean) || phrase;
      const say = spoken.replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean).slice(0, 4).join(" ");
      highlights = boxes.map((b, i) => (i === 0 ? { box: b, say } : b));
    } else if (s.post_check) {
      // Planned from a note nobody could check against the platform: without the words in the picture it is not used.
      console.warn(`${s.id}: the post does not show "${phrase}", so it is not used; the scene stays a quote card (${name} is kept for a look)`);
      continue;
    } else console.warn(`${s.id}: "${phrase}" not found in the captured post; no highlight (set "post_quote" to the words as posted)`);
  }
  const who = s.post_by || (info.author ? `${info.author} on ${info.platform}` : info.platform);
  assets[s.id] = { images: [name], credit: `Post by ${who}${info.date ? `, ${info.date}` : ""}`, post: url, ...(highlights.length ? { highlights } : {}) };
  credits.push(`- ${s.id}: post by ${who}${info.date ? `, ${info.date}` : ""}. ${url}`);
  console.log(`${s.id}: ${info.platform} post captured -> assets/${name}${highlights.length ? `, highlight on "${phrase}"` : ""}`);
  log.approval({ step: s.id, file: name, kind: "post", source: url, licence: "public post, quoted", mb: +(fs.statSync(file).size / 1048576).toFixed(2) });
  log.step(s.id, { out: `assets/${name}`, data: { platform: info.platform, url, highlighted: highlights.length > 0 } });
}
await browser.close();
fs.writeFileSync(path.join(dir, "assets.json"), JSON.stringify(assets, null, 1));
if (credits.length) {
  const cf = path.join(dir, "CREDITS.md");
  const old = fs.existsSync(cf) ? fs.readFileSync(cf, "utf8") : "# Image credits (for the video description)\n\n";
  const keep = old.split("\n").filter((l) => !credits.some((c) => l.startsWith(c.split(":")[0] + ":")));
  fs.writeFileSync(cf, keep.join("\n").replace(/\n*$/, "\n") + credits.join("\n") + "\n");
}
