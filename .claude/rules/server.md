---
paths:
  - "src/_server/**"
  - "src/.htaccess"
  - "src/_shared/modules/UserManagement/**"
---

# Server

Configuration for people: [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md#configuration); endpoints and sessions: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#backend-php); platforms: [docs/INTEGRATION.md](../../docs/INTEGRATION.md). The rules every server change follows are in the root CLAUDE.md (Server Rules).

## Server Configuration

**Key Configuration** (`src/_server/config.php`):
- `$conf["dir"]["data"]` — Data directory location (default: `../_data`)
- Session lifetime controlled by PHP `session.gc_maxlifetime`

**Data Directory Resolution (`dataPath`):**

The PHP backend supports a client-provided `dataPath` parameter to select which `_data` directory to use. This allows multiple data directories to coexist under the same server root.

Resolution order:
1. Request parameter (`$_REQUEST["dataPath"]`) — sent by the client with every request
2. Default: `../_data` (sibling of `_server/`, used when no `dataPath` is sent)

Security: The resolved path must pass three checks:
- `realpath()` must succeed (no dangling symlinks or non-existent paths)
- Must be a directory within the **sandbox boundary** (`dirname(__DIR__)` = parent of `_server/`)
- Must contain `config.json` (validates it's a real FrameTrail data directory)

There is no session-based override — every request is validated independently. This allows multiple data directories to be used in parallel (e.g. in different browser tabs). Each data directory has a session of its own: `config.php` names the session cookie after the host *and* the resolved data directory (set after the directory is decided), so a session opened for one is unknown to another. The name alone is no boundary (a client chooses which id it sends under which name, and PHP keeps all sessions in one store), so `ftSessionBegin()` also stamps every session with its scope (`$_SESSION["ftScope"]`, sha1 of host + directory, `$conf["server"]["session_scope"]`) and sets aside one that carries another scope, or none while holding something: the request goes on with a new, empty session (`session_regenerate_id(false)`, so the named session stays intact for its own directory). Code that empties `$_SESSION` mid-request must leave the stamp to be written again (`ftSessionBegin()` stamps after `ftExternalSessionEnforce()`; logins keep it through `session_regenerate_id()`). `sso.php?a=logout` therefore needs `dataPath` too (`leaveToPlatform()` sends it).

**Requests:** `ajaxServer.php` takes every action by POST only (405 otherwise; unknown names, such as extensions' actions, too); only those in `$ftReadActions` (`userGet`, `userCheckLogin`, `userTokenList`, `fileGetByFilter`, `fileGetCapabilities`, `tagUsage`, `configVersions`, `dataExport`) answer GET as well. It refuses a request that carries the session from another site (403, `ftRequestIsCrossSite()`: `Sec-Fetch-Site` `cross-site` refused, `same-origin` / `none` pass, otherwise `Origin` must be the request's host, `X-Forwarded-Host` or `Forwarded: host=`; API tokens and requests without the session cookie pass). `extension.php` refuses cross-site requests with any other method than GET / HEAD. FrameTrail's own calls are all same-origin (no `credentials: 'include'` anywhere): keep them so. The server fetches only through `ftFetchPublic()` (`ftPublicAddresses()` / `ftAddressIsPublic()`; `FT_TEST_FETCH_ALLOW` lets `tests/run-php.mjs` reach its own listener, read only under `php -S`); uploads and copies are stored through `ftStoreMedia()` (`ftSniffMedia()`, `ftFreeResourceName()`, SVGs through `ftSanitizeSvg()`), thumbnails sent by a client through `ftThumbFromDataURL()`; limits per user live in `_data/.auth/ratelimit/` (`ftRateLimit()`).

**Runtime configuration:** `_data/config.json`; every key is in [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md#configuration) and `schemas/config.schema.json`.

## External Authentication

An instance can defer identity to a hosting platform (LMS, portal) or an institutional identity provider. Server mode only — a provider needs PHP to verify anything. User-facing documentation is [docs/INTEGRATION.md](../../docs/INTEGRATION.md); the configuration reference is in [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md#external-authentication-externalauth).

- **Provider seam:** `src/_server/auth.php` defines `interface AuthProvider`. Two implementations: `authtoken.php` (a platform mints a short-lived compact JWS) and `authoidc.php` (OIDC relying party, code + PKCE). `jws.php` is verify-only — FrameTrail never signs anything. `ftAuthProvider()` is a hard-coded whitelist; a config value is never turned into a `require()` path. LTI 1.3 is anticipated in the interface but not implemented.
- **`sso.php` is a navigation endpoint, not an ajax action.** No `ajaxServer.php` switch cases were added. Entry points: `?token=`, `?token=…&silent=1` (hidden-frame renewal, answers by `postMessage`), `?a=start`, `?a=callback`, `?a=logout[&then=login]`.
- **Split config:** the public half is `config.json` → `externalAuth`, the secret half is `_data/.auth/config.php` (PHP, so it is executed rather than served), merged with the latter winning. `ftExternalAuthPublic()` is a **whitelist** of what the browser may see — adding a key to the config file must never be able to leak it. `sessionCookie` and `maxSessionAge` are deliberately absent from it.
- **`externalAuth` is never an init option.** The client discovers it at runtime from the `userCheckLogin` response, alongside `forceLogin` and `session_expires_in`. There is no `data-frametrail-*` attribute for it.
- **Client session handling** (`UserManagement`, for platform and password sessions alike): `workingAs` is the account the page's work belongs to — it outlives the session (cleared only by a logout the user asked for, and by guest mode). `isLoggedIn(cb, { quiet, noRenew })` answers `(loggedIn, why)`: code 1 for another account while editing or with unsaved work is not adopted (`sessionPresent`: signed out locally, account-changed dialog once per account, `why` `'changed'`); code 0 for a session that was here first tries the platform quietly (`renewSession`, one renewal shared by all who ask, `rearmTimers()` re-arms its deadline and the heartbeat after `updateHypervideo()`'s timer sweep), and only then signs out and announces (`announceSessionEnded`: the session-ended dialog when editing or unsaved — for password accounts "Sign in again" opens the login box in place —, a private platform instance's sign-in otherwise, else a message). `quiet` is for `ensureAuthenticated()`, which handles a missing session itself (login box; with unsaved work under external auth the session-ended dialog, never a navigation). A network error changes nothing and checks again in 30 s. Codes 3/4 show the dialog without "Sign in again". A login in the box as another account than `workingAs` with unsaved work runs nothing and shows the account-changed dialog. A poll of `Collaboration` answered code 1 triggers the check (at most every 30 s). Export after the session ended takes `workingAs`'s annotations.
- **One session shape:** `ftExternalLoginEstablish()` writes a `$_SESSION["ohv"]["user"]` array byte-identical to the one `userLogin()` produces, which is why `requireLogin()`, annotation file naming and the collaboration layer needed no changes. The extra `["auth"]` key (provider, sub, at, psid) is what `ftExternalSessionEnforce()` reads — called from `config.php` before anything else touches the session, so every entry point inherits it.
- **Role clamping:** `ftNormalizeIdentity()` maps anything that is not literally `"admin"` to `"user"`, so a provider cannot invent a third role and every `requireLogin("admin")` keeps its meaning.
- **`users.json` keys stay small integers** even for external accounts, because the user id becomes a filename (annotation files, uploads) while an OIDC `sub` may contain `/` or `..`. Lookup is by `external.provider` + `external.sub`.
- When external auth is on, `userRegister`, `userLogin` (code **6**, deliberately new) and `userDelete` are refused, `userChange` accepts only `color` and `avatar`, and `ManageUsersDialog` refuses to open.

## External Settings

An instance can hand its settings to the platform hosting it, the companion of external authentication. User-facing documentation is [docs/INTEGRATION.md](../../docs/INTEGRATION.md#handing-the-instance-settings-to-the-platform).

- **The key:** `config.json` → `externalSettings` (`providerId`, `label`, `manageUrl`). On whenever it is an object. `src/_server/externalsettings.php` holds the helpers: `ftExternalSettingsConfig()`, `ftExternalSettingsEnabled()`, `ftExternalSettingsPublic()` (a **whitelist**; `manageUrl` only if http(s) or root-relative), `ftExternalSettingsRefusal()` (code **8**) and `ftReservedConfigKeys()`.
- **Self-protecting, no overlay:** the guard reads the file on disk, and `updateConfigFile()` is the only in-instance writer of `config.json` after setup, so refusing it while the key is present keeps the key present. `updateCSSFile()` is refused the same way.
- **Reserved keys:** even with the switch off, `updateConfigFile()` copies `externalAuth` and `externalSettings` from disk over whatever the request carried (and drops them if the disk has none), and refuses anything that does not decode to a JSON object.
- **Client:** learned from `userCheckLogin` (`UserManagement.externalSettings()`), on every heartbeat. `Titlebar.updateAdminSettingsButton()` is the one rule for the gear; the user menu gets an "Administration" link to `manageUrl` and "Manage Tags". `AdminSettingsDialog.open()` refuses; a dialog that meets code 8 or notices the takeover closes via `closeAsManaged()`. `Sidebar.refreshSettings()` also reloads `custom.css`, which is how a platform's CSS change reaches an open page.
- Setup (`setupCheckDetailed`, `setupInit`) treats an instance under either switch as already set up.

## Personal API Tokens

How they work: [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md#personal-api-tokens-apitokens) (switches, limits, answers) and [docs/INTEGRATION.md](../../docs/INTEGRATION.md#personal-api-tokens) (the record shape for platforms).

- **Switches:** tokens are accepted when `config.json` → `apiTokens` is strictly `true` **or** `externalAuth` is active (`ftApiTokensAccepted()`); the self-service in My Settings only with the flag and without external auth (`ftApiTokensSelfService()`): under external auth the platform owns the `tokens` key and writes the hashes itself.
- **Request flow:** `ftSessionBegin()` (`config.php`) calls `ftBearerEstablish()` first: a `Bearer ft_…` header fills `$_SESSION` in memory only (no session, no cookie) and sets `$GLOBALS["ftBearer"]`; an invalid token is answered 401 and goes no further; other `Authorization` values are ignored (proxies).
- **Never into the account:** `ftBearerRefusesAction()` (`tokens.php`) refuses login, logout, register, `userChange`, `userDelete`, the token actions and setup (403) before the switch in `ajaxServer.php`. A new action that manages the account or its tokens goes there.
- **No hashes out:** `ftUserWithoutSecrets()` strips `passwd` and `tokens` from every answer that carries a user (`userGet`, `userCheckLogin`, `userChange`); session copies drop `tokens`.
- Format check `ftTokenParse()`; `lastUsed` written at most every 5 min (`ftTokenTouch()`); 10 failures per address in 10 min → 429 (`_data/.auth/bearer/`).
- **Client:** `userCheckLogin` → `apiTokens` (boolean) makes `UserManagement` show the token section of My Settings (ManageUsersDialog's `.userList*` rows); a new token's value is shown once and cleared on close.

## Server Extensions

How they work, for authors: [docs/EXTENDING.md](../../docs/EXTENDING.md#server-extensions); the example is `examples/extension-hello/server/`.

- **Manifest:** `_server/extensions/<name>/extension.php` returns `{ actions, routes, requires }`, loaded by `ftExtensionManifest()` (`extensionloader.php`) in a scope of its own, once per request. A throw, a non-array or a missing requirement is never fatal: the handlers just don't run (500 / 503), and admins see it in `userCheckLogin` → `serverExtensions` (`ftExtensionStatus()`; `UserManagement` warns once per problem).
- **Switch:** only names in `config.json` → `extensions` (`ftExtensionNames()`), the same list as the browser part.
- **Core names always win:** extension actions are reached only through the `default:` case of `ajaxServer.php` (`ftExtensionFindAction()` → `ftExtensionCall()`); among extensions the first in config order wins. Routes: `_server/extension.php?e=<name>&r=<route>` (`$_GET`); the handler writes its own output, an array return is sent as JSON. Handlers get `{ name, settings }`; `extensionloader.php` requires `user.php` (so `requireLogin()` is at hand); helpers `ftExtensionStorage($name)` (`_data/.extensions/<name>/`), `ftExtensionSecrets($name)` (`_data/.auth/<name>.php`), `ftExtensionSettings($name)`, `ftIsBearerRequest()`; the client builds a route URL with `StorageManager.extensionURL(name, route)`.
- `src/_server/extensions/` ships empty (README only; `.gitignore` and `build.sh` keep installed ones out).
- **Unreachable private storage:** `.htaccess` denies `.extensions` (with `.auth`, `.collab`); `serve.php` refuses any dot segment of the requested and the resolved path; `dataExport` skips every dot-directory.
- **Subtitles from the server:** `hypervideoChange(…, $subtitleTexts)` / `hypervideoAdd(…, $subtitleTexts)` take WebVTT texts keyed by language (code 8 when invalid, checked before any write); `ftWriteSubtitleFiles()` does deletions, uploads and texts for both.
