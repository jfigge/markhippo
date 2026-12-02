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

/**
 * find-editor.js — Find's target (find-bar.js) for an editor pane
 * (editor-view.js).
 *
 * The matches are the browser's highlights (find-dom.js) on the coloured copy
 * of the text that lies under the textarea, so they wrap as it does. Only
 * those on screen are drawn, and drawn again whenever the copy is.
 */

import { highlightRanges } from "./find-dom.js";
import { putText } from "./put-text.js";

export class EditorTarget {
  constructor(view) {
    this.view = view;
    this.matches = null;
    this.current = -1;
    this.starts = null; // { text, at: where each line starts }
    this.queued = false;
    view.scroller.addEventListener("scroll", () => this.schedule(), { passive: true });
    new MutationObserver(() => this.schedule()).observe(view.hl.pre, { childList: true, subtree: true, characterData: true });
    new ResizeObserver(() => this.schedule()).observe(view.scroller);
  }

  get text() {
    return this.view.value;
  }

  get readOnly() {
    return this.view.readOnly;
  }

  get selection() {
    return [this.view.el.selectionStart, this.view.el.selectionEnd];
  }

  selectedText() {
    return this.text.slice(...this.selection);
  }

  focus() {
    this.view.el.focus({ preventScroll: true });
  }

  select(start, end) {
    this.view.el.setSelectionRange(start, end);
    this.reveal(start);
    this.view.reportCursor();
  }

  reveal(offset) {
    const { scroller, hl } = this.view;
    if (hl.text !== this.text) return;
    const rect = hl.caretRect(offset);
    if (!rect) return;
    const box = scroller.getBoundingClientRect();
    if (rect.top < box.top + rect.height || rect.bottom > box.bottom - rect.height) {
      scroller.scrollTop += rect.top - box.top - scroller.clientHeight / 3;
    }
  }

  // ── Replacing ────────────────────────────────────────────────────────────

  replace(start, end, insert) {
    this.put(start, end, insert);
  }

  replaceAll({ from, to, insert }) {
    const { el, scroller } = this.view;
    const { selectionStart } = el;
    const { scrollTop } = scroller;
    this.put(from, to, insert);
    const caret = Math.min(selectionStart, this.text.length);
    el.setSelectionRange(caret, caret);
    scroller.scrollTop = scrollTop;
  }

  put(start, end, insert) {
    const { view } = this;
    // The caret is Find's to move, and to scroll to.
    view.quiet = true;
    putText(view.el, start, end, insert);
    view.autocomplete?.close();
    setTimeout(() => (view.quiet = false), 0);
  }

  // ── Marking ──────────────────────────────────────────────────────────────

  mark(matches, current) {
    this.matches = matches;
    this.current = current;
    if (matches) this.render();
    else highlightRanges([], null);
  }

  schedule() {
    if (this.queued || !this.matches) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.matches) this.render();
    });
  }

  render() {
    const { view, matches } = this;
    if (view.hl.text !== this.text) return;
    const at = this.lineStarts();
    const { scrollTop, clientHeight } = view.scroller;
    const first = at[view.lineAt(scrollTop) - 1] ?? 0;
    const last = at[view.lineAt(scrollTop + clientHeight)] ?? this.text.length + 1;
    const ranges = [];
    let current = null;
    for (let i = this.firstEndingFrom(first); i < matches.length && matches[i][0] < last; i++) {
      const range = this.range(...matches[i]);
      if (!range) continue;
      ranges.push(range);
      if (i === this.current) current = range;
    }
    highlightRanges(ranges, current);
  }

  firstEndingFrom(offset) {
    let lo = 0;
    let hi = this.matches.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.matches[mid][1] < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  lineStarts() {
    const { text } = this;
    if (this.starts?.text !== text) {
      const at = [0];
      for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) at.push(i + 1);
      this.starts = { text, at };
    }
    return this.starts.at;
  }

  // [start, end) in the coloured copy. A match of nothing shows as the
  // character it is before.
  range(start, end) {
    const from = this.place(start);
    const to = this.place(end > start ? end : start + 1);
    if (!from || !to) return null;
    const range = document.createRange();
    range.setStart(...from);
    range.setEnd(...to);
    return range;
  }

  place(offset) {
    const at = this.lineStarts();
    let lo = 0;
    let hi = at.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (at[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    const line = this.view.hl.pre.children[lo];
    if (!line) return null;
    let column = offset - at[lo];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (column <= node.length) return [node, column];
      column -= node.length;
    }
    return null;
  }
}
