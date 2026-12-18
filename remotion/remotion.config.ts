import { Config } from "@remotion/cli/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Use the headless Chrome Playwright already installed, instead of a second download.
const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
const shells = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort() : [];
const shell = shells.length ? path.join(cache, shells.at(-1)!, "chrome-headless-shell-mac-arm64", "chrome-headless-shell") : null;
if (shell && fs.existsSync(shell)) Config.setBrowserExecutable(shell);

Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(92);
Config.setCodec("h264");
// CRF 20 with still grain gives a YouTube-friendly 1080p file (roughly 5-10 Mbps).
Config.setCrf(20);
Config.setPixelFormat("yuv420p");

// WebGL for 3D terrain map shots: headless Chrome has no GPU path without ANGLE.
Config.setChromiumOpenGlRenderer("angle");
