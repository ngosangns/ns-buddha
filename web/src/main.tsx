import "./style.css";
import { render } from "solid-js/web";
import { AppProvider, applySettings } from "./app-state";
import { App } from "./app";
import { loadCatalog } from "./catalog";
import { prepareLocation } from "./paths";
import { loadSettings } from "./store";
import { startInitial } from "./initial";

prepareLocation();
startInitial(window.location.pathname);
applySettings(loadSettings());

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Thiếu #app");

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

loadCatalog()
  .then((catalog) => {
    document.title = catalog.title;
    const mount = () => {
      root.replaceChildren();
      render(
        () => (
          <AppProvider catalog={catalog}>
            <App />
          </AppProvider>
        ),
        root,
      );
    };
    // Let the prerendered page paint at least one frame before it is replaced;
    // its text and layout already match the app, so LCP stays the first paint.
    if (root.firstElementChild) requestAnimationFrame(() => requestAnimationFrame(mount));
    else mount();
  })
  .catch((err: Error) => {
    root.innerHTML = `<div class="alert alert--default mx-auto mt-12 max-w-xl" role="alert"><div class="alert__content"><p class="alert__description">${escapeHtml(err.message)} Hãy chạy <code>python3 scripts/build-web.py</code>.</p></div></div>`;
  });
