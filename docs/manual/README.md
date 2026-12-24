# The Pack Manual

The Markdown behind `/docs/manual/` on the site: a manual for people who have never made a pack or
written code. `manual.toml` lists the chapters and their pages in order; each page is `<page>.md`
here. `build.py` builds them (`build_manual`), with the chapter list, a search index
(`/docs/manual/search.json`, read by `static/manual-search.js`) and the Reference, which it
generates from the spec pages and LuaLS stubs that `sources.toml`'s `[manual_reference]` pins.

## Writing a page

A page starts with `# Title`, then a first paragraph that says what the page is for (the chapter
list shows it). Then `##` sections (each gets an anchor and its own search entry) and `###`
headings. The Markdown is a small, strict subset; anything else is plain text:

- paragraphs, `-` lists, `1.` lists (not nested), fenced code blocks and `>` notes;
- `` `code` ``, `**bold**` and `*italic*`;
- links: `[text](/a/site/page/)`, `[text](https://…)`, `[text](#a-section)`, `[text](other-page)`
  for another page of the manual (it must exist), and `[text](spec:pack-format#zone-declaration)`
  for a spec page, which links to it at the pinned revision.

No raw HTML: every character is escaped. A link to a manual page or section, or to a spec page or
section, that isn't there stops the build. Link to the spec, don't copy it: a fact the manual states
must hold at the pinned revision, and the spec stays the place that says it in full.
