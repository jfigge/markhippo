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

/*
 * diff-layout.js — the Diff layout: the document in the editor, and beside it
 * another text it is compared with, pasted, typed or loaded — or the version
 * on disk, when the open file has changed there (disk/disk-state.js).
 *
 * The left pane is the page's own editor, so nothing about the document
 * differs in Diff: it is edited, undone and saved as ever. Under each pane's
 * coloured text lies a second copy of it (source-highlight.js again, its
 * text transparent) that carries the marks: a background on each line that
 * differs, a stronger one on the words that do. Being the same text laid out
 * the same way, it wraps exactly as the text above it does.
 *
 * Prose wraps, so the two sides cannot be lined up row for row with gaps, as
 * JsonHippo's and YamlHippo's are. The panes scroll together instead, level
 * at every line they share.
 */

import { EditorView } from "./editor-view.js";
import { SourceHighlight } from "./source-highlight.js";
import { debounce } from "./debounce.js";
import { compareTexts, matchedLines } from "./diff/words.js";
import { scrollMap } from "./nav/scroll-map.js";

const DIFF_DELAY_MS = 300;

export class DiffLayout {
  // `editor`: the page's EditorView. `root`: the element holding both panes
  // and the bar. `highlight(text)`: the colours of a text. `note(message)`:
  // the status bar. `onRight()`: the text on the right changed.
  constructor({ editor, root, highlight, note, onRight = () => {} }) {
    const $ = (id) => root.querySelector(`#${id}`);
    this.editor = editor;
    this.highlightOf = highlight;
    this.note = note;
    this.onRight = onRight;
    this.on = false;
    this.comparing = null; // the version on disk, while that is what is on the right
    this.changes = [];
    this.at = -1; // the change last stepped to
    this.map = null;
    this.expect = new Map();

    this.title = $("mh-diff-title");
    this.count = $("mh-diff-count");
    this.prev = $("mh-diff-prev");
    this.next = $("mh-diff-next");
    this.undoButton = $("mh-diff-undo");
    this.fileInput = $("mh-diff-file");
    this.replaced = null; // what was on the right before the version on disk

    this.right = new EditorView($("mh-diff-source"), {
      highlight: $("mh-diff-highlight"),
      scroller: $("mh-diff-scroll"),
      onChange: () => {
        this.keepReplaced(null);
        this.soon();
        this.onRight();
      },
    });
    this.marks = { left: new SourceHighlight($("mh-diff-marks-left")), right: new SourceHighlight($("mh-diff-marks-right")) };
    this.soon = debounce(() => this.compare(), DIFF_DELAY_MS);

    for (const [from, to, direction] of [
      [editor.scroller, this.right.scroller, "forward"],
      [this.right.scroller, editor.scroller, "backward"],
    ]) {
      from.addEventListener("scroll", () => this.scrolled(from, to, direction), { passive: true });
    }
    const resized = new ResizeObserver(() => (this.map = null));
    resized.observe(editor.scroller);
    resized.observe(this.right.scroller);

    this.prev.addEventListener("click", () => this.step(-1));
    this.next.addEventListener("click", () => this.step(1));
    $("mh-diff-load").addEventListener("click", () => this.fileInput.click());
    $("mh-diff-clear").addEventListener("click", () => {
      this.setRight("");
      this.right.focus();
    });
    this.undoButton.addEventListener("click", () => this.setRight(this.replaced));
    this.fileInput.addEventListener("change", async () => {
      const file = this.fileInput.files[0];
      this.fileInput.value = "";
      if (!file) return;
      this.setRight((await file.text()).replace(/^\uFEFF/, ""));
      this.title.textContent = file.name;
    });
    root.addEventListener("keydown", (e) => {
      if (!this.on || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      this.step(e.key === "ArrowDown" ? 1 : -1);
    });
  }

  // The layout was chosen, or left.
  show(on) {
    if (on === this.on) return;
    this.on = on;
    if (on) this.compare();
    else this.soon.cancel();
  }

  // The document changed.
  edited() {
    if (!this.on) return;
    // At once, so the marks under the text never lag it; what differs, soon.
    this.marks.left.edit(this.editor.value);
    this.map = null;
    this.soon();
  }

  setRight(text, title = "Compare with") {
    this.comparing = null;
    this.keepReplaced(null);
    this.right.setValue(text);
    this.title.textContent = title;
    this.onRight();
    if (this.on) this.compare();
  }

  keepReplaced(text) {
    this.replaced = text;
    this.undoButton.hidden = text === null;
  }

  // ── The version on disk ──────────────────────────────────────────────────

  openCompare(disk) {
    const before = this.comparing === null && this.right.value.trim() !== "" ? this.right.value : this.replaced;
    this.setRight(disk, "On disk");
    this.comparing = disk;
    this.keepReplaced(before);
  }

  // It changed there again: follow it, unless the user has changed the pane.
  compareChanged(disk) {
    if (this.comparing === null) return;
    if (this.right.value !== this.comparing) {
      this.note("The file changed on disk again: Compare shows it");
      return;
    }
    const kept = this.replaced;
    this.setRight(disk, "On disk");
    this.comparing = disk;
    this.keepReplaced(kept);
  }

  compareEnded() {
    if (this.comparing === null) return;
    this.comparing = null;
    this.title.textContent = "Compare with";
  }

  // ── Comparing ────────────────────────────────────────────────────────────

  compare() {
    this.soon.cancel();
    if (!this.on) return;
    const left = this.editor.value;
    const right = this.right.value;
    this.right.highlight(right, this.highlightOf(right));
    // Nothing to compare with yet: an empty pane is not a difference.
    const empty = right === "";
    const found = empty ? { changes: [], left: [], right: [] } : compareTexts(left, right);
    this.changes = found.changes;
    this.mark("left", left, found.left);
    this.mark("right", right, found.right);
    this.at = -1;
    this.map = null;
    this.empty = empty;
    this.showCount();
  }

  mark(side, text, segments) {
    const marks = this.marks[side];
    marks.update(text, segments);
    const lines = marks.pre.children;
    const kinds = new Map();
    for (const change of this.changes) {
      for (let k = change[side][0]; k < change[side][1]; k++) kinds.set(k, change.kind);
    }
    for (let k = 0; k < lines.length; k++) lines[k].className = kinds.has(k) ? `mh-dl mh-dl--${kinds.get(k)}` : "";
  }

  showCount() {
    const n = this.changes.length;
    this.prev.disabled = n === 0;
    this.next.disabled = n === 0;
    if (this.empty) this.count.textContent = "";
    else if (n === 0) this.count.textContent = "No differences";
    else if (this.at >= 0) this.count.textContent = `${this.at + 1} / ${n}`;
    else this.count.textContent = n === 1 ? "1 difference" : `${n} differences`;
  }

  step(by) {
    const n = this.changes.length;
    if (n === 0) return;
    this.at = this.at < 0 ? (by > 0 ? 0 : n - 1) : (this.at + by + n) % n;
    const { left, right } = this.changes[this.at];
    this.place(this.editor, left[0]);
    this.place(this.right, right[0]);
    this.showCount();
  }

  // Bring 0-based `line` a third of the way down a pane, without syncing that
  // scroll back over the other.
  place(view, line) {
    const { scroller } = view;
    scroller.scrollTop = Math.max(0, view.lineTop(line + 1) - scroller.clientHeight / 3);
    this.expect.set(scroller, scroller.scrollTop);
  }

  // ── Scrolling together ───────────────────────────────────────────────────

  scrolled(from, to, direction) {
    if (!this.on) return;
    const expected = this.expect.get(from);
    if (expected !== undefined) {
      this.expect.delete(from);
      if (Math.abs(from.scrollTop - expected) < 2) return;
    }
    const top = Math.round(this.measure()[direction](from.scrollTop));
    if (Math.abs(to.scrollTop - top) < 1) return;
    to.scrollTop = top;
    this.expect.set(to, to.scrollTop);
  }

  measure() {
    if (!this.map) {
      const end = (s) => Math.max(0, s.scrollHeight - s.clientHeight);
      const pairs = this.empty ? [] : matchedLines(this.changes, this.editor.lineCount(), this.right.lineCount());
      this.map = scrollMap(
        pairs.map(([l, r]) => [this.editor.lineTop(l + 1), this.right.lineTop(r + 1)]),
        end(this.editor.scroller),
        end(this.right.scroller),
      );
    }
    return this.map;
  }
}
