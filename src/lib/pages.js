// Pages Extainium recognizes as something to add: Chrome Web Store and
// Microsoft Edge Add-ons listings, and the root or releases pages of a GitHub
// repository, a gitlab.com project or a codeberg.org repository. The one place
// that decides it: the popup, the per-tab badge and the options page all call
// pageListing.
//   storeListing / githubListing / forgeListing / repoListing / pageListing:
//     canonical Add input or null
//   pageOptionsUrl: options.html?add=... URL for a supported page

import { storeLink } from "./sources.js";
import { parseRepo } from "./releases.js";
import { parseForgeInput } from "./forges.js";

// First path segments on github.com that are GitHub's own pages, not owners
// (github.com/settings/profile, /orgs/x/..., /topics/x). GitHub reserves
// these names, so no account can have them.
export const GITHUB_RESERVED = new Set([
  "about", "account", "advisories", "apps", "blog", "codespaces", "collections", "contact", "copilot",
  "customer-stories", "dashboard", "discussions", "education", "enterprise", "enterprises", "events",
  "explore", "features", "gist", "gists", "github-copilot", "home", "issues", "join", "login", "logout",
  "marketplace", "mobile", "new", "nonprofit", "notifications", "orgs", "organizations", "packages",
  "partners", "premium-support", "pricing", "projects", "pulls", "readme", "redeem", "repositories",
  "resources", "search", "security", "sessions", "settings", "signup", "site", "solutions", "sponsors",
  "stars", "team", "topics", "trending", "users", "watching", "why-github",
]);

const parse = (raw) => {
  if (typeof raw !== "string") return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
};

// The slug of the canonical link for a name hint (sources.js storeLink), or
// null: the hint's words joined by "-", each percent-encoded (everything but
// unreserved characters), so the slug is one path segment carrying only the
// hint, and sourceNameHint of the canonical link gives the same hint. A "-"
// is appended where the slug would be "." or ".." (a dot segment the URL
// parser removes) or ID-shaped (the stores' links read an ID-shaped first
// segment as the ID); the hint drops it again.
function hintSlug(hint) {
  if (!hint) return null;
  const encode = (w) => encodeURIComponent(w).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const slug = hint.split(" ").map(encode).join("-");
  return /^\.\.?$/.test(slug) || /^[a-p]{32}$/i.test(slug) ? `${slug}-` : slug;
}

// A Chrome Web Store (chromewebstore.google.com/detail/[<slug>/]<id>[/...])
// or Edge Add-ons (microsoftedge.microsoft.com/addons/detail/[<slug>/]<id>)
// listing as its canonical link: <store>/detail/[<slug>/]<id>, the ID and
// the name hint from the same parse as direct Add (sources.js storeLink), the
// slug rebuilt from that hint (hintSlug), so nothing else of the URL (path
// after the ID, query, fragment) is copied; else null. https only, exact host
// (the URL origin, so a port or a look-alike host fails). Installed metadata,
// not this slug, names a tracked extension; the ID alone is its identity.
const STORE_BASES = {
  "https://chromewebstore.google.com": ["cws", "https://chromewebstore.google.com/detail/"],
  "https://microsoftedge.microsoft.com": ["edge", "https://microsoftedge.microsoft.com/addons/detail/"],
};

export function storeListing(raw) {
  const url = parse(raw);
  const [store, base] = (url && STORE_BASES[url.origin]) || [];
  const link = store ? storeLink(url) : null;
  if (!link || link.store !== store) return null;
  const slug = hintSlug(link.hint);
  return slug ? `${base}${slug}/${link.id}` : `${base}${link.id}`;
}

// A GitHub repository root (github.com/<owner>/<repo>[.git][/]) or a page
// under its releases (/releases, /releases/tag/<tag>, ...) as
// https://github.com/<owner>/<repo>; else null (other repo pages, GitHub's own pages).
export function githubListing(raw) {
  const url = parse(raw);
  if (!url || url.origin !== "https://github.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || (parts.length > 2 && parts[2] !== "releases")) return null;
  if (GITHUB_RESERVED.has(parts[0].toLowerCase())) return null;
  try {
    const { owner, repo } = parseRepo(`${parts[0]}/${parts[1]}`);
    return `https://github.com/${owner}/${repo}`;
  } catch {
    return null;
  }
}

// First path segments of gitlab.com that GitLab reserves for its own pages
// (beyond those forges.js parseForgeInput refuses), so no group has them.
const FORGE_PAGE_RESERVED = new Set([
  "files", "health_check", "import", "jwt", "login", "profile", "public", "s", "sitemap", "snippets", "unsubscribes", "v2",
]);

// A gitlab.com project's root (gitlab.com/<group>[/<subgroup>...]/<project>[.git][/])
// or a page under its releases (/-/releases[/...]), or a codeberg.org
// repository's root (codeberg.org/<owner>/<repo>[.git][/]) or a page under
// its releases (/releases[/...]), as https://<host>/<path> (the Add input
// parseForgeInput reads as that project); else null (other project pages,
// the instance's own pages, self-hosted instances). A gitlab.com subgroup
// page has the form of a project root: only the lookup can tell them apart.
export function forgeListing(raw) {
  const url = parse(raw);
  if (!url || (url.origin !== "https://gitlab.com" && url.origin !== "https://codeberg.org")) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  let project;
  if (url.host === "gitlab.com") {
    // GitLab's project pages other than the root are under /-/.
    const dash = parts.indexOf("-");
    project = dash < 0 ? parts : parts[dash + 1] === "releases" ? parts.slice(0, dash) : null;
  } else {
    project = parts.length === 2 || parts[2] === "releases" ? parts.slice(0, 2) : null;
  }
  if (!project || project.length < 2 || FORGE_PAGE_RESERVED.has(project[0].toLowerCase())) return null;
  try {
    const { host, path } = parseForgeInput(`https://${url.host}/${project.join("/")}`);
    return `https://${host}/${path}`;
  } catch {
    return null; // an instance page or a name GitLab and Forgejo do not allow
  }
}

// A repository page: GitHub, gitlab.com or codeberg.org (githubListing, forgeListing), or null.
export function repoListing(raw) {
  return githubListing(raw) || forgeListing(raw);
}

// The canonical Add input for a supported page, or null.
export function pageListing(raw) {
  return storeListing(raw) || repoListing(raw);
}

// The options page URL that opens Add for a supported page (popup handoff).
export function pageOptionsUrl(raw) {
  const listing = pageListing(raw);
  if (!listing) throw new Error(`open add: not a supported store listing or GitHub, GitLab or Codeberg repository page: ${raw}`);
  return chrome.runtime.getURL(`options.html?add=${encodeURIComponent(listing)}`);
}
