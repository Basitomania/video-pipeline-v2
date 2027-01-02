#!/usr/bin/env node
// The 3D scenes you said you want, over every film: what to build next. Reads only.
//
//   node tools/render3d/wanted.mjs                        every film
//   node tools/render3d/wanted.mjs --project projects/<p>  one film
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ideasOf } from "../lib/target.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), i = process.argv.indexOf("--project"), one = i > 0 && process.argv[i + 1];
const films = one ? [path.resolve(one)] : fs.existsSync(path.join(root, "projects")) ? fs.readdirSync(path.join(root, "projects")).map((d) => path.join(root, "projects", d)).filter((d) => fs.existsSync(path.join(d, "ideas3d.json"))) : [];
let n = 0;
for (const f of films) for (const x of ideasOf(f).filter((x) => x.state === "wanted")) {
  n++; console.log(`${x.title}  (${path.basename(f)}${x.shot ? `, ${x.shot}` : ", its shot is gone"})\n  shows:   ${x.shows}${x.evidence ? `\n  from:    ${x.evidence}` : ""}\n  known:   ${x.known || "nothing"}${x.fact_ids.length ? ` [${x.fact_ids.join(" ")}]` : ""}\n  guessed: ${x.guessed || "nothing"}\n  also for: ${x.reuse || "this film only"}\n`);
}
console.log(n ? `${n} wanted` : "Nothing is wanted yet: choose on the Studio's Script agent page, under Screen time and 3D.");
