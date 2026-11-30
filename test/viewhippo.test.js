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

// viewhippo.test.js — window.hippoViewer, over a stand-in for the app: what
// ViewHippo can rely on (hippoherd's features/viewhippo-app-build-brief.md,
// "The viewer API").

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { FORMATS, createHippoViewer, host, installHippoViewer } from "../src/js/viewhippo.js";

/** What the API needs from the app, recorded. */
function fakeApp(text = "") {
  return {
    text,
    mode: "system",
    loads: [],
    abouts: 0,
    load(t, name) {
      this.loads.push({ text: t, name });
      this.text = t;
    },
    setTheme(mode) {
      this.mode = mode;
    },
    showAbout() {
      this.abouts++;
    },
  };
}

describe("formats", () => {
  test("markdown in, markdown out, as the brief's table has them", () => {
    assert.deepEqual(createHippoViewer(fakeApp()).formats, { reads: ["markdown"], writes: ["markdown"] });
    assert.deepEqual(FORMATS, { reads: ["markdown"], writes: ["markdown"] });
  });

  test("survive the host's structured clone", () => {
    const { formats } = createHippoViewer(fakeApp());
    assert.deepEqual(structuredClone(formats), formats);
  });
});

describe("load / getText", () => {
  test("load replaces the document, and getText round-trips it", async () => {
    const app = fakeApp("old");
    const viewer = createHippoViewer(app);
    const text = "# Notes\n\n- [ ] a task\n";
    await viewer.load(text, { name: "notes.md" });
    assert.deepEqual(app.loads, [{ text, name: "notes.md" }]);
    assert.equal(viewer.getText(), text);
  });

  test("with no name, it is untitled.md", async () => {
    const app = fakeApp();
    await createHippoViewer(app).load("x");
    assert.equal(app.loads[0].name, "untitled.md");
  });

  test("load resolves to nothing for the host to clone", async () => {
    assert.equal(await createHippoViewer(fakeApp()).load("x"), undefined);
  });
});

describe("exportAs", () => {
  test("markdown: the text as it is, nothing dropped", () => {
    const text = "*a* <b>raw</b>\n\n$x^2$\n";
    const out = createHippoViewer(fakeApp(text)).exportAs("markdown");
    assert.deepEqual(out, { text, dropped: [] });
    assert.deepEqual(structuredClone(out), out);
  });

  test("anything else is refused, pointing at the Export menu", () => {
    assert.throws(() => createHippoViewer(fakeApp("x")).exportAs("html"), /Export menu/);
  });
});

describe("setTheme / showAbout", () => {
  test("setTheme drives the mode, and refuses an unknown one", () => {
    const app = fakeApp();
    const viewer = createHippoViewer(app);
    for (const mode of ["dark", "light", "system"]) {
      viewer.setTheme(mode);
      assert.equal(app.mode, mode);
    }
    assert.throws(() => viewer.setTheme("sepia"), /Unknown mode/);
    assert.equal(app.mode, "system");
  });

  test("showAbout opens the app's About, and returns nothing", () => {
    const app = fakeApp();
    assert.equal(createHippoViewer(app).showAbout(), undefined);
    assert.equal(app.abouts, 1);
  });
});

describe("installHippoViewer", () => {
  test("sets hippoViewer before announcing hippoviewer-ready", () => {
    const target = new EventTarget();
    let seen = null;
    target.addEventListener("hippoviewer-ready", () => {
      seen = target.hippoViewer;
    });
    installHippoViewer(fakeApp(), target);
    assert.equal(typeof seen?.load, "function");
    assert.equal(seen, target.hippoViewer);
  });
});

describe("host", () => {
  test("is null without ViewHippo's bridge: a browser tab, or MarkHippo's own desktop app", () => {
    assert.equal(host, null);
  });
});
