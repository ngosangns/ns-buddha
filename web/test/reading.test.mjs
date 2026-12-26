import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCatalog } from "./catalog-fixture.mjs";
import { loadTs } from "./load-ts.mjs";

const cat = makeCatalog();
const mod = await loadTs(
  { contents: "export * from './src/catalog';\nexport * from './src/reading';\nexport * from './src/resolve';\nexport * from './src/editions';\n", resolveDir: new URL("../", import.meta.url).pathname },
  "reading-resolve-editions",
);
const { readingFrame, editionHref, resolve, sharedVolume, leaves, isFrontMatter, canonVolume } = mod;


function frameAt(path, pinned = null) {
  const view = resolve(cat, path);
  assert.equal(view.kind, "reader", path);
  return { view, frame: readingFrame(cat, view.col, view.vol, view.node, view.commentary, pinned) };
}

test("readingFrame on a grouped Pali page: shared rows, pin, range and hops", () => {
  const { frame } = frameAt("/pali/dn/1");
  assert.equal(frame.edition, "pali");
  assert.equal(frame.shared, 2);
  assert.equal(frame.current, "new/dn/a", "default row is the canon route ending here");
  assert.equal(frame.currentLeaf.route, "new/dn/a");
  assert.equal(frame.pos, "1–2 / 5");
  assert.deepEqual(frame.prev, undefined);
  assert.deepEqual(frame.next, { href: "pali/dn/2", title: "Kinh Hai" });
  assert.equal(frame.hrefOf(frame.currentLeaf), "pali/dn/1");
  const rows = leaves(frame.outline).filter((l) => l.path && !isFrontMatter(l));
  assert.deepEqual(rows.map((r) => frame.hrefOf(r)), ["pali/dn/1", "pali/dn/1", "pali/dn/2", null, null]);

  const pinned = frameAt("/pali/dn/1", "new/dn/b").frame;
  assert.equal(pinned.current, "new/dn/b");
  assert.equal(pinned.currentLeaf.route, "new/dn/b");
  assert.equal(pinned.shared, 2);

  // A pin that does not link to this page is ignored.
  const stale = frameAt("/pali/dn/1", "new/dn/z").frame;
  assert.equal(stale.current, "new/dn/a");

  // Second Pali page: previous goes back to the first row of the shared page.
  const second = frameAt("/pali/dn/2").frame;
  assert.deepEqual(second.prev, { href: "pali/dn/1", title: "Kinh Một" });
  assert.equal(second.next, undefined);
  assert.equal(second.pos, "3 / 5");
});

test("readingFrame on the first page of a text and front matter", () => {
  const first = frameAt("/new/dn/a").frame;
  assert.equal(first.shared, 1);
  assert.equal(first.current, "new/dn/a");
  assert.equal(first.pos, "1 / 5");
  assert.deepEqual(first.prev, undefined);
  assert.deepEqual(first.next, { href: "new/dn/b", title: "Kinh Một lần nữa" });

  // A front-matter page is not a sidebar row, but next/prev walk all pages.
  const intro = frameAt("/new/dn/mo-dau").frame;
  assert.equal(intro.current, null);
  assert.equal(intro.currentLeaf, null);
  assert.equal(intro.shared, 0);
  assert.equal(intro.pos, "1 / 6");
  assert.deepEqual(intro.prev, undefined);
  assert.equal(intro.next.href, "new/dn/a");

  // Long sidebar titles are shortened with an ellipsis.
  const longCat = {
    title: "T",
    subtitle: "",
    collections: [
      {
        id: "new",
        title: "AI",
        blurb: "",
        volumes: [
          {
            id: "dn",
            title: "DN",
            route: "new/dn",
            children: [
              { id: "a", title: "1. " + "Tên rất dài ".repeat(5), route: "new/dn/a", path: "p" },
              { id: "b", title: "2. " + "Một tên khác rất dài ".repeat(5), route: "new/dn/b", path: "p" },
            ],
          },
        ],
      },
    ],
  };
  const view = resolve(longCat, "/new/dn/a");
  const long = readingFrame(longCat, view.col, view.vol, view.node, false);
  assert.equal(long.next.title.length, 27);
  assert.ok(long.next.title.endsWith("…"));
});

test("readingFrame on commentary prefixes links and keeps the chosen row", () => {
  const { frame } = frameAt("/note/pali/dn/1", "new/dn/b");
  assert.equal(frame.current, "new/dn/b");
  assert.equal(frame.shared, 2);
  assert.equal(frame.hrefOf(frame.currentLeaf), "note/pali/dn/1");
  assert.deepEqual(frame.next, { href: "note/pali/dn/2", title: "Kinh Hai" });
  assert.equal(frame.pos, "1–2 / 5");
  const second = frameAt("/note/pali/dn/2").frame;
  assert.deepEqual(second.prev, { href: "note/pali/dn/1", title: "Kinh Một" });
});

test("readingFrame on a page with no row counts all pages and skips disabled rows in pos", () => {
  const { frame } = frameAt("/new/dn/z");
  assert.equal(frame.shared, 1);
  assert.equal(frame.current, "new/dn/z");
  assert.equal(frame.pos, "4 / 5");
  assert.equal(frame.prev.href, "new/dn/c");
  assert.equal(frame.next.href, "new/dn/echo/echo-inner/1");
  assert.equal(frame.next.title, "Kinh Ba");
});

test("canonOrder sorts known sections by canon order, stable, unknown last", () => {
  const nodes = [
    { id: "pathikavagga" },
    { id: "unknown-a" },
    { id: "mahavagga" },
    { id: "silakkhandhavagga" },
    { id: "unknown-b" },
  ];
  assert.deepEqual(mod.canonOrder("dn", nodes).map((n) => n.id), [
    "silakkhandhavagga",
    "mahavagga",
    "pathikavagga",
    "unknown-a",
    "unknown-b",
  ]);
  // A volume with fewer than two known groups keeps its input order.
  const few = [{ id: "mahavagga" }, { id: "x" }];
  assert.deepEqual(mod.canonOrder("dn", few), few);
  // A nikaya without a canon order returns the nodes untouched.
  const other = [{ id: "b" }, { id: "a" }];
  assert.equal(mod.canonOrder("mystery", other), other);
});

test("editionHref: own tab, note, row-following switch and fallback", () => {
  const pali = resolve(cat, "/pali/dn/1");
  const rowA = leaves(canonVolume(cat, "dn")).find((n) => n.route === "new/dn/a");
  const rowB = leaves(canonVolume(cat, "dn")).find((n) => n.route === "new/dn/b");
  const rowZ = leaves(canonVolume(cat, "dn")).find((n) => n.route === "new/dn/z");
  assert.equal(editionHref(cat, pali, rowA, "pali"), "pali/dn/1", "own edition stays on the same page");
  assert.equal(editionHref(cat, pali, rowB, "note"), "note/pali/dn/1");
  assert.equal(editionHref(cat, pali, rowB, "new"), "new/dn/b", "switching follows the sidebar row");
  assert.equal(editionHref(cat, pali, rowA, "new"), "new/dn/a");
  assert.equal(editionHref(cat, pali, null, "new"), "new/dn/a", "no row falls back to the node's parallel");
  assert.equal(editionHref(cat, pali, rowA, "vn"), "vn/dn/1");
  assert.equal(editionHref(cat, pali, rowZ, "vn"), "vn/dn/1", "without a row parallel the page's own parallel is the fallback");
  const zView = resolve(cat, "/new/dn/z");
  assert.equal(editionHref(cat, zView, rowZ, "pali"), null);
  assert.equal(editionHref(cat, zView, rowZ, "vn"), null);

  const ai = resolve(cat, "/new/dn/a");
  assert.equal(editionHref(cat, ai, rowA, "new"), "new/dn/a");
  assert.equal(editionHref(cat, ai, rowB, "pali"), "pali/dn/1", "two rows can share the target page");
  assert.equal(editionHref(cat, ai, rowZ, "pali"), "pali/dn/1", "a node with a parallel falls back to it");
  assert.equal(editionHref(cat, ai, rowZ, "vn"), "vn/dn/1");
  assert.equal(editionHref(cat, ai, null, "pali"), "pali/dn/1");
  assert.equal(editionHref(cat, ai, null, "note"), "note/new/dn/a");

  const vn = resolve(cat, "/vn/dn/1");
  assert.equal(editionHref(cat, vn, null, "vn"), "vn/dn/1");
  assert.equal(editionHref(cat, vn, null, "new"), "new/dn/a");
});

test("editionHref does not offer another sutta for a missing SN or Vinaya row", () => {
  const mini = {
    title: "T",
    subtitle: "",
    collections: [
      {
        id: "new",
        title: "AI",
        blurb: "",
        volumes: [
          {
            id: "sn",
            title: "SN",
            route: "new/sn",
            children: [
              { id: "page", title: "Kinh 1.1", route: "new/sn/page", path: "p" },
              { id: "other", title: "Không số", route: "new/sn/other", path: "p" },
            ],
          },
        ],
      },
      {
        id: "pali",
        title: "Pali",
        blurb: "",
        volumes: [
          {
            id: "sn",
            title: "SN Pali",
            route: "pali/sn",
            children: [{ id: "1", title: "1.1 Paṭhama", route: "pali/sn/1", path: "p" }],
          },
        ],
      },
      { id: "vn", title: "VN", blurb: "", volumes: [{ id: "sn", title: "SN VN", route: "vn/sn", children: [] }] },
    ],
  };
  const view = resolve(mini, "/new/sn/page");
  assert.equal(view.kind, "reader");
  const rows = leaves(canonVolume(mini, "sn"));
  const other = rows.find((n) => n.route === "new/sn/other");
  assert.ok(other);
  // The page itself has a Pali parallel, but this row does not: for SN the
  // neighbouring parallel must not stand in for the missing chosen row.
  assert.equal(editionHref(mini, view, other, "pali"), null);
  // Without the SN guard the node's own parallel would be used.
  const loosened = { ...view, vol: { ...view.vol, id: "dn" } };
  assert.equal(editionHref(mini, loosened, other, "pali"), "pali/sn/1");
  // The row that does have its own parallel still switches.
  const pageRow = rows.find((n) => n.route === "new/sn/page");
  assert.equal(editionHref(mini, view, pageRow, "pali"), "pali/sn/1");
});

test("sharedVolume is stable and canonVolume prunes and collapses", () => {
  assert.equal(sharedVolume(cat, "dn"), sharedVolume(cat, "dn"));
  assert.equal(sharedVolume(cat, "missing"), null);
  const canon = canonVolume(cat, "dn");
  assert.equal(canon.leafCount, undefined);
  assert.equal(canon.children.some((n) => isFrontMatter(n)), false);
  assert.equal(canon.children.some((n) => n.id === "echo"), true);
  assert.deepEqual(canon.children.find((n) => n.id === "echo").children.map((n) => n.id), ["1"]);
  assert.equal(canonVolume(cat, "missing"), null);
});
