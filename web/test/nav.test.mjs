import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCatalog } from "./catalog-fixture.mjs";
import { loadTs } from "./load-ts.mjs";

const N = await loadTs(new URL("../src/nav.ts", import.meta.url).pathname, "nav", {
  alias: { "solid-js": new URL("./fixtures/solid-signal.mjs", import.meta.url).pathname },
});
const cat = makeCatalog();

function setWindow({ reduced = false, transition } = {}) {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  globalThis.window = {
    matchMedia: () => ({ matches: reduced }),
    location: { pathname: "/" },
  };
  globalThis.document = transition ? { startViewTransition: transition } : {};
  return () => {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  };
}

test("inferDir classifies paths, edition switches, hierarchy and history moves", () => {
  const dir = (from, to, raw = to) => N.inferDir(from, to, raw);
  assert.equal(dir("/new/dn/1", "/new/dn/2", 1), "forward");
  assert.equal(dir("/new/dn/1", "/new/dn/2", -1), "back");
  assert.equal(dir("/new/dn/1", "/new/dn/2", 0), "forward");
  assert.equal(dir("/new/dn/1", null, "x"), "fade");
  assert.equal(dir("/new/dn/1", "/new/dn/1", "/new/dn/1"), "fade");
  assert.equal(dir("/new/dn/1?x=1", "/new/dn/1", "/new/dn/1?x=1"), "fade");
  assert.equal(dir("/note/new/dn/1", "/new/dn/1", "/new/dn/1"), "fade");
  assert.equal(dir("/new/dn/1", "/pali/dn/1", "/pali/dn/1"), "fade");
  assert.equal(dir("/new/dn/1", "/note/pali/dn/1", "/note/pali/dn/1"), "fade");
  assert.equal(dir("/", "/new/dn", "/new/dn"), "open");
  assert.equal(dir("/new/dn", "/", "/"), "close");
  assert.equal(dir("/new", "/new/dn", "/new/dn"), "deeper");
  assert.equal(dir("/new/dn", "/new", "/new"), "close");
  assert.equal(dir("/new/dn", "/vn/an", "/vn/an"), "fade");
  assert.equal(dir("/new/dn", "/new/an", "/new/an"), "fade");
  assert.equal(dir("/new/dn", "/new/dn/extra", "/new/dn/extra"), "deeper");
  assert.equal(dir("/new/dn/extra", "/new/dn", "/new/dn"), "close");
  assert.equal(dir("/new/dn", "/new/dnx", "/new/dnx"), "fade");
  assert.equal(N.inferDir("/new/dn", "/new%ZZ", "/new%ZZ"), "fade");
  assert.equal(N.inferDir("/new/dn", "", ""), "fade");
});

test("motionOk reads prefers-reduced-motion", () => {
  let restore = setWindow({ reduced: false });
  assert.equal(N.motionOk(), true);
  restore();
  restore = setWindow({ reduced: true });
  assert.equal(N.motionOk(), false);
  restore();
});

test("frames differ by direction and cover both enter and leave", () => {
  for (const dir of ["back", "forward", "deeper", "open", "close", "fade"]) {
    const out = N.outFrames(dir);
    const inn = N.inFrames(dir);
    assert.equal(out.length, 2, dir);
    assert.equal(inn.length, 2, dir);
    assert.ok(out[0].opacity === 1 && inn[1].opacity === 1, dir);
    assert.ok(out[1].opacity === 0 && inn[0].opacity === 0, dir);
  }
  assert.equal(N.outFrames("back")[1].transform, "translateX(28px)");
  assert.equal(N.inFrames("back")[0].transform, "translateX(-28px)");
  assert.equal(N.outFrames("forward")[1].transform, "translateX(-28px)");
  assert.equal(N.inFrames("forward")[0].transform, "translateX(28px)");
  assert.equal(N.outFrames("deeper")[1].transform, "translateX(-28px)");
  assert.equal(N.inFrames("open")[0].transform, "translateY(16px)");
  assert.equal(N.outFrames("fade")[1].transform, "translateY(8px)");
  assert.deepEqual(N.inFrames("fade"), [{ opacity: 0 }, { opacity: 1 }]);
});

function event(from, to, extra = {}) {
  return {
    from: { pathname: from },
    to,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    retried: [],
    retry(value) {
      this.retried.push(value);
    },
    ...extra,
  };
}

test("reading-to-reading moves skip view transitions; other moves use them when motion is allowed", async () => {
  let starts = 0;
  let lastUpdate;
  let restore = setWindow({
    reduced: false,
    transition(update) {
      starts += 1;
      lastUpdate = update;
      return { finished: Promise.resolve() };
    },
  });
  try {
    const move = N.installTransitions(cat);
    const reading = event("/new/dn/a", "/new/dn/b");
    move(reading);
    assert.equal(reading.defaultPrevented, false);
    assert.equal(starts, 0);
    assert.equal(N.navDir(), "fade");

    // Explicit arm wins once, then is cleared.
    N.arm("deeper");
    move(event("/new/dn/a", "/new/dn/b"));
    assert.equal(N.navDir(), "deeper");
    move(event("/new/dn/a", "/new/dn/b"));
    assert.equal(N.navDir(), "fade");

    const open = event("/", "/new/dn/a");
    move(open);
    assert.equal(open.defaultPrevented, true);
    assert.equal(starts, 1);
    assert.equal(N.navDir(), "open");
    const pending = lastUpdate();
    assert.deepEqual(open.retried, [true]);
    await pending;

    // History moves (numeric) never transition.
    const back = event("/new/dn/a", -1);
    move(back);
    assert.equal(back.defaultPrevented, false);
    assert.equal(starts, 1);
    assert.equal(N.navDir(), "back");
    move(event("/new/dn/a", 1));
    assert.equal(N.navDir(), "forward");

    // Already-prevented events are respected.
    const prevented = event("/", "/new/dn/a", { defaultPrevented: true });
    move(prevented);
    assert.equal(starts, 1);
    move(event("/new/dn/a", "/new/dn/b", { defaultPrevented: true }));
  } finally {
    restore();
  }
});

test("no view transition when motion is reduced, unsupported or start throws", () => {
  let restore = setWindow({ reduced: true, transition: () => assert.fail("must not start") });
  try {
    const move = N.installTransitions(cat);
    const e = event("/", "/new/dn/a");
    move(e);
    assert.equal(e.defaultPrevented, false);
    assert.equal(N.navDir(), "open");
  } finally {
    restore();
  }

  restore = setWindow({ reduced: false });
  try {
    const move = N.installTransitions(cat);
    const e = event("/", "/new/dn/a");
    move(e);
    assert.equal(e.defaultPrevented, false);
    assert.equal(N.navDir(), "open");
  } finally {
    restore();
  }

  restore = setWindow({
    reduced: false,
    transition() {
      throw new Error("cannot start");
    },
  });
  try {
    const move = N.installTransitions(cat);
    const e = event("/", "/new/dn/a");
    move(e);
    assert.equal(e.defaultPrevented, true, "prevented before trying");
    assert.deepEqual(e.retried, [true], "retried after the failed start");
  } finally {
    restore();
  }

  // String `to` that cannot be resolved uses the current pathname; same path fades.
  restore = setWindow({ reduced: false, transition: () => ({ finished: Promise.resolve() }) });
  try {
    const move = N.installTransitions(cat);
    const e = event("/new/dn/a", 2);
    move(e);
    assert.equal(N.navDir(), "forward");
  } finally {
    restore();
  }
});
