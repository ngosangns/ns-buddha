// A tiny catalog with one volume per edition to exercise mapping and view
// logic on known shapes; the real catalog is exercised by the other suites.
export function leaf(ed, id, title, extra = {}) {
  const route = `${ed}/dn/${id}`;
  return { id, title, route, path: `texts/${route}.html`, ...extra };
}

export function makeCatalog() {
  const newRows = [
    { id: "mo-dau", title: "Mở đầu", route: "new/dn/mo-dau", path: "texts/new/dn/mo-dau.html" },
    leaf("new", "a", "1. Kinh Một"),
    leaf("new", "b", "1. Kinh Một lần nữa"),
    leaf("new", "c", "2. Kinh Hai"),
    leaf("new", "z", "Không số"),
    {
      id: "echo",
      title: "Phẩm Giới Uẩn",
      route: "new/dn/echo",
      children: [
        {
          id: "echo-inner",
          title: "Giới Uẩn (Sīlakkhandhavaggo)",
          route: "new/dn/echo/echo-inner",
          children: [{ id: "1", title: "3. Kinh Ba", route: "new/dn/echo/echo-inner/1", path: "texts/new/dn/echo/echo-inner/1.html" }],
        },
      ],
    },
  ];
  const newVol = { id: "dn", title: "Trường Bộ", route: "new/dn", children: newRows };
  const paliVol = {
    id: "dn",
    title: "Dīgha Nikāya",
    route: "pali/dn",
    children: [
      { id: "mo-dau", title: "Mở đầu", route: "pali/dn/mo-dau", path: "texts/pali/dn/mo-dau.html" },
      leaf("pali", "1", "1. P", { pali: "Paṭhama" }),
      leaf("pali", "2", "2. Dutiya"),
    ],
  };
  const vnVol = {
    id: "dn",
    title: "Trường Bộ (VN)",
    route: "vn/dn",
    children: [leaf("vn", "1", "1. Kinh Một (VN)")],
  };
  return {
    title: "Thư viện thử",
    subtitle: "Mục lục nhỏ",
    collections: [
      { id: "new", title: "Bản dịch AI", blurb: "AI", volumes: [newVol] },
      { id: "vn", title: "Bản dịch sưu tầm", blurb: "VN", volumes: [vnVol] },
      { id: "pali", title: "Tiếng Pali gốc", blurb: "Pali", volumes: [paliVol] },
    ],
  };
}
