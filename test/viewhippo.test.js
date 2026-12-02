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
import { FORMATS, createHippoViewer, host, diskHost, installHippoViewer } from "../src/js/viewhippo.js";

/** What the API needs from the app, recorded. */
function fakeApp(text = "") {
  return {
    text,
    mode: "system",
    viewMode: "edit",
    readOnly: false,
    loads: [],
    abouts: 0,
    load(t, name, options) {
      this.loads.push({ text: t, name, ...options });
      this.text = t;
    },
    setViewMode(mode) {
      this.viewMode = mode;
    },
    setReadOnly(on) {
      this.readOnly = on;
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
    assert.deepEqual(app.loads, [{ text, name: "notes.md", readOnly: false }]);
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

describe("read-only and the layout", () => {
  test("load passes readOnly on, as a boolean", async () => {
    const app = fakeApp();
    const viewer = createHippoViewer(app);
    await viewer.load("x", { name: "locked.md", readOnly: 1 });
    await viewer.load("y", { name: "open.md" });
    assert.deepEqual(
      app.loads.map((l) => l.readOnly),
      [true, false],
    );
  });

  test("getViewMode / setViewMode: edit, text and view, and nothing else", () => {
    const app = fakeApp();
    const viewer = createHippoViewer(app);
    assert.equal(viewer.getViewMode(), "edit");
    for (const mode of ["text", "view", "edit"]) {
      viewer.setViewMode(mode);
      assert.equal(viewer.getViewMode(), mode);
    }
    assert.throws(() => viewer.setViewMode("preview"), /Unknown view/);
    assert.equal(app.viewMode, "edit");
  });

  test("setReadOnly reaches the app as a boolean, and returns nothing to clone", () => {
    const app = fakeApp();
    const viewer = createHippoViewer(app);
    assert.equal(viewer.setReadOnly("yes"), undefined);
    assert.equal(app.readOnly, true);
    viewer.setReadOnly(0);
    assert.equal(app.readOnly, false);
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

describe("the file changing on disk", () => {
  test("is passed to the App's disk state, and its answers back", () => {
    const calls = [];
    const app = fakeApp();
    app.disk = {
      diskChanged: (m) => calls.push(["changed", m]),
      checkMerge: (m) => (calls.push(["check", m]), { ok: true, conflicts: [] }),
      applyMerge: (m) => (calls.push(["apply", m]), { ok: false }),
    };
    const viewer = createHippoViewer(app);
    assert.equal(viewer.diskChanged({ rev: 1 }), undefined);
    assert.deepEqual(viewer.checkMerge({ rev: 2 }), { ok: true, conflicts: [] });
    assert.deepEqual(viewer.applyMerge({ rev: 3 }), { ok: false });
    assert.deepEqual(calls, [["changed", { rev: 1 }], ["check", { rev: 2 }], ["apply", { rev: 3 }]]);
  });

  test("how it was settled, and asking for another look, go to the app's bridge", () => {
    const told = [];
    const host = diskHost({ diskResolved: (...a) => told.push(a), checkDisk: () => told.push("check") });
    assert.equal(host.canCheck, true);
    host.diskResolved(4, "merge");
    host.checkDisk();
    assert.deepEqual(told, [[4, "merge"], "check"]);
  });

  test("without the bridge there is no Sync, and nothing to tell", () => {
    for (const bridge of [undefined, {}]) {
      const host = diskHost(bridge);
      assert.equal(host.canCheck, false);
      assert.doesNotThrow(() => host.diskResolved(1, "reload"));
      assert.doesNotThrow(() => host.checkDisk());
    }
  });
});

test("the layouts it has are listed, for a host that offers them in a menu", () => {
  assert.deepEqual(createHippoViewer(fakeApp()).getViewModes(), ["edit", "text", "view", "diff"]);
});

test("the host's Find commands go to the app; any other is refused", () => {
  const got = [];
  const api = createHippoViewer({ findCommand: (name) => got.push(name) });
  for (const name of ["find", "next", "previous", "replace"]) api.find(name);
  assert.deepEqual(got, ["find", "next", "previous", "replace"]);
  assert.throws(() => api.find("all"), /Unknown find command/);
});
