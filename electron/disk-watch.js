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

// disk-watch.js — one open document's file: noticing that another program
// changed, deleted or moved it, and keeping track of what was decided.
//
// It watches, reads and compares; what is offered to the user and done to the
// text is the page's (its disk/disk-state.js), and what Save asks is main.js's.
// Each finding is sent to the page with a number, `rev`:
//
//   { rev, kind: "changed", base, text, mergeable, readOnly, ignored }
//   { rev, kind: "gone", base }
//   { rev, kind: "clear" }          settled, with nothing to decide
//
// and the page answers with resolve(rev, how). `base` is the document's saved
// text, which its unsaved changes are changes from: settling a change moves it
// on to what is on disk. Text is compared and sent without a byte-order mark
// and with LF line ends, which is how the editors hold it.
//
// The file's attributes are polled: that finds a file replaced by a rename
// (how most editors save) and one on a network drive, which change events do
// not. main.js calls check() as well, when its window comes to the front.
//
// The same file in ViewHippo and in MarkHippo's desktop app (but for the
// licence note). No Electron; the file system and the waiting can be replaced,
// for the tests.
"use strict";

const nodeFs = require("node:fs");

const POLL_MS = 1000;
// A file is read only once it has held still this long: a program writing in
// place empties it first.
const SETTLE_MS = 120;
const SETTLE_TRIES = 10;
// An empty file gets longer: far more often half-written than emptied.
const EMPTY_MS = 1000;
// A file replaced by rename is missing for a moment; one that is missing for
// this long has gone.
const GONE_MS = 2000;
// One that cannot be read now (a network drive away, say) is tried again.
const RETRY_MS = 3000;
// Findings the page may still answer about.
const KEEP_REVS = 16;

const toLF = (text) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

/** A file's bytes as text, and whether they are the UTF-8 they should be. */
function decode(bytes) {
  try {
    return { text: toLF(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), valid: true };
  } catch {
    return { text: toLF(new TextDecoder("utf-8").decode(bytes)), valid: false };
  }
}

const sameStat = (a, b) =>
  a && b && a.ino === b.ino && a.dev === b.dev && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;

const isMissing = (err) => err && (err.code === "ENOENT" || err.code === "ENOTDIR");

class DiskWatch {
  /**
   * @param host {
   *   getBase()           the document's saved text
   *   setBase(text)       it has moved on
   *   tell(message)       to the page (above)
   *   changed()           what is pending or settled has changed (the tab's marker, …)
   *   isReadOnly?(file)   resolves whether it can no longer be written
   *   denied?()           the file may not be read: resolves true to try again
   * }
   */
  constructor(host, { fs = nodeFs, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), later = setTimeout, cancel = clearTimeout, now = Date.now } = {}) {
    Object.assign(this, { host, fs, sleep, later, cancel, now });
    this.file = null;
    this.turn = 0; // each attach and detach begins another
    this.known = null; // the text on disk that the saved text goes with
    this.knownValid = true;
    this.stat = null; // as last read
    this.rev = 0;
    this.pending = null; // { rev, kind, text, valid, readOnly, ignored }
    this.sent = new Map(); // rev → the change it was
    this.history = null; // the last settled change, for Undo
    this.missingSince = null;
    this.timer = null;
    this.queue = Promise.resolve();
    this.listener = () => this.check();
  }

  /** Watch `file`, whose content (bytes, or text) the document now has. */
  attach(file, content) {
    this.detach();
    this.file = file;
    const { text, valid } = typeof content === "string" ? { text: toLF(content), valid: true } : decode(content);
    this.known = text;
    this.knownValid = valid;
    this.fs.watchFile(file, { interval: POLL_MS, persistent: false }, this.listener);
    this.settle();
    // It may have changed since it was read.
    return this.check();
  }

  detach() {
    // With the listener: another document may be watching the same file.
    if (this.file) this.fs.unwatchFile(this.file, this.listener);
    this.turn++;
    this.cancel(this.timer);
    this.timer = null;
    this.file = null;
    this.known = null;
    this.stat = null;
    this.missingSince = null;
    this.history = null;
    this.sent.clear();
    this.pending = null;
  }

  /** One at a time, so that a file being saved is not found half-written. */
  run(fn) {
    const result = this.queue.then(fn);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Look at the file. `force`: say what is found again, ignored or not (Sync). */
  check({ force = false } = {}) {
    return this.run(() => this.look({ force })).catch((err) => console.error(`[disk] ${this.file}:`, err));
  }

  async look({ force = false } = {}) {
    const { file, turn } = this;
    if (!file) return;
    const found = await this.read(file, force);
    // Another file meanwhile, or none, or this one opened again.
    if (turn !== this.turn || found.same) return;
    this.cancel(this.timer);
    this.timer = null;
    if (found.error) {
      this.again(RETRY_MS);
      return;
    }
    if (found.missing) {
      this.stat = null;
      this.missingSince ??= this.now();
      if (this.pending?.kind === "gone") return;
      const left = this.missingSince + GONE_MS - this.now();
      if (left > 0) this.again(left);
      else this.find({ kind: "gone" });
      return;
    }
    this.missingSince = null;
    this.stat = found.stat;
    const { text, valid } = found;
    const readOnly = Boolean(await this.host.isReadOnly?.(file));
    if (turn !== this.turn) return;
    if (text === this.known) {
      if (this.pending || force) this.settle();
      return;
    }
    const { pending } = this;
    if (!force && pending?.kind === "changed" && pending.text === text && pending.readOnly === readOnly) return;
    this.find({ kind: "changed", text, valid, readOnly });
  }

  again(ms) {
    this.cancel(this.timer);
    this.timer = this.later(() => this.check(), ms);
    this.timer?.unref?.();
  }

  // { text, valid, stat }, { same }, { missing } or { error }.
  async read(file, force) {
    let emptied = false;
    let tried = false;
    for (let k = 0; k < SETTLE_TRIES; k++) {
      try {
        const before = await this.fs.promises.stat(file);
        if (!before.isFile()) return { error: new Error("not a file") };
        if (!force && k === 0 && sameStat(before, this.stat)) return { same: true };
        await this.sleep(SETTLE_MS);
        const bytes = await this.fs.promises.readFile(file);
        const after = await this.fs.promises.stat(file);
        if (!sameStat(before, after) || bytes.length !== after.size) continue;
        if (bytes.length === 0 && !emptied && this.known !== "") {
          emptied = true;
          await this.sleep(EMPTY_MS);
          continue;
        }
        return { ...decode(bytes), stat: after };
      } catch (err) {
        if (isMissing(err)) return { missing: true };
        if ((err.code === "EPERM" || err.code === "EACCES") && !tried && (await this.host.denied?.())) {
          tried = true;
          continue;
        }
        return { error: err };
      }
    }
    return { error: new Error("it is still being written") };
  }

  // ── What was found ─────────────────────────────────────────────────────────

  find(what) {
    this.pending = { ...what, ignored: false };
    this.send();
    this.host.changed();
  }

  send() {
    const { pending } = this;
    pending.rev = ++this.rev;
    const base = toLF(this.host.getBase());
    if (pending.kind === "gone") {
      this.host.tell({ rev: pending.rev, kind: "gone", base });
      return;
    }
    this.sent.set(pending.rev, { text: pending.text, valid: pending.valid, readOnly: pending.readOnly });
    for (const rev of this.sent.keys()) if (rev <= this.rev - KEEP_REVS) this.sent.delete(rev);
    this.host.tell({
      rev: pending.rev,
      kind: "changed",
      base,
      text: pending.text,
      mergeable: this.mergeable(),
      readOnly: pending.readOnly,
      ignored: pending.ignored,
    });
  }

  // A merge is of two versions of one text. It is not one if either is not
  // text, nor if the page changed what it was given as it opened it.
  mergeable() {
    return this.pending.valid && this.knownValid && toLF(this.host.getBase()) === this.known;
  }

  /** The page was loaded again: it knows nothing of what is pending. */
  resend() {
    this.history = null;
    if (this.pending) this.send();
  }

  // Nothing to decide (any more).
  settle() {
    this.pending = null;
    this.history = null;
    this.host.tell({ rev: ++this.rev, kind: "clear" });
    this.host.changed();
  }

  // ── What was decided ───────────────────────────────────────────────────────

  /** The page's answer about the change numbered `rev`. */
  resolve(rev, how) {
    const change = this.sent.get(rev);
    if (!change) return;
    if (how === "ignore") {
      if (this.pending?.rev === rev) this.pending.ignored = true;
      this.host.changed();
      return;
    }
    if (how === "undo") {
      if (this.history?.rev !== rev) return;
      this.known = this.history.known;
      this.knownValid = this.history.knownValid;
      this.host.setBase(this.history.base);
      this.history = null;
      // As it was before: the change, still to be decided.
      if (!this.pending) this.find({ kind: "changed", ...change });
      else this.send();
      return;
    }
    if (!["reload", "disk", "merge", "mine", "same"].includes(how)) return;
    this.accept(change, rev);
    if (this.pending?.rev === rev) this.pending = null;
    // Found since, against the old base.
    else if (this.pending) this.send();
    this.host.changed();
  }

  accept({ text, valid }, rev) {
    this.history = { rev, base: this.host.getBase(), known: this.known, knownValid: this.knownValid };
    this.known = text;
    this.knownValid = valid;
    this.host.setBase(text);
  }

  // ── Save ───────────────────────────────────────────────────────────────────

  /** Look now: the change Save would write over, or null. */
  async beforeSave() {
    await this.check();
    const { pending } = this;
    if (pending?.kind !== "changed") return null;
    return { rev: pending.rev, base: toLF(this.host.getBase()), text: pending.text, mergeable: this.mergeable() };
  }

  /** Save merged the change into the text: what is on disk is now the base. */
  merged(rev) {
    const change = this.sent.get(rev);
    if (!change) return;
    this.accept(change, rev);
    if (this.pending?.rev === rev) this.pending = null;
    this.host.changed();
  }

  /**
   * Save over the watched file: `write()`, unless a change other than
   * `seen` (a rev, or null) has been found since it was asked about.
   * Answers whether it wrote.
   */
  save(text, seen, write) {
    return this.run(async () => {
      await this.look();
      const { pending } = this;
      if (pending?.kind === "changed" && pending.rev !== seen && pending.text !== toLF(text)) return false;
      await write();
      this.known = toLF(text);
      this.knownValid = true;
      this.missingSince = null;
      this.cancel(this.timer);
      this.stat = await this.fs.promises.stat(this.file).catch(() => null);
      this.host.setBase(text);
      this.settle();
      return true;
    });
  }
}

module.exports = { DiskWatch, decode, toLF, GONE_MS };
