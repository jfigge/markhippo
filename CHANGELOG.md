# Changelog

One line per change, newest first: add it under Unreleased in the
commit that makes the change. `make release VERSION=x.y.z` turns Unreleased
into that version's section, and hippoherd.com shows every version from 1.0.0.

## Unreleased

- `make release` moves the Unreleased lines into the version's own section
- Find, Find Next, Find Previous and Replace, in the Edit menu of the desktop app and of ViewHippo: match case, regular expressions
- `make debug`: the desktop app, reloading as files change
- Diff layout: the document beside another text, with what differs marked
- A file changed on disk is noticed, in the desktop app and ViewHippo: Reload, Merge or Compare, with Undo and Sync
- The desktop app no longer shows a file with Windows line ends as changed when it opens

## 1.0.0 — 2026-11-30

- Version 1.0.0, and this changelog
- 0cb4086 Edit, Text and View layouts; read-only documents open in View
- 9fd331a Merge pull request #1: the plugin guide for ViewHippo
- a947e53 ViewHippo integration: window.hippoViewer, host chrome, change notices
- 142dd81 Plugin guide: installing plugins in ViewHippo
- 7ec7f4c Bug fixes in the desktop app
- f601e59 Phase 8: the desktop app, and its release workflow
- ecd7502 Phase 7: images and export
- adf814c Phase 6: extensions (tables, footnotes, task lists, math, Mermaid)
- 6ad0a5c Phase 5: navigation (outline, minimap, synced scroll)
- 6188c01 Phase 4: suggestions as you type
- 7ce779d Phase 3: syntax highlighting in the editor
- 0666447 Phase 2: the parser, renderer and split-pane editor
