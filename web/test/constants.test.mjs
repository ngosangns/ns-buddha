import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const M = await loadTs(new URL("../src/media.ts", import.meta.url).pathname, "media");
const P = await loadTs(new URL("../src/pin.ts", import.meta.url).pathname, "pin", {
  alias: { "solid-js": new URL("./fixtures/solid-signal.mjs", import.meta.url).pathname },
});

test("the narrow breakpoint is the single shared Tailwind lg query", () => {
  assert.equal(M.NARROW, "(width < 1025px)");
});

test("pinned row starts empty and follows the latest choice", () => {
  assert.equal(P.pinned(), null);
  P.setPinned("new/dn/a");
  assert.equal(P.pinned(), "new/dn/a");
  P.setPinned("new/dn/b");
  assert.equal(P.pinned(), "new/dn/b");
  P.setPinned(null);
  assert.equal(P.pinned(), null);
});
