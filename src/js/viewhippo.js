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
 * viewhippo.js — window.hippoViewer, the API ViewHippo drives MarkHippo
 * through.
 *
 * ViewHippo is the herd's desktop app, built in the hippoherd repository (the
 * contract is its features/viewhippo-app-build-brief.md). It hosts this page
 * as it is, with ?host=viewhippo, and calls these methods with
 * executeJavaScript: there is no Electron, IPC or Node here, and in a browser
 * tab nothing calls them. MarkHippo's own desktop app is a different shell,
 * with its own bridge (desktop.js), and does not use this.
 *
 * The host's view of the document is the markdown, exactly as Save should
 * write it. ViewHippo converts nothing to or from Markdown, so exportAs
 * hands back the text as it is: HTML, PDF and the rest stay MarkHippo's own
 * Export menu.
 *
 * Every method returns plain data, which the host gets a copy of.
 */

import { VIEW_MODES, isViewMode } from "./view-mode.js";

export const FORMATS = { reads: ["markdown"], writes: ["markdown"] };
export const MODES = ["system", "light", "dark"];
export { VIEW_MODES };

/**
 * The API over an app with load(text, name, { readOnly }), a `text` getter,
 * setTheme(mode), showAbout(), and the layout: a `viewMode` getter,
 * setViewMode(mode) and setReadOnly(on).
 */
export function createHippoViewer(app) {
  return {
    formats: { reads: [...FORMATS.reads], writes: [...FORMATS.writes] },

    /**
     * Replace the document. Resolves once it is shown. `readOnly`: the file
     * cannot be written — it opens in View, and cannot be edited.
     */
    async load(text, { name = null, readOnly = false } = {}) {
      await app.load(String(text), name || "untitled.md", { readOnly: Boolean(readOnly) });
    },

    getText() {
      return app.text;
    },

    /** Markdown is all MarkHippo writes here, and any text is markdown. */
    exportAs(format) {
      if (!FORMATS.writes.includes(format)) {
        throw new Error(`MarkHippo can't export ${format} here: use its Export menu for HTML, PDF and the rest.`);
      }
      return { text: app.text, dropped: [] };
    },

    /** The light/dark mode; the palette (Themes) is MarkHippo's own. */
    setTheme(mode) {
      if (!MODES.includes(mode)) throw new Error(`Unknown mode "${mode}": use ${MODES.join(", ")}.`);
      app.setTheme(mode);
    },

    /**
     * Open the About dialog. Its way in, the brand hippo, is hidden while
     * ViewHippo's tab strip shows; the app offers Help → About instead.
     */
    showAbout() {
      app.showAbout();
    },

    /**
     * The layout (view-mode.js): "edit" (editor and preview), "text" (the
     * editor alone) or "view" (the preview alone) — ViewHippo's View menu.
     * The page tells the host when it changes, through viewModeChanged.
     */
    getViewMode() {
      return app.viewMode;
    },

    setViewMode(mode) {
      if (!isViewMode(mode)) throw new Error(`Unknown view "${mode}": use ${VIEW_MODES.join(", ")}.`);
      app.setViewMode(mode);
    },

    /** The file became writable, or stopped being: editing follows. */
    setReadOnly(on) {
      app.setReadOnly(Boolean(on));
    },
  };
}

/**
 * ViewHippo's bridge the other way (window.viewHippoHost, its
 * host-preload.js): what the app does for the page that a browser tab cannot.
 * MarkHippo takes the parts its own desktop app's bridge (desktop.js) also
 * gives: it says when the text changes, and the app saves exports where the
 * user chooses, prints, makes PDFs and loads the user's own plugins; and,
 * when it has it, viewModeChanged(mode) keeps its View menu in step with the
 * page's layout buttons. Null in
 * a browser tab, in MarkHippo's own desktop app, and in a ViewHippo without
 * the bridge.
 */
export const host = globalThis.viewHippoHost ?? null;

/** Publish the API on `target` and tell the host it is ready. Call once the app has started. */
export function installHippoViewer(app, target = window) {
  target.hippoViewer = createHippoViewer(app);
  target.dispatchEvent(new Event("hippoviewer-ready"));
}
