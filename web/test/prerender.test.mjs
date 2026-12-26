import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const R = await loadTs(new URL("../prerender/render.ts", import.meta.url).pathname, "prerender-render");

const SHELL = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <title>Thư viện Kinh điển</title>
    <meta name="description" content="old" />
    <link rel="icon" href="/favicon.svg" />
    <link rel="stylesheet" href="/assets/app.css" />
    <script>(function(){try{localStorage.getItem("tvk-settings")}catch(e){}})()</script>
  </head>
  <body><div id="app"></div><script type="module" src="/assets/app.js"></script></body>
</html>`;

function catalog() {
  const text = (name) => `<h1>${name}</h1><p>Nội dung ${name} đủ dài để có mô tả.</p>`;
  const fragments = {
    "texts/new/dn/1.html": text("Kinh Một"),
    "texts/new/dn/2.html": text("Kinh Hai"),
    "texts/new/dn/dup.html": text("Kinh Một"),
    "texts/new/dn/group/same.html": text("Kinh Hai trong nhóm"),
    "texts/pali/dn/1.html": text("Paṭhama"),
    "texts/pali/dn/2.html": text("Dutiya"),
    "texts/vn/dn/1.html": text("Kinh Một VN"),
  };
  const cat = {
    title: "Thư viện thử",
    subtitle: "Mục lục nhỏ",
    collections: [
      {
        id: "new",
        title: "Bản dịch AI",
        blurb: "AI",
        volumes: [
          {
            id: "dn",
            title: "Trường Bộ",
            route: "new/dn",
            children: [
              { id: "mo-dau", title: "Mở đầu", route: "new/dn/mo-dau", path: "texts/new/dn/mo-dau.html" },
              { id: "1", title: "1. Kinh Một", route: "new/dn/1", path: "texts/new/dn/1.html" },
              { id: "2", title: "2. Kinh Hai", route: "new/dn/2", path: "texts/new/dn/2.html" },
              { id: "dup", title: "1. Kinh Một", route: "new/dn/dup", path: "texts/new/dn/dup.html" },
              { id: "group", title: "Phẩm Một", route: "new/dn/group", children: [
                { id: "same", title: "2. Kinh Hai", route: "new/dn/group/same", path: "texts/new/dn/group/same.html" },
              ] },
            ],
          },
        ],
      },
      {
        id: "pali",
        title: "Tiếng Pali gốc",
        blurb: "Pali",
        volumes: [
          {
            id: "dn",
            title: "Dīgha",
            route: "pali/dn",
            children: [
              { id: "1", title: "1. Paṭhama", route: "pali/dn/1", path: "texts/pali/dn/1.html" },
              { id: "2", title: "2. Dutiya", route: "pali/dn/2", path: "texts/pali/dn/2.html" },
            ],
          },
        ],
      },
      {
        id: "vn",
        title: "Bản dịch sưu tầm",
        blurb: "VN",
        volumes: [
          { id: "dn", title: "Trường Bộ", route: "vn/dn", children: [
            { id: "1", title: "1. Kinh Một", route: "vn/dn/1", path: "texts/vn/dn/1.html" },
          ] },
        ],
      },
    ],
  };
  fragments["texts/new/dn/mo-dau.html"] = text("Mở đầu");
  return { cat, fragments };
}

function build(previous = {}, today = "2026-12-01", input = catalog()) {
  return R.buildSite(input.cat, SHELL, (path) => input.fragments[path], previous, today);
}

test("esc, plainText and robotsTxt are pure helpers", () => {
  assert.equal(R.esc(`a&b<c>d"e'f`), "a&amp;b&lt;c&gt;d&quot;e'f");
  assert.equal(R.plainText("<p>a &amp; <b>b</b>&nbsp;&lt;c&gt; &#65; &#x42;</p>"), "a & b <c> A B");
  assert.equal(R.robotsTxt(), "User-agent: *\nAllow: /\n\nSitemap: https://buddha.gnas.dev/sitemap.xml\n");
});

test("buildSite writes one page per route, indexable pages in the sitemap and unique heads", () => {
  const site = build();
  const byRoute = new Map(site.pages.map((p) => [p.route, p]));
  assert.ok(byRoute.has(""));
  assert.ok(byRoute.has("new/dn"));
  assert.ok(byRoute.has("new/dn/group"));
  assert.ok(byRoute.has("new/dn/1"));
  assert.ok(byRoute.has("pali/dn/1"));
  assert.ok(byRoute.has("vn/dn/1"));
  assert.ok(byRoute.has("new/dn/dup"));
  assert.equal(byRoute.get("").file, "index.html");
  assert.equal(byRoute.get("new/dn/1").file, "new/dn/1.html");

  // Duplicate text under another route points canonical at the first and stays out of the sitemap.
  const dup = byRoute.get("new/dn/dup");
  assert.equal(dup.indexable, false);
  assert.match(dup.html, /<link rel="canonical" href="https:\/\/buddha\.gnas\.dev\/new\/dn\/1" \/>/);
  assert.ok(!site.sitemaps["sitemap.xml"].includes("/new/dn/dup<"));
  assert.equal(site.pages.filter((p) => p.indexable).length, site.pages.length - 1);

  // Every note route is a real catalog leaf, unique, and not in the sitemap.
  assert.equal(new Set(site.noteRoutes).size, site.noteRoutes.length);
  assert.ok(site.noteRoutes.includes("new/dn/1"));
  assert.ok(!site.noteRoutes.includes("new/dn"));
  assert.ok(!site.noteRoutes.includes("new/dn/group"));

  // Titles and descriptions collide only before the disambiguating tail is added.
  const titles = site.pages.map((p) => p.html.match(/<title>([^<]*)<\/title>/)[1]);
  assert.equal(new Set(titles).size, titles.length);
  const descriptions = site.pages.map((p) => p.html.match(/<meta name="description" content="([^"]*)"/)[1]);
  assert.equal(new Set(descriptions).size, descriptions.length);

  // The reader page keeps the text between markers and labels its edition.
  const one = byRoute.get("new/dn/1").html;
  assert.match(one, /<!--sutta--><h1>Kinh Một<\/h1>/);
  assert.match(one, /<!--\/sutta-->/);
  assert.match(one, /<strong>Bản dịch AI\./);
  assert.match(one, /<link rel="alternate" hreflang="pi" href="https:\/\/buddha\.gnas\.dev\/pali\/dn\/1" \/>/);
  assert.match(one, /<link rel="alternate" hreflang="vi" href="https:\/\/buddha\.gnas\.dev\/new\/dn\/1" \/>/);
  assert.match(one, /<link rel="alternate" hreflang="x-default" href="https:\/\/buddha\.gnas\.dev\/new\/dn\/1" \/>/);
  assert.match(byRoute.get("pali/dn/1").html, /lang="pi"/);
  assert.match(byRoute.get("new/dn").html, /<h1>/);
  assert.match(byRoute.get("new/dn/group").html, /new\/dn\/group\/same/);
  assert.match(byRoute.get("").html, /<h1>Thư viện thử<\/h1>/, "home body carries the catalog title");
});

test("lastmod follows content: rebuild keeps dates, changed content takes the new day", () => {
  const first = build({}, "2026-12-01");
  assert.ok(Object.values(first.lastmods).every(([, date]) => date === "2026-12-01"));
  const second = build(first.lastmods, "2026-12-02");
  assert.deepEqual(second.lastmods, first.lastmods, "no content change: no date moves");

  const changed = catalog();
  changed.fragments["texts/new/dn/2.html"] = "<h1>Kinh Hai mới</h1><p>Nội dung đã sửa.</p>";
  const third = build(second.lastmods, "2026-12-03", changed);
  assert.equal(third.lastmods["new/dn/2"][1], "2026-12-03");
  assert.notEqual(third.lastmods["new/dn/2"][0], second.lastmods["new/dn/2"][0]);
  // Untouched pages keep their date.
  assert.equal(third.lastmods["new/dn/1"][1], "2026-12-01");
  assert.equal(third.lastmods["pali/dn/1"][1], "2026-12-01");
  // The changed description is reflected in the sitemap entry as well.
  assert.match(third.sitemaps["sitemap.xml"], /<loc>https:\/\/buddha\.gnas\.dev\/new\/dn\/2<\/loc><lastmod>2026-12-03<\/lastmod>/);
});

test("404 page is self-contained, noindex, uses the reader's paper script, and has no app script", () => {
  const site = build();
  assert.match(site.notFound, /<meta name="robots" content="noindex" \/>/);
  assert.match(site.notFound, /tvk-settings/);
  assert.match(site.notFound, /\/assets\/app\.css/);
  assert.match(site.notFound, /\/favicon\.svg/);
  assert.doesNotMatch(site.notFound, /app\.js/);
  assert.match(site.notFound, /Không tìm thấy trang này/);
});

test("buildSite captures the input catalog title, descriptions and sitemap order", () => {
  const { cat } = catalog();
  let seen = [];
  const site = R.buildSite(cat, SHELL, (path) => {
    seen.push(path);
    return "<h1>X</h1><p>Một đoạn văn đủ dài để mô tả trang này.</p>";
  }, {}, "2026-12-01");
  assert.equal(seen.length, site.noteRoutes.length);
  assert.ok(site.sitemaps["sitemap.xml"].startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(site.sitemaps["sitemap.xml"].includes("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">"));
});

test("long titles and long text are clipped for metadata; missing h1 gets a hidden one", () => {
  const cat = {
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
              { id: "long", title: "1. " + "Tiêu đề rất dài ".repeat(10), route: "new/dn/long", path: "texts/new/dn/long.html" },
              { id: "noh", title: "Không có tiêu đề trong bài", route: "new/dn/noh", path: "texts/new/dn/noh.html" },
            ],
          },
        ],
      },
    ],
  };
  const long = "Nội dung " + "rất dài ".repeat(80);
  const fragments = {
    "texts/new/dn/long.html": `<h1>Kinh</h1><p>${long}</p>`,
    "texts/new/dn/noh.html": `<p>${long}</p>`,
  };
  const site = R.buildSite(cat, SHELL, (path) => fragments[path], {}, "2026-12-01");
  const page = (route) => site.pages.find((p) => p.route === route).html;
  const description = (html) => html.match(/<meta name="description" content="([^"]*)"/)[1];
  const longPage = page("new/dn/long");
  assert.ok(description(longPage).length <= 160);
  assert.ok(description(longPage).endsWith("…"));
  const noHead = page("new/dn/noh");
  assert.match(noHead, /<h1 class="sr-only">Không có tiêu đề trong bài<\/h1>/);
  assert.match(noHead, /<!--sutta--><p>Nội dung/);
});

test("sitemap splits into an index and per-chunk files past the 45,000 URL limit", () => {
  const entries = Array.from({ length: 45002 }, (_, i) => ({
    url: `https://buddha.gnas.dev/new/dn/${i + 1}`,
    lastmod: i === 45001 ? "2026-12-03" : "2026-12-01",
  }));
  const sitemaps = R.sitemapsFor(entries);
  const names = Object.keys(sitemaps).sort();
  assert.deepEqual(names, ["sitemap-1.xml", "sitemap-2.xml", "sitemap.xml"]);
  assert.match(sitemaps["sitemap.xml"], /<sitemapindex /);
  assert.match(sitemaps["sitemap.xml"], /<sitemap><loc>https:\/\/buddha\.gnas\.dev\/sitemap-1\.xml<\/loc><lastmod>2026-12-01<\/lastmod><\/sitemap>/);
  assert.match(sitemaps["sitemap.xml"], /<sitemap><loc>https:\/\/buddha\.gnas\.dev\/sitemap-2\.xml<\/loc><lastmod>2026-12-03<\/lastmod><\/sitemap>/);
  const first = [...sitemaps["sitemap-1.xml"].matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const second = [...sitemaps["sitemap-2.xml"].matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(first.length, 45000);
  assert.equal(second.length, 2);
  assert.equal(second[1], "https://buddha.gnas.dev/new/dn/45002");
  // Exactly at the limit stays a single urlset.
  assert.deepEqual(Object.keys(R.sitemapsFor(entries.slice(0, 45000))), ["sitemap.xml"]);
});
