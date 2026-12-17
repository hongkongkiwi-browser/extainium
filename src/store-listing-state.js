import { listRepos, repoKey } from "./lib/store.js";
import { parseSourceInput } from "./lib/sources.js";
import { listingPresentation } from "./ui-logic.js";
import { pageListing, pageOptionsUrl } from "./web-store.js";

// Called by trusted extension contexts. The worker supplies sender.url, never a
// URL from the page's message payload. Only labels are sent back to page scripts.
export async function storeListingState(raw) {
  const listing = pageListing(raw);
  if (!listing) return null;
  const source = parseSourceInput(listing);
  const repos = await listRepos();
  const record = source.source === "github"
    ? repos.find((r) => repoKey(r) === repoKey(source))
    : repos.find((r) => (r.extensionId || r.id) === source.id);
  const id = source.id || record?.extensionId;
  let installed = null;
  try { if (id) installed = await chrome.management.get(id); } catch { /* Not installed. */ }
  const presentation = listingPresentation(!!record, !!installed);
  if (!record && source.source === "github") presentation.label = "Add this repository to Extainium";
  return { listing, id, trackedKey: record ? repoKey(record) : null, ...presentation };
}

export function storeTargetUrl(state, options = {}) {
  if (!state.trackedKey) return pageOptionsUrl(state.listing, options);
  const url = new URL(chrome.runtime.getURL("options.html"));
  url.searchParams.set(state.trackedKey ? "tracked" : "store", state.trackedKey || state.listing);
  return url.href;
}
