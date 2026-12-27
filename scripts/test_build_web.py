#!/usr/bin/env python3
"""Tests for the pure parts of the web data build (scripts/build-web.py)."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import pathlib
import random
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parent / "build-web.py"
SPEC = importlib.util.spec_from_file_location("build_web", SCRIPT)
bw = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(bw)


class TextHelpers(unittest.TestCase):
    def test_strip_tags_unescapes_and_collapses(self):
        self.assertEqual(bw.strip_tags("<p>a <b>b</b></p>"), "a b")
        self.assertEqual(bw.strip_tags("  a\n\t b  "), "a b")
        self.assertEqual(bw.visible_len("<p>abc</p>"), 3)

    def test_clean_title(self):
        self.assertEqual(bw.clean_title("1. Kinh &amp; <i>Đức</i>"), "1. Kinh & Đức")
        self.assertEqual(bw.clean_title(" Kinh A Như Vầy đã đến "), "Kinh A")
        self.assertEqual(bw.clean_title("Tên … phần sau"), "Tên")
        self.assertEqual(bw.clean_title("  -—–:  Kinh  nhiều   khoảng :  "), "Kinh nhiều khoảng")
        long = bw.clean_title("a" * 200)
        self.assertEqual(len(long), 138)
        self.assertTrue(long.endswith("…"))
        self.assertEqual(bw.clean_title("x" * 140), "x" * 140)

    def test_extract_pali(self):
        self.assertIsNone(bw.extract_pali("Kinh không ngoặc"))
        self.assertIsNone(bw.extract_pali("Kinh (không dấu)"))
        self.assertEqual(bw.extract_pali("Kinh (Paṭhama)"), "Paṭhama")
        self.assertEqual(bw.extract_pali("Kinh (SN 1.1) (Aniccasuttaṃ)"), "Aniccasuttaṃ")
        self.assertEqual(bw.extract_pali("Kinh (vaggo)"), "vaggo")
        self.assertEqual(bw.extract_pali("Kinh (không) (Paṭhama)"), "Paṭhama")

    def test_is_junk_title(self):
        self.assertTrue(bw.is_junk_title("Mục lục"))
        self.assertTrue(bw.is_junk_title("mục lục chi tiết"))
        self.assertTrue(bw.is_junk_title("Tập một"))
        self.assertTrue(bw.is_junk_title("Tập hai vinayapiṭake"))
        self.assertFalse(bw.is_junk_title("Tập một phần hai"))
        self.assertFalse(bw.is_junk_title("Mục lục " + "x" * 80))
        self.assertFalse(bw.is_junk_title("Kinh Một"))

    def test_ascii_fold(self):
        self.assertEqual(bw.ascii_fold("Đức Phật"), "Duc Phat")
        self.assertEqual(bw.ascii_fold("Paṭhama"), "Pathama")
        self.assertEqual(bw.ascii_fold("A1 b2"), "A1 b2")

    def test_make_local_id_forms_and_collisions(self):
        used: set[str] = set()
        self.assertEqual(bw.make_local_id("Lời giới thiệu", 1, used), "gioi-thieu")
        self.assertIn("gioi-thieu", used)
        self.assertEqual(bw.make_local_id("12. Kinh", 2, used), "12")
        self.assertEqual(bw.make_local_id("IV. Phẩm", 3, used), "iv")
        self.assertEqual(bw.make_local_id("Kinh Đặc Biệt", 4, used), "kinh-dac-biet")
        second = bw.make_local_id("Kinh Đặc Biệt", 5, used)
        self.assertIn(second, used)
        self.assertNotEqual(second, "kinh-dac-biet")
        self.assertEqual(second, "5")
        a = bw.make_local_id("!!!", 1, used)
        b = bw.make_local_id("!!!", 1, used)
        self.assertEqual(a, "1")
        self.assertEqual(b, "2")
        self.assertEqual(len(used), 7)
        self.assertEqual(len(set(used)), len(used))

    def test_make_local_id_random_titles_stay_unique(self):
        rng = random.Random(20261227)
        words = ["Kinh", "Phẩm", "Một", "Hai", "12. ", "IV. ", "Lời giới thiệu", "!!!", "Đức", " ", "(", ")", "-"]
        used: set[str] = set()
        ids = []
        for i in range(500):
            title = "".join(rng.choice(words) for _ in range(rng.randint(0, 6)))
            ids.append(bw.make_local_id(title, i, used))
        self.assertEqual(len(used), 500)
        self.assertEqual(len(set(ids)), 500)
        self.assertTrue(all(ids))


class HtmlHelpers(unittest.TestCase):
    def test_pack_paragraphs_keeps_every_byte(self):
        samples = [
            "",
            "<p>a</p>",
            "<p>a</p><p>b</p><ol start='1'><li>x</li></ol><h2>T</h2><hr><p>c</p>",
            "<p>" + "x" * 100 + "</p><p>y</p>",
        ]
        for html in samples:
            for limit in (1, 10, 30, 1000):
                chunks = bw.pack_paragraphs(html, limit)
                self.assertEqual("".join(chunks), html, (html, limit))
                self.assertGreaterEqual(len(chunks), 1)
        rng = random.Random(7)
        for _ in range(100):
            parts = [rng.choice(["<p>", "<h2>", "<ol>", "<ul>", "<hr>"]) + "z" * rng.randint(0, 40) for _ in range(rng.randint(0, 8))]
            html = "".join(parts)
            limit = rng.randint(1, 80)
            chunks = bw.pack_paragraphs(html, limit)
            self.assertEqual("".join(chunks), html)
            if len(chunks) > 1:
                for chunk in chunks[:-1]:
                    self.assertGreater(len(chunk), 0)

    def test_parse_tree_nesting_and_render(self):
        body = "<p>intro</p><h2>A</h2><p>a</p><h3>B</h3><p>b</p><h2>C</h2><p>c</p>"
        root = bw.parse_tree(body)
        self.assertEqual(root.render(), body)
        self.assertEqual([n.title for n in root.children], ["A", "C"])
        self.assertEqual([n.title for n in root.children[0].children], ["B"])
        self.assertEqual(root.total_size(), len(body))
        self.assertEqual(root.body_html, "<p>intro</p>")

        plain = bw.parse_tree("<p>no headings</p>")
        self.assertEqual(plain.children, [])
        self.assertEqual(plain.render(), "<p>no headings</p>")

        wrapped = bw.parse_tree("<h1>Volume</h1><h2>One</h2><p>x</p>")
        self.assertEqual(wrapped.title, "")
        self.assertEqual(wrapped.body_html, "")
        self.assertEqual([c.title for c in wrapped.children], ["One"])
        self.assertNotIn("Volume", wrapped.render())

        # A single top-level h2 with children is unwrapped as the volume title.
        level_jump = bw.parse_tree("<h2>A</h2><h4>D</h4><h3>C</h3><p>z</p>")
        self.assertEqual([c.title for c in level_jump.children], ["D", "C"])
        nested = bw.parse_tree("<p>intro</p><h2>A</h2><h4>D</h4><h3>C</h3><p>z</p>")
        self.assertEqual([c.title for c in nested.children], ["A"])
        self.assertEqual([c.title for c in nested.children[0].children], ["D", "C"])

    def test_postprocess_body(self):
        html = '<nav role="doc-toc">junk</nav><p>x<sup>12</sup></p>'
        self.assertEqual(bw.postprocess_body(html), '<p>x<sup class="pn">12</sup></p>')
        promoted = bw.postprocess_body('<ol start="5"><li><ol start="1"><li value="1">Xxxvaggo test</li></ol></li></ol>')
        self.assertEqual(promoted, "<h3>5. Xxxvaggo test</h3>")
        enum = bw.postprocess_body('<ol><li><p>3. Bālavaggo</p></li></ol>')
        self.assertIn("<h3>3. Bālavaggo</h3>", enum)
        untouched = bw.postprocess_body('<ol><li><p>3. Kẻ Ngu (Bālavaggo)</p></li></ol>')
        self.assertIn("<ol>", untouched)
        bare = bw.postprocess_body("<ol><li>Rāgapeyyālaṃ</li></ol>")
        self.assertIn("<h3> Rāgapeyyālaṃ</h3>", bare)
        demoted = bw.postprocess_body("<h3>14. Etadaggavaggo</h3><h3>1. Paṭhamavaggo</h3><h3>2. Dutiyavaggo</h3><h3>15. Next</h3>")
        self.assertEqual(
            demoted,
            "<h3>14. Etadaggavaggo</h3><h4>1. Paṭhamavaggo</h4><h4>2. Dutiyavaggo</h4><h3>15. Next</h3>",
        )
        kept = bw.postprocess_body("<h3>14. A</h3><p>text</p><h3>1. B</h3>")
        self.assertEqual(kept, "<h3>14. A</h3><p>text</p><h3>1. B</h3>")

    def test_sanitize_for_html_export(self):
        controls = "".join(chr(c) for c in list(range(0, 9)) + [11, 12] + list(range(14, 32)) + [127, 128, 155, 159])
        text = "A\tB\nC\rD" + controls + "Đức 😀"
        out = bw.sanitize_for_html_export(text)
        self.assertEqual(out, "A\tB\nC\rDĐức 😀")
        self.assertEqual(bw.sanitize_for_html_export("#pad(x)[body]\nnext"), "#block[body]\nnext")
        self.assertEqual(bw.sanitize_for_html_export("a #pad(x)[b]"), "a #pad(x)[b]")

    def test_promote_heading_and_inner_body(self):
        self.assertEqual(bw.promote_heading("<h2>A</h2><h2>B</h2>"), "<h1>A</h1><h2>B</h2>")
        self.assertEqual(bw.promote_heading("<p>no heading</p>"), "<p>no heading</p>")
        self.assertEqual(bw.promote_heading("<h3>A</h3>"), "<h1>A</h1>")
        self.assertEqual(bw.inner_body("<html><body class='x'>hi</body></html>"), "hi")
        self.assertEqual(bw.inner_body("just text"), "just text")

    def test_looks_like_suttas(self):
        mk = lambda t: bw.Node(level=2, title=t, heading_html="", body_html="")
        self.assertFalse(bw.looks_like_suttas([]))
        self.assertTrue(bw.looks_like_suttas([mk("AN 1.1")]))
        self.assertFalse(bw.looks_like_suttas([mk("A"), mk("B")]))
        self.assertTrue(bw.looks_like_suttas([mk("1. A"), mk("2. B")]))
        self.assertFalse(bw.looks_like_suttas([mk("1. A"), mk("B")]))
        self.assertTrue(bw.looks_like_suttas([mk("Kinh A"), mk("Kinh B")]))
        self.assertTrue(bw.looks_like_suttas([mk("IV. A"), mk("Kinh B"), mk("C"), mk("D")]))


class Units(unittest.TestCase):
    def setUp(self):
        self._max = bw.MAX_UNIT
        self._over = bw.OVERSIZE
        self._min = bw.MIN_TEXT

    def tearDown(self):
        bw.MAX_UNIT = self._max
        bw.OVERSIZE = self._over
        bw.MIN_TEXT = self._min

    def node(self, title, body="", level=2, children=None):
        n = bw.Node(level=level, title=title, heading_html=f"<h{level}>{title}</h{level}>", body_html=body)
        n.children = children or []
        return n

    def test_pack_or_single(self):
        bw.OVERSIZE = 50
        bw.MAX_UNIT = 20
        small = bw.pack_or_single("A", "<p>x</p>", None, "a")
        self.assertEqual(small.html, "<p>x</p>")
        grouped = bw.pack_or_single("A", "<p>" + "x" * 20 + "</p><p>" + "y" * 20 + "</p>", "Pali", "a")
        self.assertIsNone(grouped.html)
        self.assertEqual(grouped.pali, "Pali")
        self.assertGreater(len(grouped.children), 1)
        self.assertTrue(all(c.rel_id == str(i + 1) for i, c in enumerate(grouped.children)))
        self.assertTrue(grouped.children[0].title.endswith("phần 1"))
        self.assertEqual(grouped.children[0].pali, "Pali")
        self.assertIsNone(grouped.children[1].pali)

    def test_promote_flat_structural(self):
        wrap = bw.Unit(rel_id="tap-i", title="TẬP I", pali=None, html=None, children=[
            bw.Unit(rel_id="x", title="Một", pali=None, html="<p>1</p>"),
            bw.Unit(rel_id="x", title="Hai", pali=None, html="<p>2</p>"),
        ])
        plain = bw.Unit(rel_id="y", title="Ba", pali=None, html="<p>3</p>")
        out = bw.flatten_structural([wrap, plain])
        self.assertEqual([u.title for u in out], ["Một", "Hai", "Ba"])
        self.assertEqual(len({u.rel_id for u in out}), 3)
        dup = [bw.Unit(rel_id="z", title="A", pali=None, html="1"), bw.Unit(rel_id="z", title="B", pali=None, html="2")]
        flat = bw.flatten_structural(dup)
        self.assertEqual(len({u.rel_id for u in flat}), 2)

    def test_emit_units_shapes(self):
        bw.MIN_TEXT = 5
        bw.MAX_UNIT = 10_000
        # Root body short: no "Mở đầu" wrapper; children emitted.
        root = self.node("", "x", 0, [self.node("1. Kinh Một", "<p>Nội dung đủ dài</p>")])
        wrapper = bw.emit_units(root, 0, set())
        self.assertEqual([u.title for u in wrapper.children], ["1. Kinh Một"])
        # Root body long enough: intro unit first.
        root2 = self.node("", "<p>" + "a" * 20 + "</p>", 0, [self.node("1. Kinh Một", "<p>Nội dung</p>")])
        wrapper2 = bw.emit_units(root2, 0, set())
        self.assertEqual(wrapper2.children[0].rel_id, "mo-dau")
        self.assertEqual(wrapper2.children[1].rel_id, "1")
        # Empty leaf is dropped; real leaf is kept with its Pali name.
        empty = self.node("X", "<p>x</p>")
        self.assertIsNone(bw.emit_units(empty, 1, set()))
        real = self.node("2. Kinh Hai (Dutiyasuttaṃ)", "<p>Nội dung đủ dài để giữ</p>")
        unit = bw.emit_units(real, 1, set())
        self.assertEqual(unit.rel_id, "2")
        self.assertEqual(unit.pali, "Dutiyasuttaṃ")
        # Junk heading keeps its descendants, lifting a single child.
        junk = self.node("Mục lục", "", 2, [self.node("3. Kinh Ba", "<p>Nội dung đủ dài</p>")])
        lifted = bw.emit_units(junk, 1, set())
        self.assertEqual(lifted.title, "3. Kinh Ba")
        self.assertEqual(lifted.rel_id, "3")
        # Junk heading with several children becomes a group; intro body stays as mo-dau child.
        junk2 = self.node("Mục lục", "<p>" + "b" * 20 + "</p>", 2, [
            self.node("4. Kinh Bốn", "<p>Nội dung đủ dài</p>"),
            self.node("5. Kinh Năm", "<p>Nội dung đủ dài</p>"),
        ])
        group = bw.emit_units(junk2, 1, set())
        self.assertEqual(group.html, "<p>" + "b" * 20 + "</p>")
        self.assertEqual([c.title for c in group.children], ["4. Kinh Bốn", "5. Kinh Năm"])

    def test_emit_units_big_node_groups_children_and_single_child_collapses(self):
        bw.MIN_TEXT = 5
        bw.MAX_UNIT = 80
        big = self.node("Phẩm Lớn", "", 2, [
            self.node("1. Kinh Một", "<p>Nội dung đủ dài một chút</p>"),
            self.node("2. Kinh Hai", "<p>Nội dung đủ dài hai chút</p>"),
        ])
        group = bw.emit_units(big, 1, set())
        self.assertIsNone(group.html)
        self.assertEqual(group.title, "Phẩm Lớn")
        self.assertEqual([c.title for c in group.children], ["Phẩm Lớn — mở đầu", "1. Kinh Một", "2. Kinh Hai"])
        # Too big but only one surviving child: the child takes the parent's id.
        one = self.node("Phẩm Một Con", "<p>" + "z" * 120 + "</p>", 2, [])
        bw.MAX_UNIT = 50
        single = bw.emit_units(one, 1, set())
        self.assertIsNotNone(single)
        # A node with a real intro body becomes an intro child inside the group.
        intro = self.node("Phẩm Có Mở Đầu", "<p>" + "m" * 120 + "</p>", 2, [
            self.node("9. Kinh Chín", "<p>" + "n" * 100 + "</p>"),
            self.node("10. Kinh Mười", "<p>" + "o" * 100 + "</p>"),
        ])
        grouped = bw.emit_units(intro, 1, set())
        self.assertIsNone(grouped.html)
        self.assertEqual(grouped.children[0].rel_id, "mo-dau")

    def test_write_units_and_count_leaves(self):
        units = [
            bw.Unit(rel_id="mo-dau", title="Mở đầu", pali=None, html="<h2>Mở</h2><p>x</p>"),
            bw.Unit(rel_id="g", title="Nhóm", pali="Gaṇa", html=None, children=[
                bw.Unit(rel_id="1", title="Một", pali="Paṭhama", html="<p>one</p>"),
            ]),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            texts = pathlib.Path(tmp)
            nodes = bw.write_units(units, texts, "new/dn", pathlib.Path("new/dn"))
            self.assertEqual([n["route"] for n in nodes], ["new/dn/mo-dau", "new/dn/g"])
            self.assertEqual(nodes[1]["children"][0]["route"], "new/dn/g/1")
            self.assertEqual(nodes[1]["children"][0]["pali"], "Paṭhama")
            self.assertIsNone(nodes[1].get("path"))
            self.assertEqual(nodes[0]["path"], "texts/new/dn/mo-dau.html")
            file = texts / "new/dn/mo-dau.html"
            self.assertTrue(file.read_text(encoding="utf-8").startswith("<h1>Mở</h1>"))
            self.assertTrue((texts / "new/dn/g/1.html").exists())
            self.assertEqual(bw.count_leaves(nodes), 2)

    def test_grouped_file_names_and_titles(self):
        self.assertEqual(bw.slug_from_filename("01. Silakkhandhavagga-Pham.typ"), "silakkhandhavagga")
        self.assertEqual(bw.slug_from_filename("!!!.typ"), "tap")
        self.assertEqual(bw.pretty_file_title("silakkhandhavagga-pham-gioi-uan.typ"), ("Silakkhandhavagga", "Phẩm Giới Uẩn"))
        self.assertEqual(bw.pretty_file_title("01. Foo-bar (x).typ"), ("Foo-bar (x)", None))
        with tempfile.TemporaryDirectory() as tmp:
            missing = bw.build_grouped("new", "AI", "blurb", pathlib.Path(tmp) / "missing", pathlib.Path(tmp), pathlib.Path(tmp), None)
            self.assertEqual(missing["volumes"], [])
            self.assertEqual(missing["id"], "new")

    def test_mark_collected_kn_checks_boundaries(self):
        with self.assertRaises(RuntimeError):
            bw.mark_collected_kn("no boundaries here")



class CompileAndTree(unittest.TestCase):
    def test_units_from_typ_parses_compiled_html(self):
        old = bw.compile_typst
        bw.compile_typst = lambda src, root: "<html><body><p>" + "a" * 30 + "</p><h2>1. Kinh Một</h2><p>" + "b" * 30 + "</p></body></html>"
        try:
            units = bw.units_from_typ(pathlib.Path("x.typ"), pathlib.Path("."))
            self.assertEqual([u.title for u in units], ["1. Kinh Một"])
        finally:
            bw.compile_typst = old

    def test_compile_typst_runs_typst_and_wraps_errors(self):
        import subprocess as real_subprocess

        calls = []

        def fake_run(cmd, env=None, capture_output=None, text=None, check=None):
            calls.append((cmd, env))
            dst = pathlib.Path(cmd[-1])
            dst.write_text("<html><body>ok</body></html>", encoding="utf-8")
            return real_subprocess.CompletedProcess(cmd, 0, "", "")

        old_run = bw.subprocess.run
        bw.subprocess.run = fake_run
        try:
            with tempfile.TemporaryDirectory() as tmp:
                root = pathlib.Path(tmp)
                src = root / "book.typ"
                src.write_text("plain text\x00with control", encoding="utf-8")
                out = bw.compile_typst(src, root)
                self.assertEqual(out, "<html><body>ok</body></html>")
                self.assertEqual(calls[0][1]["TYPST_FEATURES"], "html")
                # A control char changed the source: Typst ran on a cleaned copy.
                self.assertNotEqual(pathlib.Path(calls[0][0][-2]), src)

                clean = root / "clean.typ"
                clean.write_text("clean text", encoding="utf-8")
                bw.compile_typst(clean, root)
                self.assertEqual(pathlib.Path(calls[1][0][-2]), clean)

                bad_run = lambda cmd, **kw: real_subprocess.CompletedProcess(cmd, 1, "", "typst exploded")
                bw.subprocess.run = bad_run
                with self.assertRaisesRegex(RuntimeError, "typst exploded"):
                    bw.compile_typst(clean, root)

                missing_run = lambda cmd, **kw: real_subprocess.CompletedProcess(cmd, 0, "", "")
                bw.subprocess.run = missing_run
                with self.assertRaises(RuntimeError):
                    bw.compile_typst(clean, root)
        finally:
            bw.subprocess.run = old_run

    def test_mark_collected_kn_rewrites_story_numbers_and_checks_them(self):
        def heading(n):
            if n == 25:
                return "08, 09. (25, 26) Chuyện thứ hai mươi lăm"
            return f"{n} ({n}) Chuyện số {n}"

        vv = "\n".join(heading(n) for n in list(range(1, 26)) + list(range(27, 86)))
        pv = "\n".join(heading(n) for n in range(1, 52))
        text = "before\nChuyện Thiên Cung\nPhẩm I :\n" + vv + "\nChuyện Ngạ Quỷ Phẩm I :\n" + pv
        out = bw.mark_collected_kn(text)
        self.assertIn("=== Vimanavatthu\nPhẩm I :", out)
        self.assertIn("=== Petavatthu\nPhẩm I :", out)
        self.assertIn("==== 25–26. Chuyện thứ hai mươi lăm", out)
        self.assertIn("==== 1. Chuyện số 1", out)
        self.assertIn("==== 51. Chuyện số 51", out)
        vv_out = out.split("=== Vimanavatthu")[1].split("=== Petavatthu")[0]
        self.assertNotIn("==== 26. ", vv_out)
        with self.assertRaises(RuntimeError):
            bw.mark_collected_kn(text.replace(heading(3), ""))
        with self.assertRaises(RuntimeError):
            bw.mark_collected_kn("no boundaries")


class CatalogBuild(unittest.TestCase):
    """Builds against temporary trees with Typst calls stubbed out."""
    def setUp(self):
        self._units = bw.units_from_typ
        self._compile = bw.compile_typst

    def tearDown(self):
        bw.units_from_typ = self._units
        bw.compile_typst = self._compile

    def test_build_vn_uses_the_volume_map_and_only_filter(self):
        bw.units_from_typ = lambda src, root: [
            bw.Unit(rel_id="mo-dau", title="Mở đầu", pali=None, html="<p>intro</p>"),
            bw.Unit(rel_id="1", title="1. Kinh Một", pali="Paṭhama", html="<p>" + "x" * 100 + "</p>"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            texts = root / "web/public/data/texts"
            texts.mkdir(parents=True)
            folder = root / "kinh/kinh-tieng-viet-suu-tam"
            folder.mkdir(parents=True)
            for spec in bw.VN_VOLUMES:
                (folder / spec["file"]).write_text("x", encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                partial = bw.build_vn(root, texts, "vn/sn")
            self.assertEqual([v["id"] for v in partial["volumes"]], ["sn"])
            with contextlib.redirect_stdout(io.StringIO()):
                full = bw.build_vn(root, texts, None)
            self.assertEqual(len(full["volumes"]), len(bw.VN_VOLUMES))
            self.assertEqual(full["id"], "vn")
            vol = full["volumes"][0]
            self.assertEqual(vol["route"], "vn/dn")
            self.assertEqual(vol["leafCount"], 2)
            self.assertEqual(vol["children"][0]["route"], "vn/dn/mo-dau")
            self.assertTrue((texts / "vn/dn/mo-dau.html").exists())

    def test_build_grouped_reads_folders_files_and_only(self):
        bw.units_from_typ = lambda src, root: [
            bw.Unit(rel_id="1", title="1. Kinh Một", pali="Paṭhama", html="<p>nội dung đủ dài " + "x" * 80 + "</p>")
        ]
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            base = root / "kinh/new-base"
            folder = base / "truong-bo-pham-gioi"
            folder.mkdir(parents=True)
            (folder / "01. silakkhandhavagga-pham-gioi-uan.typ").write_text("x", encoding="utf-8")
            (folder / "02. khac.typ").write_text("x", encoding="utf-8")
            texts = root / "out"
            texts.mkdir()
            with contextlib.redirect_stdout(io.StringIO()):
                full = bw.build_grouped("new", "Bản dịch AI", "blurb", base, root, texts, None)
            self.assertEqual(full["id"], "new")
            self.assertEqual(len(full["volumes"]), 1)
            vol = full["volumes"][0]
            self.assertEqual(vol["id"], "dn")
            self.assertEqual(vol["title"], "Kinh Trường Bộ")
            self.assertEqual(vol["pali"], "Dīgha Nikāya")
            self.assertEqual(vol["leafCount"], 2)
            titles = [g["title"] for g in vol["children"]]
            self.assertIn("Phẩm Giới Uẩn", titles)
            self.assertTrue(all(g["route"].startswith("new/dn/") for g in vol["children"]))
            # Filter by group key keeps only that file.
            with contextlib.redirect_stdout(io.StringIO()):
                partial = bw.build_grouped("new", "AI", "b", base, root, texts, "new/dn/silakkhandhavagga")
            self.assertEqual(len(partial["volumes"][0]["children"]), 1)
            # Filter by volume key keeps all groups; a non-matching key keeps none.
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(len(bw.build_grouped("new", "AI", "b", base, root, texts, "new/dn")["volumes"][0]["children"]), 2)
                self.assertEqual(bw.build_grouped("new", "AI", "b", base, root, texts, "new/mn")["volumes"], [])
                # A different collection id/prefix combination still works.
                self.assertEqual(bw.build_grouped("pali", "Pali", "b", base, root, texts, None)["volumes"][0]["children"][0]["route"].split("/")[0], "pali")

    def test_compact_catalog_keeps_what_the_client_shows(self):
        catalog = {
            "title": "T",
            "subtitle": "S",
            "collections": [{
                "id": "new",
                "title": "AI",
                "blurb": "b",
                "volumes": [{
                    "id": "dn",
                    "title": "Trường",
                    "pali": "Dīgha",
                    "route": "new/dn",
                    "source": "x.typ",
                    "leafCount": 1,
                    "children": [
                        {"id": "1", "title": "Một", "route": "new/dn/1", "path": "texts/new/dn/1.html"},
                        {"id": "g", "title": "Nhóm", "route": "new/dn/g", "children": []},
                    ],
                }],
            }],
        }
        self.assertEqual(
            bw.compact_catalog(catalog),
            {
                "v": 2,
                "title": "T",
                "subtitle": "S",
                "collections": [{
                    "id": "new",
                    "title": "AI",
                    "blurb": "b",
                    "volumes": [{
                        "id": "dn",
                        "title": "Trường",
                        "pali": "Dīgha",
                        "leafCount": 1,
                        "children": [
                            {"id": "1", "title": "Một", "path": 1},
                            {"id": "g", "title": "Nhóm"},
                        ],
                    }],
                }],
            },
        )

    def test_parse_args_and_main_build_catalog(self):
        import sys

        old_argv = sys.argv
        old_vn = bw.build_vn
        old_grouped = bw.build_grouped
        calls = []

        def fake_vn(root, texts, only):
            calls.append(("vn", only))
            (texts / "vn").mkdir(parents=True, exist_ok=True)
            (texts / "vn" / "a.html").write_text("x", encoding="utf-8")
            return {"id": "vn", "title": "VN", "blurb": "b", "volumes": []}

        def fake_grouped(col_id, title, blurb, base, root, texts, only):
            calls.append((col_id, only))
            (texts / col_id).mkdir(parents=True, exist_ok=True)
            (texts / col_id / "b.html").write_text("x", encoding="utf-8")
            return {"id": col_id, "title": title, "blurb": blurb, "volumes": []}

        try:
            sys.argv = ["build-web.py", "--root", "/tmp/root", "--out", "/tmp/out", "--only", "/new/dn/"]
            args = bw.parse_args()
            self.assertEqual(args.only, "/new/dn/")
            self.assertEqual(args.root, pathlib.Path("/tmp/root"))
            sys.argv = ["build-web.py"]
            args0 = bw.parse_args()
            self.assertEqual(args0.root, bw.REPO)
            self.assertIsNone(args0.out)
            self.assertIsNone(args0.only)

            bw.build_vn = fake_vn
            bw.build_grouped = fake_grouped
            with tempfile.TemporaryDirectory() as tmp:
                root = pathlib.Path(tmp)
                out = root / "data"
                (out / "texts").mkdir(parents=True)
                (out / "texts" / "stale.html").write_text("old", encoding="utf-8")
                sys.argv = ["build-web.py", "--root", str(root), "--out", str(out)]
                with contextlib.redirect_stdout(io.StringIO()):
                    code = bw.main()
                self.assertEqual(code, 0)
                self.assertEqual([c[0] for c in calls[:3]], ["vn", "pali", "new"])
                self.assertFalse((out / "texts" / "stale.html").exists(), "full rebuild clears stale fragments")
                catalog = json.loads((out / "catalog.json").read_text(encoding="utf-8"))
                self.assertEqual([c["id"] for c in catalog["collections"]], ["vn", "pali", "new"])
                self.assertEqual(catalog["title"], "Thư viện Kinh điển Nam Tông")

                calls.clear()
                sys.argv = ["build-web.py", "--root", str(root), "--out", str(out), "--only", "new/dn/"]
                with contextlib.redirect_stdout(io.StringIO()):
                    code = bw.main()
                self.assertEqual(code, 0)
                self.assertEqual(calls, [("new", "new/dn")])
                self.assertTrue((out / "texts" / "vn" / "a.html").exists(), "partial rebuild keeps other collections")
        finally:
            sys.argv = old_argv
            bw.build_vn = old_vn
            bw.build_grouped = old_grouped


if __name__ == "__main__":
    unittest.main()
