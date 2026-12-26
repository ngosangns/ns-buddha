// Screen states on the production build: shelf, volume filter, late answers,
// load failures, comments retry, appearance, bookmark flow, missing page and
// the static privacy/404 pages. Runs in real Chrome without reloading between
// items so stale data from item A cannot leak into item B.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { test, before, after } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

async function isFile(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function resolveFile(rel) {
  const target = resolve(root, rel);
  if (target !== root && !target.startsWith(root + sep)) return null;
  if (await isFile(target)) return target;
  if (!rel) return null;
  for (const suffix of [".html", "/index.html"]) {
    const candidate = target + suffix;
    if (await isFile(candidate)) return candidate;
  }
  return null;
}

let server;
let browser;
let base;

before(async () => {
  assert.ok(await isFile(join(root, "index.html")), "run npm run build first");
  server = createServer(async (req, res) => {
    try {
      const rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname).replace(/^\/+/, "");
      const file = (await resolveFile(rel)) ?? join(root, "index.html");
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(await readFile(file));
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
});

after(async () => {
  await browser?.close();
  await new Promise((done) => server?.close(done));
});

const DN1_NEW = "/new/dn/silakkhandhavagga/gioi-uan-silakkhandhavaggo/1";
const DN2_NEW = "/new/dn/silakkhandhavagga/gioi-uan-silakkhandhavaggo/2";
const DN1_NOTE = "/note/new/dn/silakkhandhavagga/gioi-uan-silakkhandhavaggo/1";

async function waitReader(page, path) {
  await page.waitForFunction((want) => location.pathname === want, path);
  await page.waitForFunction(() => document.querySelector(".sutta-body")?.dataset.live === "1");
  await page.waitForFunction((want) => document.querySelector(".sutta-body")?.dataset.page === want.replace(/^\//, ""), path);
}

async function openReader(path) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.route("https://comments.gnas.dev/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "/* fake comments service */" }));
  await page.goto(base + path, { waitUntil: "domcontentloaded" });
  await waitReader(page, path);
  return page;
}

const WIDGET_STUB = `(() => {
  const slot = document.getElementById("garrul");
  window.__mounts = [...(window.__mounts || []), { ...slot.dataset }];
  slot.textContent = "bình luận";
})();`;

function assertNoPageErrors(errors) {
  assert.deepEqual(errors, [], "no uncaught page errors");
}

test("shelf opens with saved place, bookmarks and a working remove without reload", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.addInitScript(({ place, marks }) => {
      if (location.origin === "http://127.0.0.1:0") return;
      localStorage.setItem("tvk-progress", JSON.stringify(place));
      localStorage.setItem("tvk-bookmarks", JSON.stringify(marks));
    }, {
      place: {
        last: DN1_NEW.slice(1),
        places: {
          [DN1_NEW.slice(1)]: { route: DN1_NEW.slice(1), title: "Kinh Phạm Võng", para: 2, ratio: 0.25, pn: "2", snippet: "Đoạn kinh đã đọc", at: 100 },
        },
      },
      marks: [{ id: `${DN2_NEW.slice(1)}#1`, route: DN2_NEW.slice(1), title: "Kinh Sa-môn quả", para: 1, ratio: 0.1, pn: "1", at: 50 }],
    });
    await page.goto(base + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("a.cover");
    await page.evaluate(() => (window.__noReload = 1));
    assert.equal(await page.locator(".continue").count(), 1);
    assert.match(await page.locator(".continue").innerText(), /Đọc tiếp · Kinh Phạm Võng/);
    assert.match(await page.locator(".continue").innerText(), /đoạn 2 · Đoạn kinh đã đọc/);
    assert.equal(await page.locator(".marks-shelf li").count(), 1);
    assert.match(await page.locator(".marks-shelf li").innerText(), /Kinh Sa-môn quả/);
    assert.match(await page.locator(".marks-shelf li").innerText(), /đoạn 1/);

    // Continue opens the saved place in the app without a full page load.
    await page.locator(".continue").click();
    await waitReader(page, DN1_NEW);
    assert.equal(await page.evaluate(() => window.__noReload), 1);

    // Back to the shelf (history back in the SPA) and remove the bookmark in place.
    await page.evaluate(() => history.back());
    await page.waitForSelector("a.cover");
    await page.locator(".mark-remove").click();
    await page.waitForFunction(() => !document.querySelector(".marks-shelf"));
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tvk-bookmarks")));
    assert.deepEqual(stored, []);
    assert.equal(await page.evaluate(() => window.__noReload), 1, "the page never reloaded");
    assertNoPageErrors(errors);
  } finally {
    await page.close();
  }
});

test("shelf survives malformed and legacy stored progress without crashing or losing good rows", async () => {
  for (const [label, progress, marks] of [
    ["corrupt shapes", '{"places":{"bad":"string"}}', JSON.stringify([null, 42, { nope: true }])],
    ["bad json", "{not json", "not json"],
    ["legacy array", JSON.stringify([null, { route: DN2_NEW.slice(1), title: "Kinh Sa-môn quả (cũ)", para: 0, ratio: 0, at: 10, scroll: 120 }]), "[]"],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    try {
      await page.addInitScript(({ progress, marks }) => {
        localStorage.setItem("tvk-progress", progress);
        localStorage.setItem("tvk-bookmarks", marks);
      }, { progress, marks });
      await page.goto(base + "/", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("a.cover");
      assert.equal(await page.locator("a.cover").count(), 6, label);
      assert.equal(await page.locator(".marks-shelf").count(), 0, label);
      if (label === "legacy array") {
        assert.equal(await page.locator(".continue").count(), 1, label);
        const href = await page.locator(".continue").getAttribute("href");
        assert.equal(href, DN2_NEW);
        assert.match(await page.locator(".continue").innerText(), /Kinh Sa-môn quả \(cũ\)/);
      } else {
        assert.equal(await page.locator(".continue").count(), 0, label);
      }
      assertNoPageErrors(errors);
    } finally {
      await page.close();
    }
  }
});

test("volume filter has empty, clear and in-place route change states", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.goto(base + "/new/dn", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#toc-list");
    await page.evaluate(() => (window.__noReload = 1));
    const total = await page.locator("#toc-list li:visible").count();
    assert.ok(total > 10, `${total} rows`);
    const input = page.locator('input[aria-label="Lọc mục lục"]');

    await input.fill("Phạm Võng");
    await page.waitForFunction(() => [...document.querySelectorAll("#toc-list li")].filter((el) => !el.hidden && el.offsetParent !== null).length < 5);
    const shown = await page.locator("#toc-list li:visible").allInnerTexts();
    assert.ok(shown.length >= 1 && shown.some((t) => t.includes("Phạm Võng")));
    assert.ok(shown.every((t) => !t.includes("Mahāpadāna")), "unrelated rows are hidden");

    await input.fill("không-có-bài-nào-như-vậy");
    await page.waitForSelector("text=Không có kinh nào khớp");
    assert.equal(await page.locator("#toc-list").isVisible(), false);

    await input.fill("");
    await page.waitForFunction((want) => [...document.querySelectorAll("#toc-list li")].filter((el) => !el.hidden && el.offsetParent !== null).length === want, total);
    assert.equal(await page.getByText("Không có kinh nào khớp").count(), 0);

    // Open a group volume page, filter it, then go to its parent volume via
    // the breadcrumb in place: the filter clears and every row belongs to the
    // parent volume (B), not the group (A).
    await page.goto(base + "/new/dn/silakkhandhavagga", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#toc-list");
    await page.evaluate(() => (window.__noReload = 1));
    const groupInput = page.locator('input[aria-label="Lọc mục lục"]');
    await groupInput.fill("không-có-ở-đây");
    await page.waitForSelector("text=Không có kinh nào khớp");
    await page.locator('.breadcrumbs a[href="/new/dn"]').click();
    await page.waitForFunction(() => location.pathname === "/new/dn");
    await page.waitForFunction(() => document.querySelector('input[aria-label="Lọc mục lục"]')?.value === "");
    assert.equal(await page.evaluate(() => window.__noReload), 1, "navigated inside the SPA");
    const links = await page.locator("#toc-list a").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    assert.ok(links.length > 0);
    assert.ok(links.every((href) => href.startsWith("/new/dn/")), "all rows belong to the open volume");
    assert.equal(await page.locator(".breadcrumbs [aria-current=page]").innerText(), "Kinh Trường Bộ");
    assert.equal(await page.getByText("Không có kinh nào khớp").count(), 0);

    // Home -> another volume in place.
    await page.locator('a[href="/"]').first().click();
    await page.waitForSelector("a.cover");
    await page.locator('a.cover[href="/new/mn"]').click();
    await page.waitForFunction(() => location.pathname === "/new/mn");
    await page.waitForSelector("#toc-list");
    const mnLinks = await page.locator("#toc-list a").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    assert.ok(mnLinks.length > 0 && mnLinks.every((href) => href.startsWith("/new/mn/")));
    assert.match(await page.locator("h1").innerText(), /Trung Bộ|Majjhima/);
    assert.match(await page.title(), /Trung Bộ|Majjhima/);
    assert.equal(await page.evaluate(() => window.__noReload), 1);
    assertNoPageErrors(errors);
  } finally {
    await page.close();
  }
});

test("reader shows loading, then the latest chosen page when an earlier answer arrives late or fails", async () => {
  // Loading state on first open.
  const loading = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    let release;
    const gate = new Promise((done) => (release = done));
    let started;
    const ready = new Promise((done) => (started = done));
    await loading.route("**/new/dn/silakkhandhavagga/gioi-uan-silakkhandhavaggo/1", async (route) => {
      if (route.request().resourceType() !== "fetch") return route.continue();
      started();
      await gate;
      await route.continue();
    });
    await loading.goto(base + DN1_NEW, { waitUntil: "domcontentloaded" });
    await ready;
    await loading.getByText("Đang mở sách…").waitFor();
    assert.equal(await loading.locator('[role="alert"]').count(), 0);
    release();
    await waitReader(loading, DN1_NEW);
    assert.equal(await loading.getByText("Đang mở sách…").count(), 0);
  } finally {
    await loading.close();
  }

  for (const mode of ["late success", "late failure"]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    try {
      await page.route("https://comments.gnas.dev/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: WIDGET_STUB }));
      await page.goto(base + DN1_NEW, { waitUntil: "domcontentloaded" });
      await waitReader(page, DN1_NEW);
      await page.evaluate(() => (window.__noReload = 1));

      const bHref = await page.locator('a[rel="next"]').getAttribute("href");
      assert.equal(bHref, DN2_NEW);
      let releaseB;
      const gateB = new Promise((done) => (releaseB = done));
      let startedB;
      const bStarted = new Promise((done) => (startedB = done));
      await page.route(`**${bHref}`, async (route) => {
        if (route.request().resourceType() !== "fetch") return route.continue();
        startedB();
        await gateB;
        if (mode === "late failure") await route.fulfill({ status: 500, contentType: "text/html", body: "boom" });
        else await route.continue();
      });
      await page.locator('a[rel="next"]').click();
      await page.waitForFunction((want) => location.pathname === want, bHref);
      await bStarted;
      // Let B's leave animation finish so the page is waiting on B's network
      // answer when C is chosen (not merely inside the leave animation).
      await page.waitForTimeout(250);

      // B is still loading; choose C before B answers.
      const cHref = await page.locator('a[rel="next"]').getAttribute("href");
      assert.ok(cHref && cHref !== bHref && cHref.startsWith("/new/dn/"), cHref);
      await page.locator('a[rel="next"]').click();
      await waitReader(page, cHref);
      assert.equal(await page.evaluate(() => window.__noReload), 1);

      const bResponse = page.waitForResponse((res) => res.url().endsWith(bHref) && res.request().resourceType() === "fetch");
      releaseB();
      await bResponse;
      await page.unroute(`**${bHref}`);
      await page.waitForTimeout(200);
      assert.equal(await page.locator(".sutta-body").getAttribute("data-page"), cHref.slice(1), `${mode}: screen stays on C`);
      assert.equal(await page.locator('[role="alert"]').count(), 0, `${mode}: no error from the stale page`);
      assert.equal(await page.locator(".edition-tabs [aria-selected=true]").innerText(), "Bản dịch AI");
      assert.ok((await page.locator("#reader-toc .rtoc a.active").first().getAttribute("href"))?.startsWith("/new/dn/"));
      assert.equal(await page.evaluate(() => document.querySelector("#garrul")?.dataset.slug), `phat${cHref}`);
      assert.match(await page.title(), /Bản dịch AI/);

      // Back to B shows B, not C or A.
      await page.evaluate(() => history.back());
      await waitReader(page, bHref);
      assert.equal(await page.locator(".sutta-body").getAttribute("data-page"), bHref.slice(1));
      assert.equal(await page.evaluate(() => window.__noReload), 1, "back stays in the app");
      assertNoPageErrors(errors);
    } finally {
      await page.close();
    }
  }
});

test("reader failure states show an alert, keep the URL and recover on another page", async () => {
  // Failure on a fresh page load.
  const fresh = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await fresh.route("**/new/dn/silakkhandhavagga/gioi-uan-silakkhandhavaggo/1", (route) =>
      route.request().resourceType() === "fetch" ? route.fulfill({ status: 503, body: "offline" }) : route.continue(),
    );
    await fresh.goto(base + DN1_NEW, { waitUntil: "domcontentloaded" });
    await fresh.locator('[role="alert"]').waitFor();
    assert.match(await fresh.locator('[role="alert"]').innerText(), /Không tải được kinh\./);
    assert.equal(await fresh.locator(".sutta-body").innerText(), "");
    assert.equal(await fresh.getByText("Đang mở sách…").count(), 0);
    assert.equal(await fresh.locator("script[data-comment-widget]").count(), 0, "comments script is not loaded for a page that never loaded");
    await fresh.locator('a[href="/"]').first().click();
    await fresh.waitForSelector("a.cover");
  } finally {
    await fresh.close();
  }

  // Failure on moving from A to B, then recovery via Back/another link.
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.route("https://comments.gnas.dev/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: WIDGET_STUB }));
    await page.goto(base + DN1_NEW, { waitUntil: "domcontentloaded" });
    await waitReader(page, DN1_NEW);
    await page.evaluate(() => (window.__noReload = 1));
    const bHref = await page.locator('a[rel="next"]').getAttribute("href");
    await page.route(`**${bHref}`, (route) =>
      route.request().resourceType() === "fetch" ? route.abort("failed") : route.continue(),
    );
    await page.locator('a[rel="next"]').click();
    await page.waitForFunction((want) => location.pathname === want, bHref);
    await page.locator('[role="alert"]').waitFor();
    assert.match(await page.locator('[role="alert"]').innerText(), /Không tải được kinh\./);
    assert.equal(await page.locator('[role="alert"] h1').count(), 1);
    assert.match(await page.locator('[role="alert"] h1').innerText(), /Kinh Sa-Môn Quả/);
    assert.equal(await page.locator(".sutta-body").innerText(), "");
    assert.equal(await page.locator(".sutta-body").getAttribute("data-page"), DN1_NEW.slice(1), "stale page marker stays out of the way");
    // Leave the failed page with previous, then open B again now that it works.
    await page.unroute(`**${bHref}`);
    await page.locator('a[rel="prev"]').click();
    await waitReader(page, DN1_NEW);
    assert.equal(await page.locator('[role="alert"]').count(), 0);
    await page.locator('a[rel="next"]').click();
    await waitReader(page, bHref);
    assert.equal(await page.locator('[role="alert"]').count(), 0);
    assert.equal(await page.evaluate(() => window.__noReload), 1);
  } finally {
    await page.close();
  }
});

test("comments retry mounts the widget on the same page without reload", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    let fail = true;
    let requests = 0;
    await page.route("https://comments.gnas.dev/embed.js", (route) => {
      requests += 1;
      if (fail) return route.abort();
      return route.fulfill({ status: 200, contentType: "text/javascript", body: WIDGET_STUB });
    });
    await page.goto(base + DN1_NOTE, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector(".sutta-body")?.dataset.live === "1");
    await page.evaluate(() => (window.__noReload = 1));
    await page.locator("#comments").scrollIntoViewIfNeeded();
    await page.getByText("Không tải được phần bình luận.").waitFor();
    assert.equal(requests, 1);
    fail = false;
    await page.getByRole("button", { name: "Thử lại" }).click();
    await page.waitForFunction(() => window.__mounts?.length === 1);
    assert.equal(await page.getByText("Không tải được phần bình luận.").count(), 0);
    assert.equal(requests, 2);
    const mount = await page.evaluate(() => window.__mounts[0]);
    assert.equal(mount.slug, `phat${DN1_NOTE}`);
    assert.equal(mount.title, await page.title());
    assert.equal(await page.evaluate(() => window.__noReload), 1);
  } finally {
    await page.close();
  }
});

test("comment widget keeps the phat/ slug prefix so stored comments stay attached", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.route("https://comments.gnas.dev/embed.js", (route) =>
      route.fulfill({ status: 200, contentType: "text/javascript", body: WIDGET_STUB }),
    );
    await page.goto(base + DN1_NOTE, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector(".sutta-body")?.dataset.live === "1");
    await page.locator("#comments").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => window.__mounts?.length === 1);
    const slug = await page.evaluate(() => window.__mounts[0].slug);
    assert.ok(slug.startsWith("phat/"), `stored comments hang on the phat/ prefix, got ${slug}`);
    assert.equal(slug, `phat${DN1_NOTE}`);
  } finally {
    await page.close();
  }
});

test("appearance controls change paper, theme and font size within bounds and persist", async () => {
  const page = await openReader(DN1_NEW);
  try {
    await page.evaluate(() => (window.__noReload = 1));
    const root = () => page.evaluate(() => ({
      paper: document.documentElement.dataset.paper,
      theme: document.documentElement.dataset.theme,
      dark: document.documentElement.classList.contains("dark"),
      light: document.documentElement.classList.contains("light"),
      size: getComputedStyle(document.documentElement).getPropertyValue("--font-size").trim(),
      settings: JSON.parse(localStorage.getItem("tvk-settings") || "null"),
      themeColor: document.querySelector('meta[name="theme-color"]')?.content,
    }));
    let state = await root();
    assert.equal(state.paper, "paper");
    assert.equal(state.theme, "light");
    assert.equal(state.size, "1.15rem");

    await page.locator(".appearance-toggle").click();
    await page.locator('.popover button', { hasText: "Đêm" }).click();
    state = await root();
    assert.equal(state.paper, "night");
    assert.equal(state.theme, "dark");
    assert.equal(state.dark, true);
    assert.equal(state.light, false);
    assert.match(state.themeColor ?? "", /^#|^rgb/);

    await page.locator('.popover button', { hasText: "Sẹpia" }).click();
    assert.equal((await root()).paper, "sepia");
    await page.locator('.popover button', { hasText: "Giấy" }).click();
    assert.equal((await root()).paper, "paper");

    const plus = page.getByRole("button", { name: "Chữ lớn hơn" });
    const minus = page.getByRole("button", { name: "Chữ nhỏ hơn" });
    await plus.click();
    await plus.click();
    assert.equal((await root()).size, "1.25rem");
    await minus.click();
    assert.equal((await root()).size, "1.2rem");
    for (let i = 0; i < 12; i++) await minus.click();
    assert.equal((await root()).size, "0.9rem", "smaller size is clamped");
    for (let i = 0; i < 25; i++) await plus.click();
    assert.equal((await root()).size, "1.8rem", "larger size is clamped");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".popover").isVisible(), false);

    // Keyboard shortcuts for font and theme, and they persist after reload.
    await page.locator("#sutta").click();
    await page.keyboard.press("-");
    assert.equal((await root()).size, "1.75rem");
    await page.keyboard.press("1");
    assert.equal((await root()).paper, "paper");
    await page.keyboard.press("3");
    assert.equal((await root()).paper, "night");
    await page.keyboard.press("2");
    assert.equal((await root()).paper, "sepia");
    await page.keyboard.press("3");
    const before = await root();
    assert.deepEqual(before.settings, { theme: "night", fontSize: 1.75 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitReader(page, DN1_NEW);
    const after = await root();
    assert.equal(after.paper, "night");
    assert.equal(after.size, "1.75rem");
    assert.equal(await page.evaluate(() => window.__noReload), undefined, "reload cleared the marker only");
  } finally {
    await page.close();
  }
});

test("bookmark toggle marks the page, survives reload, appears on the shelf and restores", async () => {
  const page = await openReader(DN1_NEW);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.evaluate(() => (window.__noReload = 1));
    assert.equal(await page.locator(".mark-toggle").getAttribute("aria-pressed"), "false");
    await page.waitForFunction(() => !document.querySelector(".mark-toggle").disabled);
    await page.locator(".mark-toggle").click();
    assert.equal(await page.locator(".mark-toggle").getAttribute("aria-pressed"), "true");
    const marks = await page.evaluate(() => JSON.parse(localStorage.getItem("tvk-bookmarks") || "[]"));
    assert.equal(marks.length, 1);
    assert.equal(marks[0].route, DN1_NEW.slice(1));
    assert.equal(marks[0].id, `${DN1_NEW.slice(1)}#${marks[0].para}`);

    // Back to shelf in the SPA: the bookmark is listed, opens the same place.
    await page.locator("a.brand").click();
    await page.waitForSelector(".marks-shelf");
    assert.equal(await page.evaluate(() => window.__noReload), 1);
    assert.equal(await page.locator(".marks-shelf li").count(), 1);
    await page.locator(".marks-shelf a").click();
    await waitReader(page, DN1_NEW);
    await page.waitForFunction(() => {
      const button = document.querySelector(".mark-toggle");
      return button && !button.disabled && button.getAttribute("aria-pressed") === "true";
    });
    assert.equal(await page.evaluate(() => window.__noReload), 1);
    assertNoPageErrors(errors);
  } finally {
    await page.close();
  }
});

test("missing route screen, privacy page and static 404", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  try {
    await page.goto(base + "/new/dn/no-such-sutta-here", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=Không tìm thấy mục này");
    assert.match(await page.locator("h1").innerText(), /Không tìm thấy mục này/);
    await page.locator('a[href="/"]').last().click();
    await page.waitForSelector("a.cover");

    await page.goto(base + "/quyen-rieng-tu", { waitUntil: "domcontentloaded" });
    assert.match(await page.title(), /Quyền riêng tư/);
    assert.equal(await page.locator("h1").innerText(), "Quyền riêng tư");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark", "privacy page follows the system scheme");
    assert.equal(await page.locator('a[href="/"]').count(), 1);
    assert.ok((await page.locator("main").evaluate((el) => getComputedStyle(el).color)) !== "");

    await page.goto(base + "/404.html", { waitUntil: "domcontentloaded" });
    assert.match(await page.title(), /Không tìm thấy/);
    assert.match(await page.locator("h1").innerText(), /Không tìm thấy trang này/);
    assert.equal(await page.locator('script[src], script[type="module"]').count(), 0);
  } finally {
    await page.close();
  }
});

test("legacy hash URL opens the sutta and a runtime hashchange navigates inside the app", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.route("https://comments.gnas.dev/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "/* fake */" }));
    await page.goto(base + "/#/new/dn/silakkhandhavagga/gioi-uan-silakkhandhavaggo/1", { waitUntil: "domcontentloaded" });
    await waitReader(page, DN1_NEW);
    assert.equal(await page.evaluate(() => location.hash), "");
    await page.evaluate(() => (window.__noReload = 1));
    await page.evaluate((path) => {
      location.hash = `#/${path.slice(1)}`;
    }, DN2_NEW);
    await waitReader(page, DN2_NEW);
    assert.equal(await page.evaluate(() => window.__noReload), 1, "hashchange navigated in the SPA");
    assert.equal(await page.locator(".sutta-body").getAttribute("data-page"), DN2_NEW.slice(1));
    // A comment permalink hash must not navigate away.
    await page.evaluate(() => {
      location.hash = "garrul-comment-42";
    });
    await page.waitForTimeout(100);
    assert.equal(new URL(page.url()).pathname, DN2_NEW);
    assert.equal(await page.locator(".sutta-body").getAttribute("data-page"), DN2_NEW.slice(1));
    assertNoPageErrors(errors);
  } finally {
    await page.close();
  }
});
