import { storeListingState, storeTargetUrl } from "./store-listing-state.js";
import { installRelease, environment, trackedView } from "./lib/manager.js";
import { friendly } from "./friendly.js";
import {
  checkLine, pauseUpdateBatch, plural, popupRowUpdate, popupSummary, popupUpdateAllState, popupUpdateOrigins,
} from "./ui-logic.js";
import { startTheme } from "./theme.js";

const $ = (id) => document.getElementById(id);

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== false && c !== undefined));
  return el;
}

const when = (at) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// Owner avatar with the installed extension's icon as a corner badge, as on the options cards.
function avatar(v) {
  const { record, ext } = v;
  // Store and self-hosted records have no owner picture: the extension icon is the image.
  if ((v.source || "github") !== "github") {
    const icon = ext && ext.icons && ext.icons.length ? [...ext.icons].sort((a, b) => b.size - a.size)[0].url : null;
    const initial = h("span", { className: "fallback", hidden: !!icon, "aria-hidden": "true" }, (v.title || "?").slice(0, 1));
    const img = icon ? h("img", { className: "owner", alt: "", width: 36, height: 36, src: icon, onerror: () => { img.hidden = true; initial.hidden = false; } }) : null;
    return h("div", { className: "avatar" }, img, initial);
  }
  const initial = h("span", { className: "fallback", hidden: true, "aria-hidden": "true" }, record.owner.slice(0, 1));
  const img = h("img", {
    className: "owner", alt: "", width: 36, height: 36, decoding: "async",
    src: `https://github.com/${encodeURIComponent(record.owner)}.png?size=96`,
    onerror: () => { img.hidden = true; initial.hidden = false; },
  });
  const icon = ext && ext.icons && ext.icons.length
    ? [...ext.icons].sort((a, b) => b.size - a.size)[0].url
    : null;
  return h("div", { className: "avatar" }, img, initial,
    icon ? h("img", { className: "ext", alt: "", width: 20, height: 20, src: icon, onerror: (e) => e.target.remove() }) : null);
}

const titleOf = (v) => (v.ext ? v.ext.name : v.title || v.key);

// Popup update actions: keys whose install is running and per-key errors.
const updating = new Set();
const updateErrors = new Map();
let updatingAll = false;
let currentUpdates = [];

// Opens a record's card in Extainium (used when a host permission is missing:
// the card's Allow access button asks for it in its own click). A permission
// prompt inside the popup can close the popup before the action runs.
function openCard(key) {
  return chrome.tabs.create({ url: chrome.runtime.getURL(`options.html?tracked=${encodeURIComponent(key)}`) })
    .then(() => window.close(), (e) => showErrors([e.message]));
}

function updateButton(v) {
  const title = titleOf(v);
  const { busy, blocked } = popupRowUpdate(v.key, updating, updatingAll);
  const needsHost = popupUpdateOrigins([v]).length > 0;
  const label = needsHost ? "Allow access" : busy ? "Updating…" : "Update";
  return h("button", {
    className: `row-action${blocked ? "" : " primary"}`,
    "data-ctl": needsHost ? "allow" : "update", "aria-label": `${needsHost ? "Allow access for" : "Update"} ${title}`,
    "aria-disabled": String(blocked), "aria-busy": String(busy),
    onclick: () => {
      if (popupRowUpdate(v.key, updating, updatingAll).blocked) return;
      if (needsHost) { openCard(v.key); return; }
      runUpdates([v], Promise.resolve(true), false);
    },
  }, label);
}

async function runUpdates(entries, asked, all) {
  if (all) updatingAll = true;
  else for (const v of entries) updating.add(v.key);
  try {
    const platform = all ? (await environment().catch(() => ({}))).platform : null;
    for (const v of entries) updateErrors.delete(v.key);
    await render().catch(() => {});
    try {
      await asked;
    } catch (e) {
      for (const v of entries) updateErrors.set(v.key, friendly(e, { retry: "Update" }));
      return;
    }
    for (const v of entries) {
      updating.add(v.key);
      await render().catch(() => {});
      try {
        await installRelease(v.key);
      } catch (e) {
        updateErrors.set(v.key, friendly(e, { retry: "Update" }));
      } finally {
        updating.delete(v.key);
        await render().catch(() => {});
      }
      // On Android/Titanium a second hand-off would replace an unanswered prompt.
      if (all) {
        const view = await trackedView().catch(() => []);
        if (pauseUpdateBatch(platform, view.find((x) => x.key === v.key))) break;
      }
    }
  } finally {
    updatingAll = false;
    for (const v of entries) updating.delete(v.key);
    await render().catch(() => {});
  }
}

function row(v, action = null) {
  // github: the release tag; cws, updateUrl: the CRX version.
  const latest = v.latest.tag || v.latest.version;
  const pending = v.pendingInstall && (v.pendingInstall.tag === latest || v.pendingInstall.version === latest);
  const error = updateErrors.get(v.key);
  return h("li", {},
    avatar(v),
    h("div", { className: "row-text" },
      h("strong", {}, titleOf(v)),
      h("span", { className: "versions-line" },
        h("span", { className: "visually-hidden" }, "Installed "), v.ext.version,
        h("span", { "aria-hidden": "true" }, " → "), h("span", { className: "visually-hidden" }, ", latest "),
        h("span", { className: "to" }, latest),
        v.sourceLabel ? ` · ${v.sourceLabel}` : null,
        v.state === "not-applied" ? " · not applied yet" : pending ? " · waiting for the browser" : null),
      error ? h("span", { className: "row-error error" }, error.text, error.detail && error.detail !== error.text ? h("span", { className: "detail" }, error.detail) : null) : null),
    action);
}

function updateRow(v) {
  return row(v, updateButton(v));
}

// Needs a look in Extainium: a release that would install as another extension, or a
// store or self-hosted record whose server offers no build to this browser.
function attentionRow(v) {
  const why = v.state === "identity-change"
    ? `${v.record.identityChange.tag || v.record.identityChange.asset} installs as a new extension. Review in Extainium.`
    : v.state === "not-installed"
      ? "Not installed yet. Install it in Extainium."
      : v.state === "no-asset" || v.state === "ambiguous"
        ? "Choose the release file in Extainium."
        : v.state === "unknown"
          ? "This extension has not been checked successfully yet. Review in Extainium."
          : v.record && v.record.error && v.state !== "not-offered"
            ? `${friendly(v.record.error).text} Review in Extainium.`
            : `${v.source === "cws" ? "The Chrome Web Store" : v.sourceLabel || "Its update server"} offers no build to this browser. Review in Extainium.`;
  return h("li", {},
    avatar(v),
    h("div", { className: "row-text" },
      h("strong", {}, titleOf(v)),
      h("span", { className: "versions-line attention" }, why)));
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const view = await trackedView();
  if (seq !== renderSeq) return;
  const { state, updates, attention, notApplied, headline: summary } = popupSummary(view);
  currentUpdates = updates;
  document.body.dataset.state = state;
  // A live region: write only a changed headline, so a check with the same result is not read twice.
  if ($("summary").textContent !== summary) $("summary").textContent = summary;
  $("emptyHint").hidden = state !== "empty";
  $("check").hidden = state === "empty";
  const updateAll = $("updateAll");
  const all = popupUpdateAllState(updates, updating, updatingAll);
  updateAll.hidden = all.hidden;
  updateAll.textContent = all.label;
  updateAll.setAttribute("aria-busy", String(all.busy));
  updateAll.setAttribute("aria-disabled", String(all.blocked));
  // With updates to install, Update all is the primary action; Open Extainium stays secondary.
  $("open").className = all.openPrimary ? "primary" : "";
  $("updates").replaceChildren(...updates.map(updateRow), ...attention.map(attentionRow), ...notApplied.map(row));
  const { lastCheck } = await chrome.storage.local.get("lastCheck");
  if (seq !== renderSeq) return;
  const tracked = state === "current" ? `${plural(view.length, "extension", "extensions")} tracked · ` : "";
  $("lastCheck").textContent = state === "empty" ? "" : tracked + checkLine(lastCheck, view, when);
  $("lastCheck").hidden = !$("lastCheck").textContent;
}

$("updateAll").addEventListener("click", () => {
  if (!currentUpdates.length || updatingAll || updating.size > 0) return;
  const entries = currentUpdates;
  const missing = entries.find((v) => popupUpdateOrigins([v]).length > 0);
  if (missing) { openCard(missing.key); return; }
  runUpdates(entries, Promise.resolve(true), true);
});

// #error is a persistent alert region; it is empty when there is nothing to say.
function showErrors(errors) {
  if (!errors.length) return $("error").replaceChildren();
  if (errors.length > 1) {
    return $("error").replaceChildren(
      h("strong", {}, `${errors.length} checks failed. Open Extainium to see which.`));
  }
  const f = friendly(errors[0]);
  $("error").replaceChildren(
    h("strong", {}, "Check failed"), h("span", {}, f.text), h("span", { className: "detail" }, f.detail));
}

// aria-disabled, not disabled, so the button keeps focus while the check runs.
$("check").addEventListener("click", async () => {
  const button = $("check");
  if (button.getAttribute("aria-disabled") === "true") return;
  button.setAttribute("aria-disabled", "true");
  button.setAttribute("aria-busy", "true");
  button.textContent = "Checking…";
  try {
    const res = await chrome.runtime.sendMessage({ type: "check" });
    showErrors(res.error ? [res.error] : res.errors);
  } catch (e) {
    showErrors([e.message]);
  } finally {
    button.removeAttribute("aria-disabled");
    button.removeAttribute("aria-busy");
    button.textContent = "Check all";
    await render();
  }
});

$("open").addEventListener("click", () => chrome.runtime.openOptionsPage());

startTheme({ observe: false });
// An install started here is confirmed by the worker (storage) while this
// popup may still be open behind the browser's prompt; show the result at once.
const refresh = () => render().catch(() => {});
chrome.storage.onChanged.addListener((_changes, area) => { if (area === "local") refresh(); });
chrome.management.onInstalled.addListener(refresh);
chrome.management.onUninstalled.addListener(refresh);
render();

// activeTab grants access only when the user opens this popup.
chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
  if (tab?.id !== undefined) chrome.runtime.sendMessage({ type: "refresh-store-badge", tabId: tab.id }).catch(() => {});
  let state;
  try { state = await storeListingState(tab?.url); }
  catch (e) { showErrors([e.message]); return; }
  if (!state) return;
  $("addCurrentStore").hidden = false;
  $("addCurrentStore").textContent = state.label;
  $("addCurrentStore").addEventListener("click", async () => {
    try {
      // Open the target first: a permission prompt in the popup can close it
      // before the tab opens. The Add preview asks for missing hosts in its own click.
      await chrome.tabs.create({ url: storeTargetUrl(state) });
      window.close();
    } catch (e) { showErrors([e.message]); }
  });
}).catch(() => {}); // Some mobile browsers do not expose activeTab here.
