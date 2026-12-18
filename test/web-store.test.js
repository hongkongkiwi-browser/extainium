import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  githubListing, pageListing, pageOptionsUrl, setStoreButtonEnabled, storeButtonEnabled, storeListing, syncStoreButton,
  STORE_ORIGIN, PAGE_SCRIPT_MATCHES,
} from "../src/web-store.js";
import { installFakeLocks } from "./helpers/fake-locks.js";

const id = "bdiifdefkgmcblbcghdlonllpjhhjgof";
test("store handoff accepts listings, keeps the display slug and strips page-controlled parameters", () => {
  assert.equal(storeListing(`https://chromewebstore.google.com/detail/kiss-translator/${id}?hl=en#anything`), `https://chromewebstore.google.com/detail/kiss-translator/${id}`);
  assert.equal(storeListing(`https://chromewebstore.google.com/detail/${id}`), `https://chromewebstore.google.com/detail/${id}`);
  for (const input of [null, id, "https://chromewebstore.google.com/", `http://chromewebstore.google.com/detail/${id}`, `https://chromewebstore.google.com.evil.test/detail/${id}`, `https://evil.test/detail/${id}`, "javascript:alert(1)"]) {
    assert.equal(storeListing(input), null, String(input));
  }
});

test("GitHub repository pages are detected and canonicalised", () => {
  assert.equal(githubListing("https://github.com/gorhill/uBlock/"), "https://github.com/gorhill/uBlock");
  assert.equal(githubListing("https://github.com/gorhill/uBlock/releases/tag/1.77.0?x=1"), "https://github.com/gorhill/uBlock");
  assert.equal(githubListing("https://github.com/gorhill/uBlock.git"), "https://github.com/gorhill/uBlock");
  for (const input of [
    null, "https://github.com/gorhill", "https://github.com/settings/profile", "https://github.com/gorhill/uBlock/issues",
    "https://github.com.evil.test/o/r", "https://gitlab.com/o/r", "javascript:alert(1)",
  ]) {
    assert.equal(githubListing(input), null, String(input));
  }
  const store = `https://chromewebstore.google.com/detail/${id}`;
  assert.equal(pageListing(store), store);
  assert.equal(pageListing("https://github.com/o/r/releases"), "https://github.com/o/r");
  assert.equal(pageListing("https://evil.test"), null);
});

test("opens an extension-owned form URL and rejects arbitrary input", () => {
  globalThis.chrome = { runtime: { getURL: (path) => `chrome-extension://test/${path}` } };
  const target = new URL(pageOptionsUrl(`https://chromewebstore.google.com/detail/kiss-translator/${id}`));
  assert.equal(target.pathname, "/options.html");
  assert.equal(target.searchParams.get("add"), `https://chromewebstore.google.com/detail/kiss-translator/${id}`);
  const manual = new URL(pageOptionsUrl(`https://github.com/o/r`, { auto: false }));
  assert.equal(manual.searchParams.get("store"), "https://github.com/o/r");
  assert.throws(() => pageOptionsUrl("https://evil.test"));
});

test("optional script registration follows the explicit setting and permission state", async () => {
  installFakeLocks();
  const store = {};
  let allowed = false;
  let scripts = [];
  let removed = [];
  globalThis.chrome = {
    storage: { local: {
      get: async (key) => (key === null ? structuredClone(store) : { [key]: structuredClone(store[key]) }),
      set: async (obj) => { Object.assign(store, structuredClone(obj)); },
    } },
    permissions: {
      contains: async (p) => p.origins ? allowed : true,
      remove: async () => true,
    },
    scripting: {
      getRegisteredContentScripts: async () => scripts,
      registerContentScripts: async (next) => { assert.equal(scripts.length, 0); scripts = next; },
      unregisterContentScripts: async ({ ids }) => { removed.push(...ids); scripts = []; },
    },
  };
  await syncStoreButton();
  assert.equal(scripts.length, 0);
  assert.equal(store.settings.storeButton, false);
  allowed = true;
  await setStoreButtonEnabled(true);
  await syncStoreButton();
  await syncStoreButton();
  assert.deepEqual(scripts[0].matches, PAGE_SCRIPT_MATCHES);
  assert.deepEqual(scripts[0].matches, [STORE_ORIGIN]);
  assert.deepEqual(scripts[0].js, ["web-store-content.js"]);
  assert.equal(await storeButtonEnabled(), true);

  // Disabling wins even while a broader permission still covers the store host.
  await setStoreButtonEnabled(false);
  await syncStoreButton();
  assert.equal(scripts.length, 0);
  assert.equal(await storeButtonEnabled(), false);

  // A registration from the older, wider matches is migrated and narrowed.
  delete store.settings;
  removed = [];
  scripts = [{ id: "extainium-web-store", matches: [STORE_ORIGIN, "https://microsoftedge.microsoft.com/*", "https://github.com/*"], js: ["web-store-content.js"] }];
  allowed = true;
  await syncStoreButton();
  assert.deepEqual(removed, ["extainium-web-store"]);
  assert.deepEqual(scripts[0].matches, PAGE_SCRIPT_MATCHES);
  assert.equal(store.settings.storeButton, true);

  // Losing the permission clears the setting and unregisters.
  allowed = false;
  await syncStoreButton();
  assert.equal(scripts.length, 0);
  assert.equal(store.settings.storeButton, false);

  // Without the scripting namespace the stale setting is cleared too.
  await setStoreButtonEnabled(true);
  const scripting = globalThis.chrome.scripting;
  delete globalThis.chrome.scripting;
  await syncStoreButton();
  assert.equal(store.settings.storeButton, false);
  globalThis.chrome.scripting = scripting;
});

// Minimal DOM for the content script: element tree, attributes, listeners and
// mutation observer callback.
function makeNode(tag, props = {}) {
  const listeners = [];
  const attrs = { ...(props.attrs || {}) };
  if (props.disabled) attrs.disabled = "";
  const style = { display: "", cursor: "", pointerEvents: "", opacity: "", ...(props.style || {}) };
  style.removeProperty = (name) => {
    if (name === "display") style.display = "";
    else delete style[name];
  };
  let ownText = props.text || "";
  const el = {
    tagName: tag.toUpperCase(), children: [], shadowRoot: null, parentNode: null, isConnected: true, style, title: "",
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) { return name in attrs ? attrs[name] : null; },
    hasAttribute(name) { return name in attrs; },
    removeAttribute(name) { delete attrs[name]; },
    addEventListener(type, fn, capture) { listeners.push({ type, fn, capture: !!capture }); },
    removeEventListener(type, fn) { const i = listeners.findIndex((l) => l.type === type && l.fn === fn); if (i >= 0) listeners.splice(i, 1); },
    listeners,
    dispatchClick() {
      const event = { preventDefault() {}, stopImmediatePropagation() {} };
      for (const l of listeners.filter((x) => x.type === "click" && x.capture)) l.fn(event);
    },
    append(...next) { for (const child of next) { child.parentNode = el; el.children.push(child); } return el; },
    insertBefore(child, ref) {
      child.parentNode = el;
      const index = ref ? el.children.indexOf(ref) : -1;
      if (index < 0) el.children.push(child);
      else el.children.splice(index, 0, child);
      return child;
    },
    remove() {
      if (!el.parentNode) return;
      const index = el.parentNode.children.indexOf(el);
      if (index >= 0) el.parentNode.children.splice(index, 1);
      el.parentNode = null;
      el.isConnected = false;
    },
    get nextSibling() {
      if (!el.parentNode) return null;
      const index = el.parentNode.children.indexOf(el);
      return el.parentNode.children[index + 1] || null;
    },
    cloneNode() {
      return makeNode(tag, {
        attrs,
        style,
        children: el.children.map((c) => c.cloneNode(true)),
        text: ownText,
        disabled: "disabled" in attrs,
      });
    },
  };
  Object.defineProperty(el, "disabled", {
    get() { return "disabled" in attrs; },
    set(value) { if (value) attrs.disabled = ""; else delete attrs.disabled; },
  });
  Object.defineProperty(el, "textContent", {
    get() { return el.children.length ? el.children.map((c) => c.textContent).join("") : ownText; },
    set(value) { ownText = String(value); if (el.children.length) el.children.length = 0; },
  });
  if (props.children) el.append(...props.children);
  return el;
}

function fakePage(href, children = [], info = {}) {
  const body = makeNode("body", { children });
  const mutations = [];
  const timers = [];
  const events = {};
  const findClone = (root) => {
    for (const el of root.children) {
      if (el.hasAttribute("data-extainium-add")) return el;
      const found = findClone(el);
      if (found) return found;
    }
    return null;
  };
  const sandbox = {
    URL, Promise, location: { href }, document: { body },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    getComputedStyle: (el) => el.style,
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe() { mutations.push(this.fn); }
    },
    window: { addEventListener(type, fn) { events[type] = fn; } },
    chrome: { runtime: { sendMessage: async (msg) => {
      sandbox.messages.push(msg);
      return msg.type === "store-listing-info" ? sandbox.info : sandbox.reply;
    } } },
    messages: [], reply: { ok: true }, info: { ...info },
    body, mutations,
    clone: () => findClone(body),
    emit: (type) => events[type]?.(),
    flush: async (count = 6) => {
      for (const fn of mutations) fn();
      while (timers.length) timers.shift()();
      for (let i = 0; i < count; i++) await Promise.resolve();
    },
  };
  runInNewContext(readFileSync(new URL("../src/web-store-content.js", import.meta.url), "utf8"), sandbox);
  return sandbox;
}

const storeUrl = `https://chromewebstore.google.com/detail/kiss-translator/${id}`;
const storeButton = ({ label = "Add to Chrome", disabled = true, attrs = {}, style = {} } = {}) => {
  const labelEl = makeNode("span", { text: label });
  const button = makeNode("button", { disabled, attrs, style, children: [labelEl] });
  return { labelEl, button };
};

test("a button unavailable only through style is taken over without disabling the clone", async () => {
  const { button } = storeButton({ disabled: false, style: { pointerEvents: "none", cursor: "not-allowed", opacity: "0.4" } });
  const page = fakePage(storeUrl, [button]);
  await page.flush();
  const clone = page.clone();
  assert.ok(clone);
  assert.equal(clone.style.pointerEvents, "auto");
  assert.equal(clone.style.cursor, "pointer");
  assert.equal(clone.style.opacity, "1");
  assert.equal(button.style.pointerEvents, "none", "the store's own button keeps its style");
  page.location.href = "https://chromewebstore.google.com/category/extensions";
  await page.flush();
  assert.equal(page.clone(), null);
  assert.equal(button.style.display, "");
});

test("the content script takes over only an unavailable Add to Chrome button on a store listing", async () => {
  const first = storeButton();
  const page = fakePage(storeUrl, [first.button]);
  await page.flush();
  const clone = page.clone();
  assert.equal(first.labelEl.textContent, "Add to Chrome", "the store's own button is not mutated");
  assert.equal(first.button.style.display, "none");
  assert.ok(clone, "a replacement button is inserted");
  assert.equal(clone.textContent, "Add to Extainium");
  assert.equal(clone.disabled, false);

  clone.dispatchClick();
  await page.flush();
  assert.equal(JSON.stringify(page.messages.filter((m) => m.type === "open-store-listing")), JSON.stringify([{ type: "open-store-listing" }]));
  assert.equal(clone.textContent, "Opened in Extainium");
  assert.equal(clone.disabled, false);

  // Leaving the listing removes the replacement and restores the store button.
  page.location.href = "https://chromewebstore.google.com/category/extensions";
  await page.flush();
  assert.equal(page.clone(), null);
  assert.equal(first.button.style.display, "");
  assert.equal(first.labelEl.textContent, "Add to Chrome");
  assert.equal(first.button.disabled, true);

  // A working Add to Chrome button is left alone.
  const open = storeButton({ disabled: false });
  const openPage = fakePage(storeUrl, [open.button]);
  await openPage.flush();
  assert.equal(openPage.clone(), null);
  assert.equal(open.labelEl.textContent, "Add to Chrome");
  assert.equal(open.button.style.display, "");

  // Grayed-out buttons on other pages (GitHub, Edge) are left alone too.
  for (const href of ["https://github.com/gorhill/uBlock", `https://microsoftedge.microsoft.com/addons/detail/example/${id}`]) {
    const other = storeButton();
    const otherPage = fakePage(href, [other.button]);
    await otherPage.flush();
    assert.equal(otherPage.clone(), null, href);
    assert.equal(other.labelEl.textContent, "Add to Chrome", href);
  }
});

test("the worker's listing label is applied to the takeover and refreshed on focus", async () => {
  const { button } = storeButton();
  const page = fakePage(storeUrl, [button], { label: "Track this extension" });
  await page.flush();
  const clone = page.clone();
  assert.equal(clone.textContent, "Track this extension");
  page.info.label = "Open in Extainium";
  page.emit("focus");
  await page.flush();
  assert.equal(clone.textContent, "Open in Extainium");
});

test("only one install button is taken over and the install slot wins", async () => {
  const first = storeButton();
  const slot = storeButton({ label: "添加至 Chrome" });
  const wrapper = makeNode("div", { attrs: { jscontroller: "OIBBme" }, children: [slot.button] });
  const page = fakePage(storeUrl, [first.button, wrapper]);
  await page.flush();
  assert.equal(first.labelEl.textContent, "Add to Chrome", "unrelated button untouched");
  assert.equal(first.button.style.display, "");
  assert.equal(slot.button.style.display, "none", "the slot button is the takeover");
  const clones = [];
  const collect = (root) => { for (const el of root.children) { if (el.hasAttribute("data-extainium-add")) clones.push(el); else collect(el); } };
  collect(page.body);
  assert.equal(clones.length, 1);
});

test("a localized install button is recognised through the store's install container", async () => {
  for (const label of ["添加至 Chrome", "添加至桌面"]) {
    const labelEl = makeNode("span", { text: label });
    const button = makeNode("button", { disabled: true, children: [labelEl] });
    const wrapper = makeNode("div", { attrs: { jscontroller: "OIBBme" }, children: [button] });
    const page = fakePage(storeUrl, [wrapper]);
    await page.flush();
    const clone = page.clone();
    assert.ok(clone, label);
    assert.equal(clone.textContent, "Add to Extainium", label);
    assert.equal(button.style.display, "none", label);
  }
});

test("a synchronous sendMessage failure re-enables the button", async () => {
  const { button } = storeButton();
  const page = fakePage(storeUrl, [button]);
  await page.flush();
  const clone = page.clone();
  page.chrome.runtime.sendMessage = () => { throw new Error("Extension context invalidated"); };
  clone.dispatchClick();
  await page.flush();
  assert.equal(clone.disabled, false);
  assert.equal(clone.textContent, "Try again in Extainium");
});

test("the takeover yields when the store enables its button and ignores a late reply after restore", async () => {
  const { button, labelEl } = storeButton({ attrs: { "aria-disabled": "true" } });
  button.removeAttribute("disabled");
  const page = fakePage(storeUrl, [button]);
  await page.flush();
  const clone = page.clone();
  assert.ok(clone);

  // The store makes its own button available: the clone goes away, native button returns.
  button.removeAttribute("aria-disabled");
  await page.flush();
  assert.equal(page.clone(), null);
  assert.equal(button.style.display, "");
  assert.equal(button.getAttribute("aria-disabled"), null);

  // A click whose reply arrives after leaving the listing must not touch the restored button.
  button.setAttribute("aria-disabled", "true");
  page.location.href = storeUrl;
  await page.flush();
  const late = Promise.withResolvers();
  page.reply = late.promise;
  const second = page.clone();
  assert.ok(second);
  second.dispatchClick();
  await page.flush();
  page.location.href = "https://chromewebstore.google.com/category/extensions";
  await page.flush();
  late.resolve({ ok: true });
  await page.flush();
  assert.equal(page.clone(), null);
  assert.equal(labelEl.textContent, "Add to Chrome");
  assert.equal(button.style.display, "");
  assert.equal(button.getAttribute("aria-disabled"), "true");
});

test("Edge listings hand off their Edge ID, never a Chrome store ID", () => {
  assert.equal(storeListing(`https://microsoftedge.microsoft.com/addons/detail/example/${id}?hl=en`), `https://microsoftedge.microsoft.com/addons/detail/example/${id}`);
  assert.equal(storeListing(`https://microsoftedge.microsoft.com/addons/detail/${id}`), `https://microsoftedge.microsoft.com/addons/detail/${id}`);
  assert.equal(storeListing(`https://microsoftedge.microsoft.com.evil.test/addons/detail/${id}`), null);
  assert.equal(storeListing("https://microsoftedge.microsoft.com/addons/"), null);
});
