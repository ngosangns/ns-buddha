# Bản đồ kiểm chứng: quy tắc, nơi cài đặt, nơi kiểm tra

Bản đồ này lập từ mã nguồn (`web/src`, `web/prerender`, `scripts/build-web.py`,
`web/package.json`), không từ các mô hình có sẵn. Mỗi hàng ghi quy tắc, tệp cài
đặt và thứ kiểm tra nó (mô hình TLA+ viết tay, bất biến/property test trên mã
thật, kiểm thử ví dụ, hoặc lý do chưa có gì kiểm tra). "Đã kiểm" không có
nghĩa là "đã chứng minh"; phần giới hạn ở cuối.

```bash
task check    # bộ nhanh, < 5 phút: coverage web + Python + property + TLA+ + e2e (nếu có Chrome/dist)
task formal   # property test formal + TLA+ + Python
task gate     # dựng data, build, unit/coverage, e2e, formal, UAT local
```

Chạy lẻ:

```bash
cd web && npm test                 # node --test + c8 (ngưỡng trong .c8rc.json)
cd web && npm run test:unit        # chỉ node --test, không đo coverage
cd web && npm run test:e2e         # Chrome thật trên web/dist (cần build trước)
python3 scripts/test_build_web.py  # kiểm thử build script, chỉ dùng thư viện chuẩn
bash formal/run-tests.sh           # property test trên mã thật (cần web/public/data)
bash formal/run-specs.sh           # TLA+ với TLC (cần Java; tự tải tla2tools.jar 1.7.4, kiểm sha256)
```

`FC_SEED`, `FC_RUNS` mở rộng property test formal; mặc định là bộ nhanh.

Hook: `task hooks:install` đặt `core.hooksPath=.githooks` một lần cho bản clone;
`.githooks/pre-push` chạy `scripts/check.sh` khi commit đẩy lên có đổi mã trong
`web/src`, `web/prerender`, `web/test`, `web/e2e`, `formal`, `scripts/build-web.py`,
`scripts/test_build_web.py`, `web/package.json` hoặc `web/.c8rc.json`.

## 1. Máy trạng thái và thứ tự sự kiện

| ID | Quy tắc | Mã | Kiểm tra |
| --- | --- | --- | --- |
| S1 | "Bài sau" đi qua mỗi trang của một tập đúng một lần, "bài trước" đảo ngược, không lặp khi nhiều hàng chung một trang | `web/src/reading.ts` (`readingFrame`) | TLA+ `PageWalk` (`before` lỗi, `after` đúng); `I6`; `rules.property` hop; `web/test/reading.test.mjs` |
| S2 | Hàng sidebar đang đọc: nhiều nhất một hàng; hàng vừa chọn (pin) thắng khi nó trỏ trang đang mở; pin cũ không trỏ thì bị bỏ | `web/src/pin.ts`, `web/src/reading.ts` | TLA+ `PinnedRow`; `I3`, `I4`; `rules.property` pin tùy ý; `web/test/constants.test.mjs`, `reading.test.mjs` |
| S3 | Vị trí đọc được lưu cho trang cũ trước khi thay nội dung; cuộn trong lúc trang mới đang tải không ghi đè trang mới; tab Giải nghĩa không có phiên lưu | `web/src/pages/reader.tsx`, `web/src/session.ts`, `web/src/store.ts` | TLA+ `SavedPlace`; `web/test/store.test.mjs` (capture/restore), `session.test.mjs`; `web/e2e/states.test.mjs` (shelf saved place) |
| S4 | "Nội dung đang hiện thuộc trang được chọn sau cùng": trả lời muộn (thành công hay lỗi) của yêu cầu cũ không thay nội dung/không hiện lỗi cho trang mới | `web/src/pages/reader.tsx` (`present`, `token`, `job`) | TLA+ `ReaderRace` (`before` lỗi, `after` đúng); `web/e2e/states.test.mjs` (giữ phản hồi B, chọn C, thả B muộn; Back về B) |
| S5 | Lỗi tải kinh hiện thông báo tiếng Việt, URL giữ nguyên, trang cũ được lưu trước khi xoá, rời trang rồi mở lại thì tải lại được; không có promise bị bỏ rơi | `web/src/pages/reader.tsx` (`loadSutta`, `present`) | `web/e2e/states.test.mjs` (tải lần đầu lỗi, A→B lỗi rồi Back/A→B; lỗi muộn không bắn uncaught) |
| S6 | SPA: tab bản đọc, phím mũi tên, Back/Forward/tải lại giữ URL, hàng đang đọc, tab đã chọn; chuyển bản đọc theo hàng đang đọc và quay lại đúng trang cũ | `web/src/components/edition-tabs.tsx`, `web/src/reading.ts`, `web/src/nav.ts` | `I5`, `I7`; `rules.property` `editionHref`; `web/test/nav.test.mjs`; `web/e2e/focus.test.mjs`; UAT-04/07 |
| S7 | Chuyển cảnh: đi trong trang đọc–đọc không dùng View Transition; đi khác dùng khi không giảm chuyển động; hướng `inferDir` phân loại mở/sâu/đóng/back/forward/fade; lỗi `startViewTransition` vẫn đi tiếp | `web/src/nav.ts` | `web/test/nav.test.mjs` (bảng hướng, hàm frame, cờ reduced-motion/thiếu API/ném lỗi); UAT-09 |
| S8 | Bình luận chỉ tải khi cuộn tới hoặc hash `#comments`/`#garrul-comment-…`; lỗi tải hiện "Không tải được…" và nút "Thử lại" tải lại đúng trang; đổi trang đổi slug/title | `web/src/components/comments.tsx` | `web/e2e/focus.test.mjs` (lazy, theo trang, dịch vụ lỗi), `web/e2e/states.test.mjs` (thử lại thành công không reload) |
| S9 | Tab bản đọc là `tabs` thủ công (Enter/Space/mũi tên/Home/End), ngăn mục lục là `dialog` dưới 1025px (giữ focus, Esc, trả focus), bảng hiển thị là `popover` | `web/src/components/edition-tabs.tsx`, `reader-shell.tsx`, `appearance.tsx` | `web/e2e/focus.test.mjs`, `web/e2e/responsive.test.mjs`, `web/e2e/states.test.mjs` (popover, phím tắt, giới hạn cỡ chữ) |
| S10 | Lọc mục lục tập: khớp tên Việt/Pali/nhóm thì giữ cả con; không khớp hiện thông báo và ẩn danh sách; xoá lọc trả đủ; đổi sang tập/khác trong SPA thì xoá lọc và mọi hàng thuộc mục mới | `web/src/pages/volume.tsx`, `web/src/components/toc.tsx` | `web/e2e/states.test.mjs`; UAT-02 |
| S11 | Kệ sách: "Đọc tiếp" theo vị trí mới nhất (chỉ nhánh `new`), danh sách đánh dấu (chỉ nhánh `new`), xoá dấu cập nhật ngay không reload | `web/src/pages/shelf.tsx`, `web/src/store.ts` | `web/test/store.test.mjs` (`mostRecent`, bookmarks); `web/e2e/states.test.mjs` (kệ + xoá dấu), thêm dấu |
| S12 | Thao tác đọc bàn phím: mũi tên trước/sau, `t`, `b`, `+`/`-`, `1/2/3`, `j`/`k` chỉ khi không ở input/textarea/có modifier/tablist | `web/src/pages/reader.tsx` | `web/e2e/focus.test.mjs` (phím tắt sau popover), `web/e2e/states.test.mjs` (`-`, `1/2/3`) |
| S13 | Cửa sổ `/note/*` (worker sinh lúc build): đường dẫn thật 200 `noindex`, sai 404, thiếu đường dẫn cuối 301 giữ query, bảng chuyển hướng 301, mã hoá hỏng 404 | `web/scripts/prerender.mjs` (sinh `_worker.js`) | `web/test/worker.test.mjs`, `web/test/seo.test.mjs` |

## 2. Quy tắc bảo toàn, giới hạn và dữ liệu lưu

| ID | Quy tắc | Mã | Kiểm tra |
| --- | --- | --- | --- |
| C1 | Mọi URL cho một view hợp lệ, không ném; mọi trang trong catalog tự mở đúng nó (kể cả `/note/`); nhóm không có `path` là trang mục lục, không có `/note/` | `web/src/resolve.ts`, `web/src/catalog.ts` | `I1`; `rules.property` mọi node catalog; `web/test/catalog-resolve.test.mjs` (nhánh lỗi, mã hoá, dấu `/`, thiếu trang); `web/e2e/states.test.mjs` (trang thiếu) |
| C2 | Mọi liên kết trong trang đọc (trước/sau/tab) mở được trang; tab cùng bản trỏ lại đúng trang | `web/src/reading.ts` (`editionHref`), `web/src/components/edition-tabs.tsx` | `I2`; `rules.property` `editionHref`; `web/test/edition-switch.test.mjs`; `web/test/reading.test.mjs` (SN/Vinaya không thay sutta khác) |
| C3 | Không bịa bản song song: bản dịch mới có bản Pali/sưu tầm hoặc `null`; SN/Vinaya thiếu hàng thì không lấy sutta lân cận; chuyển bản không tráo hàng | `web/src/editions.ts` (`buildIndex`, `parallelEdition`, `canonRoutesFor`), `reading.ts` | `rules.property`; `web/test/edition-switch.test.mjs`, `toc-sn*`, `toc-an`, `kn-bridges`, `an-pali`, `vn-sections`, `vn-sn`; `web/test/reading.test.mjs` (guard SN/Vinaya) |
| C4 | Thứ tự canon của các nhóm trong tập và ổn định; bỏ trang mở đầu (`mo-dau`/"Mở đầu"), gộp nhóm tiêu đề trùng, idempotent trên dữ liệu thật | `web/src/editions.ts` (`canonOrder`, `canonVolume`, `collapseEcho`, `isFrontMatter`) | `rules.property` (thứ tự canon, không còn front matter); `web/test/reading.test.mjs` (sắp xếp, gộp, prune, fixture); `web/test/catalog-resolve.test.mjs` |
| C5 | Mỗi trang catalog có tệp văn bản, đúng đường dẫn `texts/<route>.html`; mọi tệp văn bản thuộc một trang; mọi trang được prerender mang đúng đoạn văn bản gốc | `scripts/build-web.py`, `web/scripts/prerender.mjs`, `web/prerender/render.ts` | `web/test/data-integrity.test.mjs`; `web/test/prerender.test.mjs` |
| C6 | Pre-render: mỗi trang có title/description riêng (trùng thì thêm đuôi), canonical tự trỏ hoặc trỏ bản đầu khi văn bản trùng, hreflang `pi`↔`vi` + `x-default` khi có bản song song, `lastmod` đổi khi và chỉ khi băm nội dung đổi, sitemap chứa đúng trang indexable, tách index trên 45.000 URL, trang 404 `noindex` không tải app nhưng theo nền người đọc | `web/prerender/render.ts`, `web/scripts/prerender.mjs` | `web/test/prerender.test.mjs` (băm/lastmod, canonical trùng, hreflang, 404, cắt tiêu đề/mô tả, `sitemapsFor` 45.000/45.001); `web/test/seo.test.mjs` (toàn bộ 10.994 trang thật, sitemap, liên kết từ trang chủ, h1, icon) |
| C7 | Catalog build: mọi route duy nhất đúng cây; tên chuẩn NFC; id cục bộ duy nhất; `pack_paragraphs` không mất byte nào; `strip_tags`/`clean_title`/`sanitize_for_html_export` chỉ bỏ điều khiển; `emit_units` giữ con khi gặp tiêu đề rác, gộp/tách đúng; `--only <nhóm>` vẫn dựng đúng nhóm | `scripts/build-web.py` | `scripts/test_build_web.py` (26 test, gồm property id duy nhất, bảo toàn byte, cây heading, emit/pack, `build_vn`/`build_grouped`/`main` với Typst giả lập); `web/test/data-integrity.test.mjs` trên dữ liệu thật; `task web:data` trong gate |
| C8 | Slug bình luận của mọi route ≤ 195 ký tự, chỉ ký tự an toàn, không cắt/đụng nhau; đường dẫn có thể đổi slug khi đổi trang | `web/src/components/comments.tsx` (`slugFor`), `web/test/data-integrity.test.mjs` | `web/test/data-integrity.test.mjs` (rút từ giới hạn cắt 200 của `slugFor`); `web/e2e/focus.test.mjs` (slug theo trang) |
| C9 | Cài đặt: theme chỉ `paper`/`sepia`/`night`, cỡ chữ 0.9–1.8, sai kiểu/giá trị về mặc định; nút +/- kẹp trong [0.9,1.8]; lưu đọc lại được sau reload | `web/src/store.ts` (`loadSettings`), `web/src/app-state.tsx` (`bumpFont`, `cycleTheme`, `applySettings`) | `web/test/store.test.mjs` (biên, JSON hỏng); `web/e2e/states.test.mjs` (nền, kẹp cỡ chữ, lưu sau reload) |
| C10 | Vị trí đọc: `para`/`ratio` bị kẹp hợp lệ khi đọc/ghi; khôi phục theo đoạn nếu lệch tỉ lệ ≤0.2, theo `pn` khi chỉ số đổi do văn bản thêm đoạn (nếu `pn` còn), nếu không theo ratio rồi `scrollPx` cũ rồi đầu bài; nhãn `đoạn N`/`%`/`đầu bài` | `web/src/store.ts` (`capturePlace`, `restorePlace`, `placeLabel`, `parsePlace`) | `web/test/store.test.mjs` (biên dòng đọc, kẹp, pn cũ bị lệch chỉ số, ratio xa, `scrollPx`, nhãn); TLA+ `SavedPlace` cho thứ tự lưu |
| C11 | Dữ liệu cũ: mảng tiến trình cũ (kể cả dòng hỏng/null) được chuyển sang dạng `{last, places}`, bỏ dòng hỏng không làm mất dòng tốt; sổ đánh dấu lọc dòng hỏng, khử trùng id, tối đa 200 mục giữ mục mới nhất; id đánh dấu là `route#para` | `web/src/store.ts` (`loadProgressStore`, `loadBookmarks`, `writeBookmarks`, `toggleBookmark`, `removeBookmark`, `bookmarkId`) | `web/test/store.test.mjs` (di chuyển cũ, hỏng kiểu, trần 200, trùng, xoá); `web/e2e/states.test.mjs` (kệ với dữ liệu hỏng/mảng cũ không crash, hiển thị dòng tốt) |
| C12 | Link hash cũ `#/…` được viết lại thành đường dẫn trước khi router đọc, giữ query thật, không nhận `#comments`; đổi hash lúc đang chạy cũng điều hướng | `web/src/paths.ts`, `web/src/app.tsx` (`onHash`) | `web/test/paths.test.mjs` (bảng hash, `prepareLocation`); `web/e2e/states.test.mjs` (mở link hash cũ và `hashchange`) |
| C13 | Chuyển hướng 301 cho `/vn`, `/pali`, `/new`, `/note` và các đường dẫn cũ trong `_redirects`; client tự về kệ với `/new`, `/note`, collection lạ | `web/public/_redirects`, `web/src/resolve.ts`, `web/src/pages/location.tsx` | `web/test/worker.test.mjs` (bảng note), `web/test/catalog-resolve.test.mjs`; UAT-06 |
| C14 | Quyền: không có tài khoản/đăng nhập/phiên/quyền trên máy chủ; mọi dữ liệu người dùng (cài đặt, tiến trình, dấu) chỉ trong `localStorage` cùng origin, không gửi đi; không có thanh toán | `web/src/store.ts`, `web/src/app-state.tsx` | Không có quy tắc quyền để mô hình hoá. `web/e2e/states.test.mjs` chạy hồ sơ trình duyệt mới không đăng nhập, dữ liệu mặc định; bình luận là dịch vụ ngoài `comments.gnas.dev` (kho infra, ngoài phạm vi repo này) |

## 3. Mô hình TLA+ (`specs/`)

Mỗi mô hình có cấu hình `before` (thiết kế cũ, TLC phải tìm phản ví dụ, exit 12) và `after` (bất biến phải đúng, exit 0).

| Mô hình | Luật được mô hình hoá | Mã thật | Test trên mã thật nối mô hình |
| --- | --- | --- | --- |
| `PageWalk` | "Bài sau" theo hàng sidebar cũ lặp vòng khi nhiều hàng chung trang; bản mới đi theo các trang của bản đọc | `web/src/reading.ts` | `I6`, `rules.property` hop |
| `PinnedRow` | Hàng chung trang: kiểu cũ đổi trang mà không đổi hàng đang đọc; kiểu mới pin thắng khi còn trỏ trang | `web/src/pin.ts`, `web/src/reading.ts` | `I3`, `I4`, `rules.property` pin |
| `SavedPlace` | Tab Giải nghĩa ghi đè vị trí; cuộn trong lúc trang sau tải bị mất; bản mới lưu trang cũ trước khi thay | `web/src/pages/reader.tsx`, `web/src/session.ts`, `web/src/store.ts` | `web/test/store.test.mjs`, `web/test/session.test.mjs` |
| `ReaderRace` | Trả lời cũ về muộn thay nội dung/đặt lỗi cho trang mới; bản mới chỉ nhận trả lời của yêu cầu mới nhất | `web/src/pages/reader.tsx` (`job`, `token`) | `web/e2e/states.test.mjs` (giữ B, chọn C, thả B muộn; B lỗi muộn; Back) |

Mô hình TLA+ viết tay theo mã, không sinh từ mã. Sửa các tệp trong cột "Mã thật" thì phải xem lại mô hình và test nối.

## 4. Property test trên mã thật

- `formal/tests/navigation.property.test.mjs` — `I1`–`I7` trên catalog thật (bundle `editions`, `reading`, `resolve`, `catalog`): resolve toàn phần; liên kết đóng; một hàng hiện hành; pin; đổi bản; đi tới/lùi; chuỗi thao tác bất kỳ.
- `formal/tests/rules.property.test.mjs` — mọi node catalog tự mở; vị trí `pos` và hop của `readingFrame`; pin tuỳ ý chỉ đổi hàng khi còn trỏ; `editionHref` mở đích thật; đổi bản không tráo hàng; thứ tự canon.
- `web/test/*.test.mjs` — `store/session/nav/paths/reading/catalog-resolve/prerender/worker/...` (chạy cùng `npm test`); `web/test/data-integrity.test.mjs` và `web/test/seo.test.mjs` kiểm toàn bộ dữ liệu và dist thật.
- `web/e2e/*.test.mjs` — Chrome thật trên bản build production: focus/tab/drawer/bàn phím, responsive 360/768/1280, các trạng thái kệ/tập/đọc/lỗi/muộn/bình luận/giao diện/404/quyền riêng tư.
- `scripts/test_build_web.py` — hàm thuần của `scripts/build-web.py`: làm sạch/tiêu đề/Pali/id cục bộ (500 tiêu đề ngẫu nhiên, cố định seed), bảo toàn byte khi chia đoạn (100 html ngẫu nhiên), cây heading, `emit_units`, `build_vn`, `build_grouped`, `main` (Typst được giả lập; không cần binary typst).

Đo coverage (`cd web && npm test` dùng c8 và ngưỡng trong `web/.c8rc.json`, hiện lines 99 / branches 91 / functions 97 / statements 99):
- `web/src/*.ts` logic (trừ `types.ts`, `logo.ts`, `app.tsx`, `main.tsx`, `app-state.tsx`, `components/`, `pages/` — các màn hình TSX được kiểm bằng e2e trình duyệt, không tính vào dòng): 99.89% dòng / 93.96% nhánh.
- `web/prerender/render.ts`: 100% dòng / 82.06% nhánh.
- `scripts/build-web.py`: 94.7% dòng / 90.3% nhánh (coverage.py, đo ngoài repo bằng `coverage` của Python).

## 5. Những gì bản đồ này không chứng minh

- TLA+ là mô hình viết tay, trừu tượng hoá mã; không kiểm tra DOM, mạng, thời gian thực, debounce 180ms, IntersectionObserver, focus, View Transition, hay nhiều tab cùng lúc. `ReaderRace` có trần `MaxReq = 2` và 2 sutta; `SavedPlace` 2 sutta 3 đoạn; `PinnedRow` 4 hàng 2 bản; `PageWalk` 5 trang 8 hàng. Không có kiểm tra liveness/công bằng.
- Không có mô hình hình thức cho: hai tab cùng ghi `localStorage` (đọc–ghi–sửa không nguyên tử: lần ghi sau có thể mất tiến trình/dấu của tab kia — chưa sửa, chưa kiểm), sự kiện `pagehide`/`visibilitychange`, thứ tự script bình luận bên ngoài, hay chuỗi chuyển cảnh trình duyệt.
- Property test chạy trên tập hữu hạn hoặc mẫu ngẫu nhiên có seed (`FC_RUNS`); không phải chứng minh cho mọi catalog/URL. `editions.ts` có các bảng tay (`VN_AN_PHAM`, `AN_PALI`, `SN_FIXED`, `VIN_PALI`, `VIN_VN`, `VN_SN`, `VN_SN_CONTINUED`); tính đúng của bảng được kiểm bằng test nội dung trên dữ liệu thật, không có bất biến hình thức cho từng bảng. `alignStems` không được property test độc lập (nội bộ không export), chỉ kiểm qua kết quả trên catalog thật.
- `scripts/build-web.py`: các regex cho HTML của Typst và `mark_collected_kn` được kiểm bằng ví dụ/nguồn thật (26 test + `task web:data`), không phải chứng minh cho mọi HTML Typst; test nhanh giả lập `compile_typst`, không chạy binary `typst`.
- `web/prerender/render.ts`: băm nội dung 48-bit không được chứng minh không đụng; `sitemapsFor` được kiểm bằng mảng tổng hợp 45.000/45.002 mục, không dựng 45.000 trang thật (build thật hiện 10.994 trang). Đồng hồ `lastmod` theo ngày UTC.
- Nội dung kinh/typst và dịch nghĩa không được kiểm hình thức trong repo này; các test nội dung chỉ kiểm các đoạn đã rà và cấu trúc file.
- Dịch vụ bình luận (`comments.gnas.dev`, Turnstile, moderation) và Cloudflare Pages/worker thật không được gọi trong test; worker chỉ được gọi trực tiếp bằng `Request` giả lập.
