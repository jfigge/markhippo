/*
 * Copyright 2026 Jason Figge
 *
 * This file is part of MarkHippo.
 *
 * MarkHippo is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option)
 * any later version.
 *
 * MarkHippo is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
 * FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
 * more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with MarkHippo. If not, see <https://www.gnu.org/licenses/>.
 */

// desktop-debug.mjs — the desktop app, following the source (`make debug`).
//
// It runs the shell on src/ and watches the files:
//
//   src/            the page: every window reloads
//   electron/*.js   the shell: it restarts, once it has asked about any
//                   unsaved changes, and reopens the document
//
// The shell does both itself, when told to over Node's IPC channel ("reload",
// "restart": followDebugger in main.js), and says when it is up ("ready") and
// when it is going to be started again ("restarting"). A shell that does not
// parse is not started; one that fails as it starts is replaced at the next
// edit.

import { spawn, spawnSync } from "node:child_process";
import { readdirSync, watch } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(repo, "src");
const electronDir = path.join(repo, "electron");
// The Electron binary itself, as in desktop-smoke.mjs.
const electron = createRequire(path.join(electronDir, "package.json"))("electron");

// A save is several events, and a checkout many files: they are gathered for
// this long, and acted on once.
const GATHER_MS = 150;

const PAGE_FILE = /\.(m?js|css|html|svg|png|woff2|json)$/i;
const SHELL_FILE = /\.js$/i;

const log = (message) => console.log(`[debug] ${message}`);

// ── The app ──────────────────────────────────────────────────────────────────

let child = null;
let stopping = false;

function start() {
  const app = spawn(electron, [electronDir], {
    env: { ...process.env, MARKHIPPO_WEB_DIR: srcDir },
    stdio: ["inherit", "inherit", "inherit", "ipc"],
  });
  child = { app, ready: false, restart: false };
  const self = child;
  app.on("message", (message) => {
    if (message === "ready") self.ready = true;
    if (message === "restarting") {
      self.restart = true;
      // A Ctrl-C before this was answered Cancel.
      stopping = false;
    }
  });
  app.on("error", (err) => {
    console.error(`[debug] Electron could not be run: ${err.message}`);
    process.exit(1);
  });
  app.on("exit", (code, signal) => {
    child = null;
    if (stopping) process.exit(0);
    if (self.restart) return start();
    if (code !== 0) {
      log(`the app ended (${signal ?? `code ${code}`}); waiting for an edit to electron/ to start it again`);
      return;
    }
    if (!self.ready) {
      console.error("[debug] The app quit as it started: another MarkHippo is probably running with the same profile.");
      console.error("[debug] Quit it, or give this one its own: MARKHIPPO_USER_DATA=/some/folder make debug");
      process.exit(1);
    }
    process.exit(0);
  });
}

function tell(message) {
  if (child?.app.connected) child.app.send(message);
}

function restart() {
  if (!child) start();
  else if (child.ready) tell("restart");
  else {
    // It failed as it started, and sits behind Electron's error dialog.
    child.restart = true;
    child.app.kill("SIGKILL");
  }
}

// ── The files ────────────────────────────────────────────────────────────────

let pageChanged = false;
const shellChanged = new Set();
let timer = null;

// Node's own check; prints what is wrong.
const parses = (file) => spawnSync(process.execPath, ["--check", file], { stdio: ["ignore", "ignore", "inherit"] }).status === 0;

function act() {
  const page = pageChanged;
  const shell = [...shellChanged];
  pageChanged = false;
  shellChanged.clear();
  if (shell.length > 0) {
    // All of it: an earlier edit may have left another file broken.
    const broken = readdirSync(electronDir).filter((name) => SHELL_FILE.test(name) && !parses(path.join(electronDir, name)));
    if (broken.length === 0) {
      log(`electron/ changed (${shell.join(", ")}): restarting`);
      restart();
      return;
    }
    log(`not restarted: ${broken.join(", ")} would not parse`);
  }
  if (page && child?.ready) {
    log("src/ changed: reloading");
    tell("reload");
  }
}

function gather() {
  clearTimeout(timer);
  timer = setTimeout(act, GATHER_MS);
}

const isHidden = (name) => path.basename(name).startsWith(".");

// Not every system names the file that changed: then any may have.
watch(srcDir, { recursive: true }, (_event, name) => {
  if (name && (isHidden(name) || !PAGE_FILE.test(name))) return;
  pageChanged = true;
  gather();
});

// Not its folders: node_modules is in there.
watch(electronDir, (_event, name) => {
  if (name && (isHidden(name) || !SHELL_FILE.test(name))) return;
  shellChanged.add(name ?? "main.js");
  gather();
});

// ── Stopping ─────────────────────────────────────────────────────────────────

// Ctrl-C reaches the app as well, from the terminal, and it asks about unsaved
// changes: this waits for it. A second Ctrl-C does not.
function stop(signal) {
  if (!child) process.exit(0);
  if (stopping) child.app.kill("SIGKILL");
  else if (signal !== "SIGINT") child.app.kill(signal);
  stopping = true;
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(signal));

log("watching src/ and electron/ — Ctrl-C, or quit the app, to stop");
start();
