// Properties of the real reader state and mapping functions that the TLA+
// models describe by hand. The catalog is real; URLs and pins are generated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { R, catalog, EDITIONS, volumesOf, pagesOf, rowsOf, open, isTarget, NIKAYAS } from './reader.mjs';

const SEED = Number(process.env.FC_SEED ?? 20261227);
const RUNS = Number(process.env.FC_RUNS ?? 300);

const ALL_NODES = [];
for (const col of catalog.collections) {
  for (const vol of col.volumes) {
    const walk = (node) => {
      ALL_NODES.push({ col, vol, node });
      for (const child of node.children ?? []) walk(child);
    };
    walk(vol);
  }
}
const PAGES = EDITIONS.flatMap((ed) => volumesOf(ed).flatMap((vol) => pagesOf(vol).map((node) => ({ ed, vol, node }))));
const report = (bad) => assert.deepEqual(bad.slice(0, 10), [], `${bad.length} violations`);

test('every catalog node resolves to its own view; every leaf is readable and has a note', () => {
  const bad = [];
  for (const { col, vol, node } of ALL_NODES) {
    if (!EDITIONS.includes(col.id)) continue;
    const view = R.resolve(catalog, `/${node.route}`);
    if (node.path) {
      if (view.kind !== 'reader' || view.node.route !== node.route || view.commentary) bad.push(`reader ${node.route} -> ${view.kind}`);
      const note = R.resolve(catalog, `/note/${node.route}`);
      if (note.kind !== 'reader' || note.node.route !== node.route || !note.commentary) bad.push(`note ${node.route} -> ${note.kind}`);
    } else {
      if (view.kind !== 'volume' || view.node.route !== node.route) bad.push(`volume ${node.route} -> ${view.kind}`);
      if (R.resolve(catalog, `/note/${node.route}`).kind !== 'redirect') bad.push(`note group ${node.route}`);
    }
    if (R.viewTitle(catalog, view).length < 5) bad.push(`title ${node.route}`);
  }
  report(bad);
});

test('readingFrame position and hop links always belong to the open page', () => {
  const bad = [];
  fc.assert(
    fc.property(fc.constantFrom(...PAGES), fc.boolean(), ({ node }, commentary) => {
      const url = commentary ? `note/${node.route}` : node.route;
      const { frame } = open(url);
      const pos = frame.pos.match(/^(\d+)(?:–(\d+))? \/ (\d+)$/);
      assert.ok(pos, `${url} pos ${frame.pos}`);
      const lo = Number(pos[1]);
      const hi = Number(pos[2] ?? pos[1]);
      const total = Number(pos[3]);
      assert.ok(lo >= 1 && hi >= lo && hi <= total, `${url} pos ${frame.pos}`);
      assert.equal(frame.shared, R.leaves(frame.outline).filter((l) => frame.hrefOf(l) === url).length, `${url} shared`);
      for (const hop of [frame.prev, frame.next]) {
        if (!hop) continue;
        const target = R.resolve(catalog, `/${hop.href}`);
        assert.equal(target.kind, 'reader', `${url} hop ${hop.href}`);
        assert.equal(hop.href.startsWith('note/'), commentary, `${url} hop ${hop.href} note flag`);
      }
      if (frame.current) assert.equal(frame.hrefOf(frame.currentLeaf), url, `${url} current ${frame.current}`);
      if (frame.shared > 0) assert.ok(frame.current, `${url} has a current row`);
    }),
    { seed: SEED, numRuns: RUNS * 2 },
  );
  report(bad);
});

test('any arbitrary pin only changes the current row when it links to the open page', () => {
  const routes = [...new Set(ALL_NODES.map(({ node }) => node.route))];
  fc.assert(
    fc.property(fc.constantFrom(...PAGES), fc.option(fc.constantFrom(...routes), { nil: null }), ({ node }, pinned) => {
      const { frame, view } = open(node.route, pinned);
      if (frame.current === pinned && pinned !== null) {
        const leaf = R.leaves(frame.outline).find((l) => l.route === pinned);
        assert.ok(leaf && frame.hrefOf(leaf) === node.route, `${node.route} pinned ${pinned}`);
      }
      if (frame.shared > 0) assert.ok(frame.current, `${node.route} has a current row`);
      assert.equal(frame.edition, view.col.id === 'vn' || view.col.id === 'pali' ? view.col.id : 'new');
    }),
    { seed: SEED, numRuns: RUNS },
  );
});

test('editionHref: own tab stays, note adds note/, other tabs open a real target', () => {
  fc.assert(
    fc.property(fc.constantFrom(...PAGES), fc.constantFrom(...EDITIONS, 'note'), ({ node }, tab) => {
      const { view, frame } = open(node.route);
      const href = R.editionHref(catalog, view, frame.currentLeaf, tab);
      if (tab === 'note') assert.equal(href, `note/${node.route}`);
      if (tab === view.col.id) assert.equal(href, node.route);
      if (href) assert.ok(isTarget(href), `${node.route} tab ${tab} -> ${href}`);
    }),
    { seed: SEED, numRuns: RUNS * 4 },
  );
});

test('switching to another edition keeps or honestly drops the row, never picks a neighbour', () => {
  const rowsByNik = Object.fromEntries(NIKAYAS.map((nik) => [nik, rowsOf(nik)]));
  const bad = [];
  fc.assert(
    fc.property(fc.constantFrom(...NIKAYAS), fc.constantFrom(...EDITIONS), fc.nat(100000), (nik, from, pick) => {
      const rows = rowsByNik[nik];
      const row = rows[pick % rows.length];
      const start = from === 'new' ? row.route : R.parallelEdition(catalog, row, nik, from);
      if (!start) return;
      const there = open(start, row.route);
      if (!there.frame) return;
      for (const to of EDITIONS) {
        if (to === from) continue;
        const href = R.editionHref(catalog, there.view, there.frame.currentLeaf, to);
        if (!href) continue;
        const next = open(href, row.route);
        if (next.view.kind !== 'reader') {
          if (!href.startsWith('vn/sn/')) bad.push(`${row.route} ${from}->${to} -> ${href} not reader`);
          continue;
        }
        // If the target page carries this row, the row must be current there.
        if (next.frame.hrefOf(row) === href && next.frame.current !== row.route) {
          bad.push(`${row.route} ${from}->${to} ${href} current=${next.frame.current}`);
        }
      }
    }),
    { seed: SEED, numRuns: RUNS * 2 },
  );
  report(bad);
});

test('canonVolume keeps every section group in canon order and no front matter', () => {
  const CANON = {
    dn: ['silakkhandhavagga', 'mahavagga', 'pathikavagga'],
    mn: ['mulapannasa', 'majjhimapannasa', 'uparipannasa'],
    sn: ['sagathavagga', 'nidanavagga', 'khandhavagga', 'salayatanavagga', 'mahavagga'],
    an: ['ekakanipata', 'dukanipata', 'tikanipata', 'catukkanipata', 'pancakanipata', 'chakkanipata', 'sattakanipata', 'atthakanipata', 'navakanipata', 'dasakanipata', 'ekadasakanipata'],
    kn: ['khuddakapatha', 'dhammapada', 'udana', 'itivuttaka', 'suttanipata', 'vimanavatthu', 'petavatthu', 'buddhavamsa', 'cariyapitaka'],
    vinaya: ['parajika', 'pacittiya', 'mahavagga', 'culavagga'],
  };
  const bad = [];
  for (const nik of NIKAYAS) {
    const volume = R.canonVolume(catalog, nik);
    const ids = (volume.children ?? []).map((n) => n.id);
    const ranks = ids.map((id) => CANON[nik].indexOf(id));
    if (ranks.some((r, i) => r < 0 || (i > 0 && r < ranks[i - 1]))) bad.push(`${nik} order ${ids.join(',')}`);
    if (R.leaves(volume).some((leaf) => R.isFrontMatter(leaf))) bad.push(`${nik} has front matter`);
    // Canon order is stable when called twice.
    const again = R.canonOrder(nik, catalog.collections.find((c) => c.id === 'new').volumes.find((v) => v.id === nik).children);
    if (again.map((n) => n.id).join() !== R.canonOrder(nik, [...again]).map((n) => n.id).join()) bad.push(`${nik} unstable`);
  }
  report(bad);
});
