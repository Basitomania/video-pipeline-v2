// The Studio on your phone. Off until you turn it on, and off again when the Studio is closed.
//
// The Studio itself answers only to this Mac. Turned on, it also listens on the Mac's own Wi-Fi or cable address, and on Tailscale's
// if you use that; never on a company VPN's. A phone gets in once it is paired: with a code shown on the Mac, good for five
// minutes, one phone and five tries. It then holds a key in a cookie; here only the key's fingerprint is kept.
//
//   studio/.phones.json   [{ id, name, key, at, seen, paid }]   never in Git
//
// Between the phone and the Mac nothing is encrypted on plain Wi-Fi (Tailscale does encrypt), so a phone may not spend money until
// you allow it, and what can be allowed is decided on the Mac alone.
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import { qr } from "./qr.mjs";

export class PhoneError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", COOKIE = "studio_phone", GOOD = 5 * 60e3, TRIES = 5, KEEP = 180 * 864e5;
const print = (x) => crypto.createHash("sha256").update(x).digest("hex");

const home = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
// The Mac's own addresses: Wi-Fi and cable, and Tailscale's network, which is known by the IPv6 range that is its alone.
export function addressesOf(net) {
  return Object.entries(net).flatMap(([name, l]) => { const four = (l ?? []).filter((x) => x.family === "IPv4" && !x.internal).map((x) => x.address), tail = (l ?? []).some((x) => x.address.toLowerCase().startsWith("fd7a:115c:a1e0:"));
    return tail ? four.map((address) => ({ address, tail: true })) : /^(en|eth|wl)/.test(name) ? four.filter(home).map((address) => ({ address, tail: false })) : []; });
}
const macName = () => { try { return `${execFileSync("scutil", ["--get", "LocalHostName"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim().toLowerCase()}.local`; } catch { return null; } };

// `at` is for the tests: a fixed address and port instead of the Mac's own.
export function phones({ file, port, handler, at = null, changed = () => {}, gone = () => {} }) {
  let on = false, code = null, problem = null, timer = null, name = null, list = []; const servers = new Map();
  try { list = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* none yet */ }
  const save = () => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 1), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
  const places = () => (at ? [{ address: at.split(":")[0], tail: false }] : addressesOf(os.networkInterfaces())), door = at ? Number(at.split(":")[1]) : port;
  // The Mac moves between networks: listen where it is now, and no longer where it was.
  const follow = () => {
    const now = on ? places() : [];
    for (const [a, s] of servers) if (!now.some((p) => p.address === a)) { servers.delete(a); s.close(); s.closeAllConnections(); changed(); }
    for (const { address } of now) if (!servers.has(address)) {
      const s = http.createServer(handler); s.maxConnections = 100; servers.set(address, s);
      s.on("error", (e) => { servers.delete(address); problem = e.code === "EADDRINUSE" ? `Port ${door} is taken on this network` : e.message; changed(); }); s.listen(door, address, () => { problem = null; changed(); });
    }
  };
  const live = () => (code && code.until > Date.now() && code.tries < TRIES ? code : (code = null)), find = (id) => { const d = list.find((x) => x.id === id); if (!d) throw new PhoneError("That phone is not on the list"); return d; };
  const keyIn = (cookie) => String(cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const who = (cookie) => { const k = keyIn(cookie); if (!on || !k) return null; const key = print(k), d = list.find((x) => x.key === key); if (!d || Date.now() - d.seen > KEEP) return null; if (Date.now() - d.seen > 60e3) { d.seen = Date.now(); save(); changed(); } return d; };
  const urls = () => { const l = places(), own = l.find((x) => !x.tail), tail = l.find((x) => x.tail), u = (h) => `http://${h}:${door}`; return { name: own && name && !at ? u(name) : null, number: own ? u(own.address) : null, tail: tail ? u(tail.address) : null }; };
  return {
    turn(yes) { on = !!yes; code = null; problem = null; name ??= macName(); clearInterval(timer); if (on) timer = setInterval(follow, 15e3).unref(); follow(); if (!on) list.forEach((d) => gone(d.id)); changed(); },
    // A new code takes the place of the last one.
    newCode() { if (!on) throw new PhoneError("Turn it on first"); code = { value: Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(""), until: Date.now() + GOOD, tries: 0 }; changed(); },
    pair(given, cookie, agent) {
      const c = live(); if (!on || !c) throw new PhoneError("There is no code to use now. Press “Add a phone” in the Studio on the Mac", 403);
      const say = String(given ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""); if (!crypto.timingSafeEqual(Buffer.from(print(say)), Buffer.from(print(c.value)))) { c.tries++; const left = !!live(); changed(); throw new PhoneError(left ? "That is not the code on the Mac" : "Too many wrong codes. Press “Add a phone” on the Mac again", 403); }
      code = null; const key = crypto.randomBytes(32).toString("base64url"), kind = agent?.match(/iPhone|iPad|Android/)?.[0], old = who(cookie), t = Date.now();
      if (old) Object.assign(old, { key: print(key), seen: t }); else list = [...list.filter((d) => t - d.seen < KEEP), { id: crypto.randomBytes(6).toString("hex"), name: kind === "Android" ? "Android phone" : kind ?? "Phone or computer", key: print(key), at: t, seen: t, paid: false }];
      save(); changed(); return `${COOKIE}=${key}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${KEEP / 1000}`;
    },
    who,
    // Only by these names: a website that points its own name at the Mac gets nothing.
    knows: (host) => on && [...places().map((p) => `${p.address}:${door}`), ...(name ? [`${name}:${door}`] : [])].includes(String(host ?? "").toLowerCase()),
    allow(id, paid) { find(id).paid = paid === true; save(); changed(); }, remove(id) { find(id); list = list.filter((d) => d.id !== id); save(); gone(id); changed(); },
    now() { const u = urls(), c = live(), way = (x) => x && { url: x, qr: c ? qr(`${x}/pair#${c.value}`).map((r) => r.map((d) => (d ? "1" : "0")).join("")) : null };
      return { here: "mac", on, problem, listening: servers.size > 0, code: c && { value: c.value, until: c.until }, ways: { name: way(u.name), number: way(u.number), tail: way(u.tail) }, phones: list.map(({ id, name, at, seen, paid }) => ({ id, name, at, seen, paid })).sort((a, b) => b.seen - a.seen) }; },
  };
}

// What a phone sees before it is paired, and all it can reach. The code comes with the QR code, after the #, which is never sent along.
export const PAIR_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>Studio</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#161514;color:#ece9e4;font:16px/1.5 -apple-system,system-ui,sans-serif}main{width:100%;max-width:22rem;padding:24px}h1{font-size:22px;margin:0 0 6px}p{margin:0 0 20px;color:#a39d95}label{display:block;font-size:14px;margin-bottom:6px}
input{width:100%;font:600 24px ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;padding:12px;border-radius:10px;border:1px solid #4a463f;background:#201f1d;color:inherit}button{width:100%;margin-top:14px;padding:14px;border:0;border-radius:10px;background:#ffda36;color:#161514;font-family:inherit;font-size:16px;font-weight:600}button:disabled{opacity:.5}input:focus-visible,button:focus-visible{outline:2px solid #ffda36;outline-offset:2px}#say{margin:14px 0 0;color:#f2948c;min-height:1.5em}
</style></head><body><main><h1>Pair with the Studio</h1><p>The code is on the Mac, in the Studio under “On your phone”.</p><form><label for="c">Code</label><input id="c" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="9" required><button>Pair this phone</button><p id="say" role="alert"></p></form></main><script>
const c=document.getElementById("c"),b=document.querySelector("button"),s=document.getElementById("say");c.value=location.hash.slice(1).replace(/[^A-Za-z0-9]/g,"").slice(0,8);history.replaceState(null,"","/pair");
document.querySelector("form").onsubmit=async(e)=>{e.preventDefault();b.disabled=true;s.textContent="";try{const r=await fetch("/pair",{method:"POST",headers:{"x-studio":"1","content-type":"application/json"},body:JSON.stringify({code:c.value})}),d=await r.json();if(r.ok)return location.replace("/");s.textContent=d.error}catch{s.textContent="The Mac is not answering"}b.disabled=false};
</script></body></html>`;
