// Isolated content script for Chrome Web Store listings. It never adds a
// floating button: it takes over the listing's own "Add to Chrome" (or mobile
// "Add to Desktop") button while that button is unavailable, hiding it and
// showing a styled copy in its place that hands the page off to Extainium.
// The store uses client-side navigation, so rescan when the DOM changes.
(() => {
  const WALK = { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "class", "style"] };
  const RESCAN_MS = 100;
  const listing = (raw) => {
    try {
      const url = new URL(raw);
      return url.origin === "https://chromewebstore.google.com"
        && /^\/detail\/(?:[^/]+\/)?[a-p]{32}(?:\/.*)?$/i.test(url.pathname);
    } catch { return false; }
  };
  const labelOf = (el) => (el.getAttribute?.("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
  // The install button's label is localized ("Add to Chrome", "添加至 Chrome",
  // "Add to Desktop", ...). The store's button container (jscontroller OIBBme)
  // identifies it regardless of language; English text is a fallback.
  const inInstallSlot = (el) => {
    for (let node = el.parentNode; node; node = node.parentNode) {
      if (node.getAttribute?.("jscontroller") === "OIBBme") return true;
    }
    return false;
  };
  const installKind = (el) => {
    const text = labelOf(el);
    if (inInstallSlot(el)) return /chrome/i.test(text) ? "chrome" : "desktop";
    if (/^add to chrome\b/i.test(text)) return "chrome";
    if (/^add to desktop\b/i.test(text)) return "desktop";
    return null;
  };
  const styleUnavailable = (el) => {
    const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : el.style || {};
    const opacity = style.opacity;
    return style.pointerEvents === "none" || style.cursor === "not-allowed"
      || opacity === "0" || (opacity !== "" && opacity !== undefined && Number(opacity) < 0.6);
  };
  const unavailable = (el) => el.disabled || el.getAttribute?.("aria-disabled") === "true" || styleUnavailable(el);
  function* walk(root) {
    for (const el of root.children || []) {
      yield el;
      if (el.shadowRoot) yield* walk(el.shadowRoot);
      if (el.children?.length) yield* walk(el);
    }
  }
  const isButton = (el) => {
    const tag = (el.tagName || el.localName || "").toLowerCase();
    return tag === "button" || el.getAttribute?.("role") === "button";
  };
  const states = new Map(); // store button -> { clone, labelEl, handler, display, labelText }
  const observedRoots = new WeakSet();
  const observer = new MutationObserver(() => schedule());
  let scheduled = null;
  const schedule = () => {
    if (scheduled !== null) return;
    scheduled = setTimeout(() => { scheduled = null; refresh(); }, RESCAN_MS);
  };
  const observe = (root) => {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    observer.observe(root, WALK);
  };
  const labelElementOf = (root, kind) => {
    for (const el of walk(root)) {
      if (!el.children?.length && installKind(el) === kind) return el;
    }
    return null;
  };
  const setLabel = (state, text) => {
    state.labelText = text;
    if (state.labelEl && state.labelEl.isConnected !== false) state.labelEl.textContent = text;
    else state.clone.textContent = text;
  };
  // The worker supplies only a label (e.g. Open in Extainium for a managed
  // listing), resolved from the browser-supplied sender URL.
  function requestLabel(button, state) {
    chrome.runtime.sendMessage({ type: "store-listing-info" }).then((reply) => {
      if (reply?.label && states.get(button) === state && !state.feedback) setLabel(state, reply.label);
    }).catch(() => {});
  }
  function takeOver(button, kind) {
    if (!button.parentNode) return;
    const clone = button.cloneNode(true);
    for (const name of ["disabled", "aria-disabled", "aria-label", "id", "jsaction", "jscontroller", "jsname", "jslog", "data-idom-class"]) {
      clone.removeAttribute(name);
    }
    const labelEl = labelElementOf(clone, kind);
    if (labelEl) labelEl.textContent = "Add to Extainium";
    else clone.textContent = "Add to Extainium";
    clone.setAttribute("data-extainium-add", "");
    const style = typeof getComputedStyle === "function" ? getComputedStyle(button) : button.style || {};
    if (style.pointerEvents === "none") clone.style.pointerEvents = "auto";
    if (style.cursor === "not-allowed") clone.style.cursor = "pointer";
    if (Number(style.opacity) < 1) clone.style.opacity = "1";
    const state = { clone, labelEl, handler: null, display: button.style.display, labelText: "Add to Extainium", feedback: false };
    state.handler = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      clone.disabled = true;
      Promise.resolve().then(() => chrome.runtime.sendMessage({ type: "open-store-listing" })).then((result) => {
        if (result?.error) throw new Error(result.error);
        if (states.get(button) !== state) return;
        state.feedback = true;
        setLabel(state, "Opened in Extainium");
      }).catch((e) => {
        if (states.get(button) !== state) return;
        state.feedback = true;
        setLabel(state, "Try again in Extainium");
        clone.title = e.message;
      }).finally(() => {
        if (states.get(button) === state) clone.disabled = false;
      });
    };
    clone.addEventListener("click", state.handler, true);
    button.style.display = "none";
    button.parentNode.insertBefore(clone, button.nextSibling);
    states.set(button, state);
    const root = button.getRootNode?.();
    if (root && root !== document) observe(root);
    requestLabel(button, state);
  }
  function restore(button, state) {
    state.clone.removeEventListener("click", state.handler, true);
    state.clone.remove();
    if (state.display === "") {
      if (button.style.removeProperty) button.style.removeProperty("display");
      else button.style.display = "";
    } else button.style.display = state.display;
    states.delete(button);
  }
  const refresh = () => {
    const current = listing(location.href);
    for (const [button, state] of states) {
      if (button.isConnected === false || state.clone.isConnected === false || !current) {
        restore(button, state);
        continue;
      }
      // The store made its own button usable (or relabelled it, e.g. Remove from Chrome).
      if (!unavailable(button) || !installKind(button)) restore(button, state);
    }
    if (!current) return;
    observe(document.body);
    if (states.size) return; // one takeover per listing page
    let fallback = null;
    for (const el of walk(document.body)) {
      if (el.shadowRoot) observe(el.shadowRoot);
      if (!isButton(el) || states.has(el) || el.hasAttribute?.("data-extainium-add")) continue;
      const kind = installKind(el);
      if (!kind || !unavailable(el)) continue;
      if (inInstallSlot(el)) { takeOver(el, kind); return; }
      fallback ??= { el, kind };
    }
    if (fallback) takeOver(fallback.el, fallback.kind);
  };
  observe(document.body);
  window.addEventListener("popstate", schedule);
  window.addEventListener("focus", () => {
    for (const [button, state] of states) if (!state.feedback) requestLabel(button, state);
    schedule();
  });
  refresh();
})();
