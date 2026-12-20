// A key of yours: from the environment, else from .env. It is only ever sent as a header, so it is in no address, log or error.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env");
export function keyOf(name) {
  if (name in process.env) return process.env[name].trim() || undefined;
  return fs.existsSync(FILE) ? fs.readFileSync(FILE, "utf8").match(new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*["']?([^"'\\s#]+)`, "m"))?.[1] : undefined;
}
