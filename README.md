<div align="center">
  <img src="public/vault.svg" alt="" width="80" height="80">
  <h1>OpenSkinVault CS2</h1>
  <p>Find items across your Counter-Strike 2 storage units, see what each unit is worth,<br>and track how the total changes over time.</p>
  <p>
    <a href="https://github.com/balimka/openskinvault/releases"><strong>Releases</strong></a>
    &nbsp; · &nbsp; <a href="https://openskinvault.com/">Website</a>
    &nbsp; · &nbsp; <a href="#desktop-platforms">Desktop platforms</a>
    &nbsp; · &nbsp; <a href="#support-openskinvault">Support OpenSkinVault</a>
    &nbsp; · &nbsp; <a href="docs/README.bg.md">Български</a>
  </p>
  <p><strong>Alpha</strong> &nbsp; · &nbsp; Windows · Linux · macOS</p>
  <p>Free for personal use · <a href="LICENSE">Source available</a> · <a href="COMMERCIAL-LICENSE.txt">Commercial license</a></p>
</div>

![OpenSkinVault overview showing total storage value, item categories and performance by unit](docs/overview.png)

*All screenshots show the built-in demo portfolio. You can explore it without a Steam account.*

## Desktop platforms

OpenSkinVault keeps the original OpenVault profile folder and update filenames so existing installations can keep their settings and history. Earlier releases still show the original name.

| Platform | Build on that system | Background tracking |
| --- | --- | --- |
| Windows x64 | `npm run pack:win` → NSIS installer | Close to the tray. Choose **Quit** to exit. |
| Linux x64 · preview | `npm run pack:linux` → AppImage | Minimize to keep tracking. Closing the window exits. Tray menus depend on the desktop. |
| macOS · Apple Silicon or Intel · preview | `npm run pack:mac` → DMG for the current architecture | Close to the menu bar, reopen from the Dock, or press **⌘Q** to exit. |

Download the package for your system from [Releases](https://github.com/balimka/openskinvault/releases). Linux and macOS builds are experimental. On Mac, choose `arm64` for Apple Silicon or `x64` for Intel.

On Linux, keep the AppImage in a writable folder you own, mark it executable and open it. On macOS, open the DMG and drag OpenSkinVault to Applications. Mac builds use an ad hoc signature and have no Apple notarization. Gatekeeper may block the app. You can try demo mode on any platform without a Steam login.

## Try it on Windows

Starting with v0.1.0-alpha.5 the installed program is `OpenSkinVault.exe`. The installer retains the OpenVault filename for update compatibility. After upgrading, check **Settings → Start with Windows** if you use automatic startup.

1. For the [original portable ZIP](https://github.com/balimka/openskinvault/releases/tag/v0.1.0-alpha.1), extract the whole folder and open `OpenVault CS2.exe`. This version has no updater.
2. For installer builds from v0.1.0-alpha.2 onward, run `OpenVault-CS2-Setup-<version>-x64.exe` once. The Windows build is unsigned. Compare the output of `Get-FileHash` for the file with the matching `SHA256SUMS.txt`.
3. In **Storage units**, search for `Prisma` to find a case across the demo portfolio. Open a unit to see its contents, then switch between **24H**, **7D** and **30D**.

> [!IMPORTANT]
> This alpha has been tested with simulated inventories. Live transfers and reconnecting after a real game still need verification. Demo mode disables transfers. In a live account, **Confirm transfer** sends a real request to CS2.

## Updating OpenSkinVault

**Moving from the ZIP?** Turn off **Start with Windows** in the old copy if enabled. Choose **Quit** from the tray, run the installer and re-enable startup in the installed app. Both builds use the same local profile. Launch the installed copy from the Start menu from now on.

Packaged builds check GitHub Releases shortly after launch and every four hours, even in the tray or without Steam sign-in. Preview builds can receive newer previews and stable versions. Stable builds follow stable releases. Open **Settings → App updates** to check manually, read the release notes and choose **Download update**.

- **Windows installer and Linux AppImage** — Choose **Restart & install** when ready. OpenSkinVault verifies SHA-512 and blocks installation during item transfers. Linux keeps the original AppImage filename so login shortcuts still work.
- **macOS** — Choose **Open disk image** after the SHA-256 check, quit OpenSkinVault and drag the new app into Applications. [Automatic installation on macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos) requires a consistent signing identity.

Closing or quitting the app never installs an update automatically. Checksums rely on the integrity of the GitHub release. The Windows installer has no publisher signature. Install the first cross-platform release manually if your build has no updater.

<details>
  <summary>Preview an update in Settings (simulated release)</summary>

  ![Settings showing the release description, update badge and Download update button](docs/update-available.png)
</details>

## Connect your inventory

Close CS2 and quit any other inventory managers, including those in the system tray. Select **Connect Steam → Get Steam QR code**, then scan it with Steam Mobile. Approve only the sign-in you just requested. OpenSkinVault never asks you to type a Steam password.

Choose **Remember me on this PC** before requesting a code if you want to reconnect on launch. Linux requires a secure keyring to remember sign-in. If unavailable, leave this option off. **Settings → Start with Windows** or **Start at login** enables background startup in a packaged build. Both options are off by default. On Linux, re-enable startup after moving or renaming the AppImage.

| What you want to do | Where to go |
| --- | --- |
| Find space for a new collection | **Storage units** shows occupied slots, free space and the value of each unit. |
| Find a specific item | Search across storage units by item name. Inside a unit, filter by name or asset ID. |
| Move one item | Choose **Move in** from **Inventory** or **Move out** from a unit. Check the asset ID and destination before confirming. |
| Compare performance | In **Price history**, select one storage unit or all units, then hover over the chart for exact times and values. |

If a transfer times out, refresh and check both inventories before trying again. OpenSkinVault never retries a move automatically.

## Quick navigation

Choose **Settings → Startup animation** to play the cinematic intro, use the classic greeting or skip both. Press **Esc** during the intro to jump to the greeting.

Press **Ctrl+K** on Windows or Linux, **⌘K** on macOS, or click **Commands** in the sidebar.
Find a page, jump to a storage unit by name or ID, refresh a connected inventory, or type
`24h`, `7d` or `30d` to open the corresponding price history. Use the arrow keys to select,
Enter to open and Esc to dismiss. Page transitions and rolling digits follow your system’s
reduced motion preference.

## Inventory tools

[![Selecting a specific skin by float and stickers](docs/asset-tools.png)](docs/asset-tools.png)

- **Rename** inside a storage unit changes its CS2 name. Check the unit ID before confirming.
- Expand a row in **Inventory** or a storage unit to see each asset ID, float, pattern seed and stickers when known. Search by sticker, item name or ID, or filter by collection and rarity.
- Select individual copies, a group or all matching items across pages. Check **Move in** or **Move out** and review the list and destination. The batch waits for CS2 after each item. **Stop after this item** leaves completed moves in place. To transfer between units, withdraw to Inventory first.
- **Inventory → Sell on Steam** prepares selected items for the [Steam Community Market](https://steamcommunity.com/market/). Set quantities for cases, capsules, stickers and other interchangeable items. **Open Steam MultiSell** opens the current batch in your default browser. Steam chooses copies by market name. Check quantities, eligibility, prices and proceeds in Steam before confirming. If a batch fails, open one group at a time with the arrow.
- **Buyer pays** starts at the Steam quote in your display currency. Edit it to estimate proceeds per copy, per group and across all batches and individual items. The calculator holds the rate fixed while the preview is open. It converts custom prices to euro cents, estimates [Steam and CS2 fees](https://help.steampowered.com/en/faqs/view/61F0-72B7-9A18-C70B) per copy at 5% and 10% with a minimum of one euro cent each, then converts the net back before summing. The subtotal excludes unpriced items. Wallet-specific minimums, rounding and Steam's own exchange rates can differ. Enter and verify prices in Steam before confirming.
- **View in Steam** opens an individual skin or other unique item by asset ID. Verify its float and stickers. The browser may use a different Steam account. OpenSkinVault never submits or confirms listings and cannot track their completion.
- **Export CSV** saves one row per item for the current selection or filter. **Storage units → Export all CSV** includes all fully loaded units. Files include location, item details, market, quote in the displayed currency and timestamp. Import asset IDs as text and trim leading tabs for exact matching.
- Expand an eligible skin in **Inventory** and choose **Equip**, team and loadout slot. The previous item in that slot will be replaced.
- Expand a supported container in **Inventory** and select **Open**. Pick a matching owned key if required. Check the IDs in the [separate confirmation window](docs/confirm-container.png). **Opening is irreversible.** OpenSkinVault does not purchase keys or request rentals. Terminals, special packages without a verified mapping and unknown containers are excluded.

These actions are experimental. Tests simulate the CS2 coordinator. If an operation is unconfirmed, check your inventory in CS2 before continuing. Demo mode allows CSV export and disables Steam mutations.

Collection and container mappings use public [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API) metadata. Run `node scripts/item-index.cjs` to refresh them before building. Inventory actions follow the [CS2 message IDs](https://github.com/SteamDatabase/Protobufs/blob/master/csgo/econ_gcmessages.proto) and [protobuf fields](https://github.com/SteamDatabase/Protobufs/blob/master/csgo/base_gcmessages.proto).

## Screenshots

| [Storage units](docs/storage.png) | [Inside a unit](docs/unit.png) |
| --- | --- |
| [![Six storage units with their capacity, value and weekly change](docs/storage.png)](docs/storage.png) | [![A unit with grouped items, price timestamps and Move out controls](docs/unit.png)](docs/unit.png) |
| [**Inventory**](docs/inventory.png) | [**Price history**](docs/history.png) |
| [![Loose items and available storage slots](docs/inventory.png)](docs/inventory.png) | [![Seven-day chart and individual unit changes](docs/history.png)](docs/history.png) |

## Trade Ups

[![Trade-up calculator with demo prices](docs/trade-ups.png)](docs/trade-ups.png)

Open **Trade Ups** in demo mode to experiment with sample prices and a limited set of outcomes. Clear the example to try a five-item Covert contract.

1. With Steam connected, select eligible skins from Inventory or loaded storage units. The first skin sets the rarity and StatTrak type. Standard contracts take ten skins, Covert contracts take five. Collections without a mapped upgrade are excluded.
2. Select Steam, CSFloat or BUFF163 to estimate cost, outcome prices and profit in the selected display currency before fees. The simulator normalizes each input float within its wear range, averages those values and scales the result to each output range. Each input gets an equal share, split across the next tier of its collection. Rare finishes use the same approximation and phases share a market listing. Actual odds, wear and sale prices may differ. Missing quotes suppress expected profit.
3. **Withdraw** moves one stored skin into Inventory immediately. Verify it and select it again if its ID changed. **Review trade-up** lists the exact IDs and floats. Read the warning, check the box and continue to the separate confirmation window. Check the Steam ID, skin names, floats and item IDs before committing. Cancel is the default. Escape or closing the window cancels. A catalog change requires a fresh review.

[Preview the final confirmation with example items](docs/trade-confirmation.png)

**The final Consume action is irreversible.** CS2 exchanges the selected skins for one random item. Customizations and Souvenir status can be lost. Cancelling a contract does not undo earlier withdrawals. If the result is unknown, check your inventory in CS2 and reconnect. OpenSkinVault never retries a contract automatically.

The tab caches public [CSGO-API](https://github.com/ByMykel/CSGO-API) collection metadata for 24 hours. Outcome prices use existing local market data. Execution is experimental and tested with a simulated coordinator.

## How to read the numbers

**Settings → Display currency** supports EUR (default), USD, GBP, PLN, RUB, TRY, CNY, BRL and CAD. The app remembers your choice on this device. It uses [CSGO Trader exchange rates](https://prices.csgotrader.app/latest/exchange_rates.json) and shows the rate and its timestamp in Settings. It checks hourly and falls back to EUR with a notice if no valid rate from the last 36 hours is available.

Quotes and price histories stay in EUR. OpenSkinVault applies one rate to every point on a chart so the percentage change reflects the portfolio, excluding currency fluctuations. This preference leaves the Steam Wallet currency unchanged. [Steam uses USD in Türkiye](https://help.steampowered.com/en/faqs/view/2720-4EC7-B95A-1D2A).

- **Settings → Primary market** sets the default for item prices, storage totals and charts on this device. Choose Steam, CSFloat or BUFF163. Hover over or focus a price to compare offers. The values are before fees and may differ from cash proceeds.
- **Price history → Market** switches the chart independently of the default. Each account, market and storage unit has a separate time series. Each market also has its own total across all units. Tracking runs in the background while connected. A new series starts with local observations, with no backfilled prices.
- **Storage value** includes the contents of storage units. The **Inventory** view lists loose items separately.
- **Settings → Steam price source → Bulk sales (fast)** is the default. OpenSkinVault loads a public [CSGO Trader catalog](https://prices.csgotrader.app/latest/steam.json) during the initial inventory scan and matches all items locally. It uses 24-hour sales first, then 7, 30 or 90 days if needed. Item rows show the period. **≈** marks sale-based estimates. This mode sends no individual Steam price requests.
- **Lowest listings** checks the lowest Steam Community Market offer in EUR before fees. Direct quotes replace estimates item by item. The confirmed listing history remains available in this mode. Bulk sales have their own history starting from the first observation. Changing modes keeps both histories intact.
- **A dash** means the app lacks enough data. A missing quote or an incomplete unit can prevent a total from being recorded. Empty units can have a real zero value.
- **Markets** lets you compare Steam, [CSFloat](https://prices.csgotrader.app/latest/csfloat.json) and [BUFF163](https://prices.csgotrader.app/latest/buff163.json) for all storage units, one unit or loose items. OpenSkinVault downloads public lowest-listing snapshots via CSGO Trader in the background. No market sign-in or API key is needed. The data is matched locally and converted from USD to EUR. Coverage varies, so use **Only items priced on all three markets** for comparable totals. Alternative listings never enter Steam history.
- **Changes** include both price movements and changes in item quantities. An asterisk (*) marks a partial catalog total. The app records the number of items priced with each observation. It skips comparisons between partial valuations with different coverage counts. A 7-day comparison needs a recorded value from about a week ago.

<details>
<summary>Refresh intervals and Steam rate limits</summary>

OpenSkinVault checks the public [sales catalog](https://prices.csgotrader.app/latest/steam.json) and [exchange rates](https://prices.csgotrader.app/latest/exchange_rates.json) once an hour while connected. The timestamp next to an estimate is the catalog modification time. If either file is more than 36 hours old, estimates expire. Only **Lowest listings** uses the following queue.

Steam checks start eight seconds apart. After 20 quick, valid responses the interval can gradually fall to six seconds. Slow responses and failures increase it. HTTP 429 or 403 doubles the current interval up to two minutes and pauses the queue. OpenSkinVault respects longer Retry-After headers, saves the interval and cooldown across restarts, and shows the reason for new pauses when available. These are local settings. Valve may still limit requests.

The queue uses the value of all copies of an item across storage and inventory. High-priced items and large stacks get earlier checks, with priority for visible items for up to three consecutive turns. The last confirmed Steam unit price sets the minimum time between checks.

| Price per item | Next check |
| --- | --- |
| Below €1 | 24 hours |
| €1 to below €10 | 12 hours |
| €10 or more | 6 hours |

**Refresh** reloads holdings and respects these intervals. Missing listings use the estimated price tier or a daily retry when the price is unknown. The progress bar above Settings counts distinct names in the current batch. A gray spinner marks a queued price, and a lime spinner marks the current request. The last known price stays visible while it refreshes. An estimate can replace an expired quote.

Steam listing history accepts confirmed prices less than 24 hours old. OpenSkinVault records complete valuations when they change and samples unchanged values about every 15 minutes while quotes are usable.

</details>

## Background tracking and local data

On Windows, closing the window with **X** keeps OpenSkinVault running in the tray. Click the tray icon to restore the window or right-click and choose **Quit** to stop tracking.

When Steam reports a game running on the same account, OpenSkinVault releases its CS2 connection and pauses tracking. It attempts to reconnect five seconds after Steam clears the session. A session that has expired or a fatal coordinator error may require a new sign-in.

The SQLite database stores quotes and account-specific value history. Optional remembered sign-in uses Electron's `safeStorage`. **Settings → Sign out** clears the remembered login and keeps your history.

| System | Default profile folder |
| --- | --- |
| Windows | `%APPDATA%\OpenVault CS2` |
| Linux | `~/.config/OpenVault CS2` or `$XDG_CONFIG_HOME/OpenVault CS2` |
| macOS | `~/Library/Application Support/OpenVault CS2` |

The app contacts Steam for sign-in, inventory and public market prices. It fetches item metadata from [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API) and artwork from Steam's content servers. It downloads the same public files from CSGO Trader for everyone. Matching happens locally without sending your Steam account or inventory to CSGO Trader. No OpenSkinVault cloud account is required.

## Build from source

Use **Node.js 24**, npm and Git on the target operating system. The desktop client uses Electron, React, TypeScript, Vite and SQLite. On Windows PowerShell, use `npm.cmd` if script execution is restricted.

```powershell
git clone https://github.com/balimka/openskinvault.git
cd openskinvault
npm ci
npm test
npm start
```

On Windows, [Test-OpenSkinVault.cmd](Test-OpenSkinVault.cmd) opens the last local build in Electron with your normal desktop profile and Steam support. Run `npm run build` after source changes. The test build does not provide packaged updates or login startup.

For a UI-only preview with sample data, run `npm run dev`. To package a native build, use the matching command in [Desktop platforms](#desktop-platforms). The [desktop checks](.github/workflows/desktop.yml) run the unit tests and exercise the packaged app code with simulated data. For the Windows updater checks, run the following commands.

```powershell
npm.cmd run pack:win
npm.cmd run smoke -- out/win-unpacked/resources/app.asar
npm.cmd run smoke:update
```

The installer and update metadata are in `out/`. The UI smoke test uses a temporary profile, exercises the UI without signing in and writes demo screenshots to `screens/`. The updater test downloads the built installer over loopback and intercepts the restart request before execution.

### Publishing a Windows update

1. Bump the semantic version in `package.json` and `package-lock.json`. Run the tests, build and both smoke checks above on Windows x64.
2. Tag that commit as `v<version>` and create a draft GitHub release for the tag. Mark preview versions as prereleases. The app displays the release description as plain text.
3. Attach the matching `.exe`, `.exe.blockmap`, `latest.yml` and `SHA256SUMS.txt` from the same build. Keep their generated names. Publish once all files have uploaded. The app skips drafts, older versions and releases missing the installer or manifest. The build never publishes by itself.

## Release signing

See the [signing guide](docs/signing.md) for Windows Authenticode and macOS Developer ID and notarization. Signing is a separate manual build. Check the release notes for the status of each download.

The repository moved to `balimka/openskinvault`. Keep the old repository name unused so older installations can still check for updates. Run `node scripts/check-update-redirects.cjs` to verify the public release paths.

## Support OpenSkinVault

[Support on Ko-fi](https://ko-fi.com/balimka) · [Sponsor on GitHub](https://github.com/sponsors/balimka) · [Support on PayPal](https://www.paypal.me/balimka)

![Optional support menu in the demo portfolio](docs/support-bubble.png)

Open **Support** from the sidebar, Settings or the command menu to see how to contribute. Donations are optional and all features stay free for personal use. No paid placements are enabled by default. **Settings → Hide sponsored content** saves a local preference without requiring an account. Partners cannot affect market rankings, prices or trade-up odds. We never sell inventory data or share it with sponsors.

You can help by [starring the repository](https://github.com/balimka/openskinvault), testing a preview on your desktop or [reporting a bug](https://github.com/balimka/openskinvault/issues/new). For a display issue, a screenshot in demo mode helps us reproduce it without exposing your inventory.

[Find ways to support OpenSkinVault](https://openskinvault.com/#support). The heart in the bottom-right corner opens a small menu without leaving your current view. In **Settings → Support bubble**, choose a gentle pulse every 5, 15 (default) or 60 minutes, keep it still or hide it.

## Feedback and license

Please include the app version, operating system, CPU architecture, steps to reproduce and what you expected. Keep QR codes, account identifiers, saved sessions and local databases out of public reports.

**Free for personal use · [Source Available License](LICENSE).** You may use the unmodified app for your own CS2 inventory, inspect the source and propose fixes. Read the contribution terms before submitting changes.

Reusing covered material in another project, offering a service, managing client inventories or redistributing copies requires written permission, even when free. Business use requires a separate commercial license. The [agreement template](COMMERCIAL-LICENSE.txt) grants no rights on its own.

These restrictions apply only to new material after v0.1.0-alpha.4. [Earlier component notice](notices/OpenVault-alpha.4.txt). Dependencies, catalog content and Steam-hosted assets retain their own licenses. OpenSkinVault is independent of Valve.
