# Changelog

All notable changes to Extainium are listed here. Versions match the
`version` in `src/manifest.json` and the GitHub releases.

## [Unreleased]

## [0.1.29] - 2026-12-17

### Fixed

- The optional page button no longer floats over store or GitHub pages. It now
  takes over a grayed-out **Add to Chrome** button on Chrome Web Store listings
  only (localized labels included), applying the worker's listing label; the
  setting is explicit, disabling releases the scripting and host permissions,
  and a broader host grant no longer re-enables it.
- The toolbar popup handoff opens the preview before asking for missing host
  permissions; update rows missing host access open their card, popup renders
  ignore stale overlaps, unknown/failed/uninstalled records count as needing
  attention, and Update all stops at the Android/Titanium prompt.
- Refuses a second tracked record for an extension ID on install claims too and
  rolls back a new signing key when an Add asset choice fails.
- Treats malware flags on installable CWS/update answers (and previews) as not
  offered; runs unused-origin cleanup under the operation lock; routes GitHub
  asset downloads through the HTTPS/redirect checks; caps zip inflation; keeps
  key material out of errors; allows linking plain-HTTP update_url extensions;
  accepts scheme-less Edge links; and maps more lib errors in friendly text.

## [0.1.28] - 2026-12-17

### Added

- Store and GitHub listing handoffs now recognize extension IDs tracked from
  any source. Managed listings show **Open in Extainium** with a checkmark and
  open the existing card; installed but untracked listings offer **Track this
  extension**. The page button receives only a label while the worker resolves
  state from the browser-supplied sender URL, and stale navigation labels are
  ignored.
- Supported store previews offer **Add and install** alongside tracking alone.
  Known feed/CDN permissions are requested in the submit gesture; check,
  verified CRX download and browser handoff share one operation lock, and a
  failed handoff preserves the tracked card for retry.
- Store-listing badges refresh when tracking identity, installs or permissions
  change, and the options page accepts `?tracked=` to focus an existing card.

## [0.1.27] - 2026-12-17

### Fixed

- A GitHub release asset whose extension ID is already tracked under another
  record is refused, and the new record is rolled back; the same duplicate-ID
  guard now covers a file-installed extension and an identity-change
  confirmation.
- Add preview keeps a redirect host's permission need so the preview offers
  Allow access instead of failing repeatedly; stale preview answers are
  ignored after the input changes, and a new GitHub asset choice is validated
  before the record is created.
- Store links keep their slug, giving previews and cards a readable name hint
  before installation; redirect and browser-version preview errors get their
  proper friendly text.

### Changed

- Preview decisions, list-filter selection and popup update controls moved
  into `ui-logic.js` with node tests; page detection and the content script
  have a consistency test over supported and reserved URLs.
- README notes that the preview lookup is repeated when Add is confirmed,
  which costs one extra GitHub API lookup per added repo.

## [0.1.26] - 2026-12-17

### Added

- Adding a URL now shows a preview first: source, extension ID or repo,
  installed version when present, and the latest version or release assets.
  Nothing is tracked or installed until the preview is confirmed.

### Changed

- Page handoff from store listings and GitHub repositories fills the Add field
  and runs that preview automatically. GitHub repository pages now get the
  toolbar badge and popup Add button, and the optional injected Add button works
  on repository pages too.
- The Extensions list is grouped with action-needed sections first (Updates,
  New, Needs attention) then Up to date, with filter chips and counts.
- Adding something already tracked jumps to its existing card instead of
  showing an error; adding an installed store source shows its installed and
  latest versions immediately.

## [0.1.25] - 2026-12-17

### Added

- The toolbar popup now lists available updates in compact rows with a
  per-extension **Update** button and an **Update all** action, so updates can
  be installed without opening Extainium.

## [0.1.24] - 2026-12-16

### Added

- Chrome Web Store and Microsoft Edge Add-ons handoff from the toolbar,
  with an optional Add to Extainium button on store listings.
- Verified Edge Add-ons downloads and update tracking.
- Automated development packages, manually triggered signed releases,
  and a tested weekly upstream sync for the hongkongkiwi fork.

### Fixed

- Accept legacy store versions with leading zeroes, including Kill the
  Referrer's `1.03`, while preserving signature and package identity checks.

## [0.1.21] - 2026-11-24

### Fixed

- Fixed Extainium keeping access to a site after the last tracked extension
  that needed it was removed (for example Google's update servers after
  removing the last Chrome Web Store entry). Removing an entry now gives back
  site access no remaining entry needs, and an update of Extainium gives back
  access left over from older versions.

## [0.1.20] - 2026-11-24

### Added

- Added automatic tracking of Extainium itself on desktop ungoogled-chromium,
  so it updates like any other tracked extension. Removing its card stops this
  for good. On Titanium the browser keeps updating Extainium itself.

### Fixed

#### Updates Chromium holds back no longer show as failed
Refs: `16802e7`, `1195602`, `63d50b3`

Chromium waits to apply an update while the extension is running, even after
it says the extension was added. Extainium used to show "The browser has not
confirmed …, install again" in that case, although the update was accepted.

The card now says **Not applied yet**: Chromium applies the update when the
extension restarts, at the latest after a browser restart, and **Install
again** stays available in case the prompt was cancelled. The card switches to
up to date only when the browser reports the new version. Extainium never turns
other extensions off or on.

## [0.1.19] - 2026-11-24

### Added

- Added Chrome Web Store tracking: paste a store link or extension ID, or track
  an installed store extension with one tap. Updates are checked with
  Google's update service and verified (size, SHA-256, Google's signature and
  the extension ID) before they are installed.
- Added tracking of extensions that update from their own server (their
  `update_url`), such as uBlock Origin's GitHub build and Bypass Paywalls
  Clean.
- Added the **Installed** tab, which lists every installed extension by where
  its updates come from, with one action each: Track, Link repo, or a link to
  its card.
- Added support for desktop ungoogled-chromium, which does not update
  extensions by itself. Installs need
  `chrome://flags/#extension-mime-request-handling` set to "Always prompt for
  install"; Extainium shows that setting when an install was blocked.
- Added a two-column layout for desktop screens.
- Added site access requests for these sources: the browser asks once per site
  when you track a store or self-hosted extension. If an update server
  forwards to another site, Extainium names that site and asks for it. An
  answer or download is refused unless every step of a redirect is https.

### Changed

- Changed backups to format 4, which carries the new kinds of entries. Older
  backup files still import; an imported entry for an extension already
  tracked is skipped with a note.

## [0.1.18] - 2026-11-24

### Changed

- No functional changes. Published to check that installed copies update
  themselves from the latest GitHub release.

## [0.1.17] - 2026-11-24

First public release. Extainium is a fork of jqssun's
[Titanium extension](https://github.com/jqssun/android-titanium-extension).

### Added

- Added tracking of GitHub repositories: pick a release file (`.crx` or
  `.zip`) once, and a file name template such as
  `uBlock0_{version}.chromium.crx` finds it in later releases.
- Added update checks every 6 hours and on demand, with an update count on the
  toolbar icon and one-tap install or update.
- Added per-repo pre-releases and installing any listed release.
- Added stable extension IDs for `.zip` releases: Extainium signs them with a
  key it keeps per repo, so updates keep the extension's settings and data.
- Added CRX signature checks (RSA and ECDSA, as Chromium does) before any
  install; a damaged or altered file is refused.
- Added install from a local `.crx` or `.zip`, with an optional link to a repo
  afterwards, and a list of kept keys under **Files & settings**.
- Added backup export and import, including the signing keys.
- Added an optional GitHub token, which raises GitHub's limit from 60 to 5000
  requests per hour. Checks read the free release feed first, so most checks
  use none of that limit.
- Added a Theme setting (System, Light, Dark) and pages designed for phones.
- Added self-updates from this repository's latest release.
- Added clean-up of the downloaded `.crx` copies after each install.

[Unreleased]: https://github.com/edxeth/extainium/compare/v0.1.29...HEAD
[0.1.29]: https://github.com/edxeth/extainium/compare/v0.1.28...v0.1.29
[0.1.28]: https://github.com/edxeth/extainium/compare/v0.1.27...v0.1.28
[0.1.27]: https://github.com/edxeth/extainium/compare/v0.1.26...v0.1.27
[0.1.26]: https://github.com/edxeth/extainium/compare/v0.1.25...v0.1.26
[0.1.25]: https://github.com/edxeth/extainium/compare/v0.1.24...v0.1.25
[0.1.24]: https://github.com/edxeth/extainium/compare/v0.1.21...v0.1.24
[0.1.21]: https://github.com/edxeth/extainium/compare/v0.1.20...v0.1.21
[0.1.20]: https://github.com/edxeth/extainium/compare/v0.1.19...v0.1.20
[0.1.19]: https://github.com/edxeth/extainium/compare/v0.1.18...v0.1.19
[0.1.18]: https://github.com/edxeth/extainium/compare/v0.1.17...v0.1.18
[0.1.17]: https://github.com/edxeth/extainium/releases/tag/v0.1.17
