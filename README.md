# VortexFree

An unofficial Vortex 2.12.0 (Windows x64) build that keeps the Nexus Mods free-tier download page **inside Vortex** instead of sending you out to your external browser.

Based on [Vortex](https://github.com/Nexus-Mods/Vortex) 2.12.0, licensed under GPL-3.0. Not affiliated with or endorsed by Nexus Mods.

## Why this exists

With a free Nexus account, Vortex cannot request a download link straight from the Nexus API. When you click **Download manually** in Vortex's free-user dialog, Vortex opens the mod's file page in your default browser. You click **Slow download** there, the site hands a one-time `nxm://` link back to Vortex, and only then does the download start.

The annoying part is leaving Vortex and alt-tabbing to the browser for every single mod, over and over.

VortexFree keeps the exact same free-tier flow, but the file page opens in an in-app window instead.

## What changed

- **In-app download window.** The free-user dialog's download action opens the real Nexus Mods file page in a child window inside Vortex instead of the system browser.
- **Automatic queue navigation.** The page for the mod at the head of the free-download queue loads automatically, and as soon as its `nxm://` link is handed back to Vortex, the window moves on to the next queued mod's page. The window title shows the current mod's name.
- **Collections too.** When Vortex installs a Nexus collection as a free user, each member mod that needs authorisation goes through the same queue. The in-app page therefore also opens and advances per member mod while the collection position (`n/total`) keeps counting.
- **Login once.** The embedded browser has its own persistent Nexus login, so the first time you may need to log in inside the Vortex window. It is remembered after that.
- **Restricted browser surface.** The window only loads `https://www.nexusmods.com` pages, strips the Electron/Vortex user-agent tokens, runs sandboxed with `nodeIntegration: false`, keeps Nexus links inside the same window, and forwards `nxm://` navigations/popups to Vortex's download queue.

### What it intentionally does not do

- It does not click **Slow download** for you.
- It does not remove the download wait, ads, or the manual per-mod step.
- It does not use a private API trick, shared key, or anything to bypass the Nexus free tier.
- It does not unlock collection-level restrictions if Nexus itself refuses something for a free account.

You still click **Slow download** once per mod on the real Nexus page. The difference is that every click happens inside Vortex, and the next page is already loaded for you.

## Repository layout

```
launchers/                  Windows launchers to drop into the built folder
patches/
  apply-vortexfree.cjs      Applies all edits to an extracted Vortex 2.12.0 app
  snippets/                 Exact before/after anchors used by the patch script
patched/vortex-2.12.0/      Reference copies of the modified compiled files
scripts/
  build.cjs                 One-command builder from an official Vortex 2.12.0 install
LICENSE                     GPL-3.0
package.json
```

The built VortexFree application itself (about 0.9 GB, mostly the official Vortex Electron runtime) is **not committed** to this repo. Build it locally from your official Vortex 2.12.0 install.

## Requirements

- Official **Vortex 2.12.0** for Windows x64 installed (for example `C:\Program Files\Vortex`). The patch anchors are tied to that exact build's compiled files.
- Node.js 20 or newer (built and tested with Node 24) and npm.
- Enough free disk space for a second Vortex copy (roughly 0.9 GB).

## Build and run

```powershell
git clone https://github.com/HoomerPH/VortexFree.git
cd VortexFree
npm install

node scripts/build.cjs "C:\Program Files\Vortex" "$env:LOCALAPPDATA\Programs\VortexFree"
```

What `build.cjs` does:

1. Copies the official Vortex installation folder into the new output folder, skipping `resources\app.asar` and `resources\app.asar.unpacked`.
2. Extracts the official `app.asar` into a temporary folder and applies `patches/apply-vortexfree.cjs`.
3. Repacks the patched app as `resources\app.asar` (root code packed; `assets`, `bundledPlugins`, `duckdb-extensions`, `node_modules` unpacked) and writes the new `resources\app.asar.unpacked`.
4. Copies the launchers into the output folder.

Then start VortexFree with either:

- `VortexFree.cmd` (normal launch; use this for a free Nexus account), or
- `Vortex.exe` in the output folder.

Optional desktop shortcuts can point to `VortexFree.cmd` or `VortexFree-ForceFreeFlow.cmd`.

### Launchers

| Launcher | Purpose |
| --- | --- |
| `VortexFree.cmd` | Normal launch. Uses the free-tier in-app flow whenever Vortex asks for a manual free-user download. |
| `VortexFree-ForceFreeFlow.cmd` | Sets `FORCE_FREE_DOWNLOADS=yes` (Vortex's own QA switch) to force the per-mod free flow even if the account is currently flagged Premium. Handy for testing, or if the membership flag is stale. |

### Important notes

- VortexFree shares the normal Vortex profile in `%APPDATA%\Vortex`, so your existing profiles, downloaded mods, and collections are used unchanged. **Close the official Vortex before launching VortexFree, and do not run both at once.**
- Do **not** accept Vortex self-updates in the VortexFree copy. An official update would replace the patched `app.asar` and remove the in-app browser behaviour.
- If you build the output into a folder on your Desktop and the copied app crashes immediately with `EXCEPTION_BREAKPOINT` / `0x80000003` before writing logs, move it somewhere under `%LOCALAPPDATA%\Programs` (this was observed while developing on one machine; `%LOCALAPPDATA%\Programs\VortexFree` worked).

## How it works

Vortex is an Electron app. The 2.12.0 release ships `resources/app.asar`, which contains the bundled main process (`main.cjs`), preload bridge (`preload.cjs`), and renderer (`renderer.js`). The patch touches only those three files:

### `main.cjs`

Adds `__vortexOpenFreeDownloadPage(sender, urlString, label)` and registers an IPC listener:

```
I.on("shell:openUrlInApp", (e, url, label) => __vortexOpenFreeDownloadPage(e.sender, url, label))
```

The function:

- accepts only `https://www.nexusmods.com/...` URLs;
- creates (or reuses) a singleton child `BrowserWindow` of the main Vortex window, sandboxed and without Node integration;
- strips `Electron/...` and `Vortex/...` tokens from the user agent;
- intercepts `nxm:` URLs in `will-navigate`, `will-redirect`, and `window.open`, then sends them to the Vortex renderer over the existing channel:

```js
sender.send('external-url', nxmUrl, undefined, false)
```

Vortex's existing renderer listener picks that up and calls `startDownloadFromURL`.

### `preload.cjs`

Exposes the new method on the existing shell bridge:

```js
shell: {
  openUrl: (url) => send('shell:openUrl', url),
  openUrlInApp: (url, label) => send('shell:openUrlInApp', url, label),
  ...
}
```

`window.api.shell.openUrlInApp(url, label)` is then available in the renderer.

### `renderer.js`

Two small edits inside the free-download code:

1. `NxmProtocol.dialogHandlers.onDownload` calls `window.api.shell.openUrlInApp(...)` instead of `window.api.shell.openUrl(...)`.
2. In `FreeUserDLDialog`, after the current queue item's file information is fetched, it opens the canonical Nexus file page in-app and passes the mod name as the window title:

```js
nexusFilePageUrl(domain, modId, fileId)
```

The dialog re-runs that effect whenever the queue head changes, which is what makes the window automatically advance to the next mod (or the next collection member) without a button press in Vortex.

The `patches/snippets/` files hold the exact source and replacement strings. `patches/apply-vortexfree.cjs` only writes files if every anchor matches exactly once, and `patched/vortex-2.12.0/` contains the resulting reference files.

### Building only the patched app (advanced)

If you want to repack by hand:

```powershell
npm install
node patches/apply-vortexfree.cjs C:\path\to\extracted-app
```

The extracted folder must come from the official Vortex 2.12.0 `resources/app.asar`.

## What was verified

On Windows with the official Vortex 2.12.0 build:

- The in-app window opened the real Nexus file page for a test mod URL directly from `window.api.shell.openUrlInApp`.
- Navigating to an `nxm://` link inside that window was intercepted and delivered to Vortex's renderer (`handling url` in the Vortex log).
- With the free-tier dialog active for a queued download, the dialog appeared and the page opened automatically for the correct file, resolved via the Nexus API file info.
- The test queue entry was cancelled afterwards; no test mod was installed.

## Limitations

- **Manual step remains.** One click on **Slow download** per mod is still required, with the website's normal ads/wait. The win is no external browser and automatic page advance.
- **Not a bypass.** It follows the normal free-tier website flow inside a Vortex-owned window.
- **Version-locked.** The patch matches compiled strings from the official Vortex 2.12.0 Windows build. A new Vortex release will need fresh anchors and snippets.
- **Collections.** Free-user collection members use the same queue and the in-app page advances through them. If Nexus blocks the collection itself at the account level, that restriction still applies.
- **Windows x64 only.** Other platforms, stores, or builds are untested.

## License and attribution

This project is licensed under the **GNU General Public License v3.0** (see `LICENSE`), matching Vortex.

Vortex is Copyright Nexus Mods and its contributors. Upstream source for the exact base version used here is at [Nexus-Mods/Vortex v2.12.0](https://github.com/Nexus-Mods/Vortex/tree/v2.12.0). The files in `patched/vortex-2.12.0/` are modified compiled bundles from that build, and the patch scripts plus upstream source are provided so the changes can be inspected and reproduced under the GPL.

Not affiliated with, endorsed by, or supported by Nexus Mods. "Vortex" and "Nexus Mods" are used only to describe the software this project modifies.
