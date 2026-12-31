<div align="center">
  <img src="public/vault.svg" alt="" width="80" height="80">
  <h1>OpenSkinVault CS2</h1>
  <p>Find items across your Counter-Strike 2 storage units, see what each unit is worth,<br>and track how the total changes over time.</p>
  <p>
    <a href="https://github.com/balimka/openskinvault/releases"><strong>Releases</strong></a>
    &nbsp; · &nbsp; <a href="CHANGELOG.md">Changelog</a>
    &nbsp; · &nbsp; <a href="https://openskinvault.com/">Website</a>
    &nbsp; · &nbsp; <a href="https://x.com/OpenSkinVault">X (@OpenSkinVault)</a>
    &nbsp; · &nbsp; <a href="#desktop-platforms">Desktop platforms</a>
    &nbsp; · &nbsp; <a href="#support-openskinvault">Support OpenSkinVault</a>
  </p>
  <p><strong>v0.1.4</strong> &nbsp; · &nbsp; Windows · Linux · macOS</p>
  <p>Free for personal use · <a href="LICENSE">Source available</a> · <a href="COMMERCIAL-LICENSE.txt">Commercial license</a></p>
</div>

![OpenSkinVault overview showing total storage value, item categories and performance by unit](docs/overview.png)

*All screenshots show the built-in demo portfolio. You can explore it without a Steam account.*

## First launch

Choose **Get started** for a three-step walkthrough, or choose **Skip** to go straight to the home screen. Choose **Sign in with Steam** for your own inventory or **Explore demo** for sample items and prices. **Exit demo** returns home. Replay the walkthrough from home or Settings. Remembered profiles open the last complete inventory snapshot when available.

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

The installed program is `OpenSkinVault.exe`. The installer retains the OpenVault filename for update compatibility. After upgrading, check **Settings → Start with Windows** if you use automatic startup.

1. Download the [Windows installer](https://github.com/balimka/openskinvault/releases/latest) and `SHA256SUMS.txt`. The Windows build is unsigned. Compare the output of `Get-FileHash` for the installer with its entry in that file.
2. Run `OpenVault-CS2-Setup-<version>-x64.exe` and open OpenSkinVault from the Start menu.
3. Choose **Explore demo** on the home screen. In **Storage units**, search for `Prisma` to find a case across the demo portfolio. Open a unit to see its contents, then switch between **24H**, **7D** and **30D**.

> [!IMPORTANT]
> The automated transfer tests use simulated inventories. Start with one item and check its destination in CS2. Demo mode disables transfers. In a live account, **Confirm transfer** sends a real request to CS2.

## Updating OpenSkinVault

OpenSkinVault shows a dismissible notice for each compatible version. When the window is minimized or in the tray, the first check that finds a new version can also send a desktop notification. Open **Settings → App updates → Official changelog** for [published notes](https://openskinvault.com/changelog/). Closing a notice leaves updates available in Settings.

**Moving from the ZIP?** Turn off **Start with Windows** in the old copy if enabled. Choose **Quit** from the tray, run the installer and re-enable startup in the installed app. Both builds use the same local profile. Launch the installed copy from the Start menu from now on.

Packaged builds check GitHub Releases shortly after launch and every four hours, even in the tray or without Steam sign-in. Preview builds can receive newer previews and stable versions. Stable builds follow stable releases. Open **Settings → App updates** to check manually, read the release notes or enable **Download updates automatically**. You still choose when to install.

- **Windows installer and Linux AppImage** — Choose **Restart & install** when ready. OpenSkinVault verifies SHA-512 and blocks installation during item transfers. Linux keeps the original AppImage filename so login shortcuts still work.
- **macOS** — Choose **Open disk image** after the SHA-256 check, quit OpenSkinVault and drag the new app into Applications. [Automatic installation on macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos) requires a consistent signing identity.

Closing or quitting the app never installs an update automatically. Checksums rely on the integrity of the GitHub release. The Windows installer has no publisher signature. Install the first cross-platform release manually if your build has no updater.

<details>
  <summary>Preview an update in Settings (simulated release)</summary>

  ![Settings showing the release description, update badge and Download update button](docs/update-available.png)
</details>

## Connect your inventory

Close CS2 and quit any other inventory managers, including those in the system tray. Select **Sign in with Steam → Get Steam QR code** on the home screen, or **Connect Steam** inside the demo, then scan it with Steam Mobile. Approve only the sign-in you just requested. OpenSkinVault never asks you to type a Steam password.

Choose **Remember me on this PC** before requesting a code to keep a local inventory snapshot and reuse the login. Linux requires a secure keyring to remember sign-in. If unavailable, leave this option off. **Settings → Start with Windows** or **Start at login** enables background startup in a packaged build. Both options are off by default. On Linux, re-enable startup after moving or renaming the AppImage.

| What you want to do | Where to go |
| --- | --- |
| Find space for a new collection | **Storage units** shows occupied slots, free space and the value of each unit. |
| Find a specific item | Search across storage units by item name. Inside a unit, filter by name or asset ID. |
| Move one item | Choose **Move in** from **Inventory** or **Move out** from a unit. Check the asset ID and destination before confirming. |
| Compare performance | In **Price history**, select one storage unit or all units, then hover over the chart for exact times and values. Available valuations are sampled together every 15 minutes, even if a quote recently changed. |
| Review high prices | **Inventory** and individual storage units flag a quote at least 3× the median of two or more other markets and at least €0.10 above it. Use **High prices** to filter. **Markets → High prices** ranks the impact across copies. Asking prices can exceed recent sales. Original quotes remain available when you turn Realistic valuation off. |
| Estimate market value | **Realistic valuation** is on by default. Switch it in Settings, Markets or Price history. The same choice applies to the overview, inventory, storage units, profit and loss, CSV exports and trade-up estimates. For flagged Skinport prices we use the lower 30-day sales median when at least three items sold. Otherwise, and on other markets, we use the median of the other available quotes. Values are estimates before fees. The switch is remembered locally. Listing drafts and price alerts use the original quotes. |

Use **Run in background** to keep browsing during a transfer. Progress stays visible across pages. When the window is in the background, the app requests a desktop notification on completion, cancellation or interruption.

If a transfer times out, refresh and check both inventories before trying again. OpenSkinVault never retries a move automatically.

## Appearance and language

In **Settings → Theme**, choose Light, Dark or System to follow your device. **Settings → Language** offers English, Bulgarian, German, Polish, Brazilian Portuguese, Russian, Turkish and Simplified Chinese. Switching languages updates the interface, desktop alerts and regional number and date formats without restarting. Translations are bundled with the app and work offline. Both settings apply to all profiles on this device. Steam item names, storage names and the selected currency stay unchanged.

## Accounts, backups and purchase prices

A single backup can contain up to 1,000,000 records and 100 MiB. The app declines larger exports without replacing an existing backup.

- **Settings → Steam profiles** lets you add another account and switch between remembered profiles. Prices update for the selected account. Sign out or Forget removes the corresponding login and inventory snapshot. Both keep local price history. Profile names and IDs are stored locally in `steam-accounts.json`. Each remembered login uses OS-backed storage under `profiles/<Steam ID>/`.
- **Settings → Back up and restore** exports the current account's storage value history across markets, combined totals and purchase costs as a private, unencrypted `.osv` file. Restore checks the account and asks before adding missing records. Existing entries win. The archive excludes login details, the shared quote cache, alert rules and Trade Up history.
- **Profit & loss** compares the price you enter per copy with the selected market before fees. Choose one asset, missing costs or an entire row. The app stores costs in euros at the exchange rate used when entering them. Totals include loaded items with both a cost and a quote. Filter by **With avg. paid** or **Without avg. paid**. A row has an average when at least one copy has a recorded cost, including zero. Totals follow the visible groups. Purchases are not imported from Steam.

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
- Select individual copies, a group or all matching items across pages. Choose **Move in** from Inventory or **Move to…** inside a storage unit. Review the asset IDs and destination before confirming.
- **Between storage units** choose a second fully loaded unit with room for the entire selection. Keep one free Inventory slot. Each item passes through Inventory, one at a time. OpenSkinVault waits for CS2 to confirm the same asset ID at each step. **Stop after this item** finishes the current pair of moves. If the ID changes or confirmation fails, the batch stops without retrying. Check Inventory and both units before continuing. Completed moves stay in place.
- **Inventory → Sell on Steam** prepares selected items for the [Steam Community Market](https://steamcommunity.com/market/). **Open Steam MultiSell** opens the current batch inside OpenSkinVault by default. Choose **Settings → Open Steam Market in → External browser** to use your browser instead. Steam chooses copies by market name. Check quantities, eligibility, prices and proceeds in Steam before confirming. If a batch fails, open one group at a time with the arrow.
- **Buyer pays** starts at the Steam quote in your display currency. Edit it to estimate proceeds per copy, per group and across all batches and individual items. The calculator holds the rate fixed while the preview is open. It converts custom prices to euro cents, estimates [Steam and CS2 fees](https://help.steampowered.com/en/faqs/view/61F0-72B7-9A18-C70B) per copy at 5% and 10% with a minimum of one euro cent each, then converts the net back before summing. The subtotal excludes unpriced items. Wallet-specific minimums, rounding and Steam's own exchange rates can differ. Enter and verify prices in Steam before confirming.
- When you first open the built-in Market, OpenSkinVault asks Steam to sign in with your connected account. The Market session stays in memory and is cleared on sign-out, account change or exit. Steam may still require sign-in or Steam Guard. An external browser uses its own account. Always check the account shown on Steam.
- Edit the unit price in **Prices** or use **−0.01** and **+0.01**. Estimated fees and proceeds update immediately. **−0.01 This batch** lowers each eligible unit price in the panel. **−0.01 All selected** in the review also covers other batches and individual items. Both skip zero quantities, invalid prices and prices at the minimum.
- **Steam lowest −0.01** checks the current lowest Steam asking price for each distinct market name and sets the draft one cent below it. This can raise or lower your draft. The review covers all selected items, while the side panel covers the open batch. Checks run one at a time and respect Steam cooldowns. Missing prices, amounts below the minimum and rows edited during a check stay unchanged. Cancelling keeps completed changes. Nothing is submitted to Steam.
- Your edits stay in the review until you close it. **Copy price** copies the current unit price without the currency symbol. Paste it into **Buyer pays** in Steam and check the amount before confirming. If the wallet and display currencies differ, switch the display currency in Settings first. For unsupported wallet currencies, enter prices directly in Steam.
- **View in Steam** opens an individual skin or other unique item by asset ID. Verify its float and stickers. **Back to review** returns to your estimates and refreshes inventory if CS2 is still connected. OpenSkinVault never submits or confirms listings and cannot track their completion.
- **Export CSV** saves one row per item for the current selection or filter. **Storage units → Export all CSV** includes all fully loaded units. Files include location, item details, market, quote in the displayed currency and timestamp. Import asset IDs as text and trim leading tabs for exact matching.
- Expand an eligible skin in **Inventory** and choose **Equip**, team and loadout slot. The previous item in that slot will be replaced.
- Expand a supported container in **Inventory** and select **Open**. Pick a matching owned key if required. Check the IDs in the [separate confirmation window](docs/confirm-container.png). **Opening is irreversible.** OpenSkinVault does not purchase keys or request rentals. Terminals, special packages without a verified mapping and unknown containers are excluded.

These actions are experimental. Tests simulate the CS2 coordinator. If an operation is unconfirmed, check your inventory in CS2 before continuing. Demo mode allows CSV export and disables Steam mutations.

Collection and container mappings use public [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API) metadata. Run `node scripts/item-index.cjs` to refresh them before building. Inventory actions follow the [CS2 message IDs](https://github.com/SteamDatabase/Protobufs/blob/master/csgo/econ_gcmessages.proto) and [protobuf fields](https://github.com/SteamDatabase/Protobufs/blob/master/csgo/base_gcmessages.proto).

## Screenshots

[![Steam Market review with unit prices, fees and estimated Steam Wallet proceeds for a sample inventory](docs/steam-listings.png)](docs/steam-listings.png)

| [Storage units](docs/storage.png) | [Inside a unit](docs/unit.png) |
| --- | --- |
| [![Six storage units with their capacity, value and weekly change](docs/storage.png)](docs/storage.png) | [![A unit with grouped items, price timestamps and Move out controls](docs/unit.png)](docs/unit.png) |
| [**Inventory**](docs/inventory.png) | [**Price history**](docs/history.png) |
| [![Loose items and available storage slots](docs/inventory.png)](docs/inventory.png) | [![Seven-day chart and individual unit changes](docs/history.png)](docs/history.png) |

## Dark mode and portfolio tools

[![Overview in dark mode with storage totals and daily changes](docs/overview-dark.png)](docs/overview-dark.png)

[Profit & loss](docs/profit-loss.png) · [Price alerts](docs/price-alerts.png) · [Background transfers](docs/move-background.png) · [Trade-up history](docs/trade-history.png)

## Trade Ups

[![Trade-up calculator with demo prices](docs/trade-ups.png)](docs/trade-ups.png)

Open **Trade Ups** in demo mode to experiment with sample prices and a limited set of outcomes. Clear the example to try a five-item Covert contract.

1. With Steam connected, select eligible skins from Inventory or loaded storage units. The first skin sets the rarity and StatTrak type. Standard contracts take ten skins, Covert contracts take five. Collections without a mapped upgrade are excluded.
2. Select a price source to estimate cost, outcome prices and profit in the selected display currency. The Builder can show values before or after selling fees. The simulator normalizes each input float within its wear range, averages those values and scales the result to each output range. Each input gets an equal share, split across the next tier of its collection. Rare finishes use the same approximation and phases share a market listing. Actual odds, wear and sale prices may differ. Missing quotes suppress expected profit.
3. **Withdraw** moves one stored skin into Inventory immediately. Verify it and select it again if its ID changed. **Review trade-up** lists the exact IDs and floats. Read the warning, check the box and continue to the separate confirmation window. Check the Steam ID, skin names, floats and item IDs before committing. Cancel is the default. Escape or closing the window cancels. A catalog change requires a fresh review.

[Preview the final confirmation with example items](docs/trade-confirmation.png)

**The final Consume action is irreversible.** CS2 exchanges the selected skins for one random item. Customizations and Souvenir status can be lost. Cancelling a contract does not undo earlier withdrawals. If the result is unknown, check your inventory in CS2 and reconnect. OpenSkinVault never retries a contract automatically.

The tab caches public [CSGO-API](https://github.com/ByMykel/CSGO-API) collection metadata for 24 hours. Outcome prices use existing local market data. Execution is experimental and tested with a simulated coordinator.

**Trade Ups → Profit finder** checks owned skins in Inventory and loaded storage units. It excludes locked, equipped, customized and Souvenir items. Select a market, location, rarity and minimum probability of profit. Sort up to 50 suggestions by expected profit, ROI or chance of profit. **Load in builder** replaces your selection. It never withdraws skins or submits a contract.

Profit finder deducts each possible output’s estimated public sale fee before calculating expected profit, ROI, chance of profit and worst result. It uses full input prices and shows the probability-weighted **Avg. fee**. Loading a suggestion enables the same fee calculation in Builder. A positive estimate can still mean a loss on a single contract.

| Market | Estimated seller fee |
| --- | --- |
| Steam | Existing Steam and game fee calculator |
| [CSFloat](https://csfloat.com/sell) | 2% |
| [BUFF163](https://cspriceapi.com/markets/buff163) | 1.5% since the April 2026 fee change |
| [Skinport](https://skinport.com/faq) | 8%, reduced to 6% [from €1,000](https://skinport.com/blog/reduced-fee-high-tier-items) |
| [CS.MONEY Market](https://cs.money/tos/) | 5%, reduced to 3% from US$1,000 |

These estimates exclude withdrawals, private sales and promotions. Catalog prices can differ from actual sale prices. Fees are rounded up per sale to the next cent or fen using the catalog’s exchange rates. BUFF163 prices are converted back to yuan from USD quotes. The finder skips contracts with incomplete prices. Currency conversion, fee rounding and marketplace-specific limits can affect the actual payout.

**No shared items** works across all matching results before the 50-row display limit. In your chosen sort order, it keeps a contract only when none of its asset IDs has already been used. Identically named copies with different IDs remain eligible. **Combined expected profit** sums the displayed contracts only. This selection favors the first matches in the ranking and may miss a higher combined total.

**Portfolio Optimizer** compares groups of profitable contracts with no shared item IDs. It first calculates the Deep Scan baseline in expected-profit order using the same market, sale fees, prices and minimum chance. It then searches for the best combined expected profit, including up to four extra passes that exchange compatible items between contracts and try unused items within a total limit of 120,000 combinations. Sorting only changes the display order. Totals include the entire selected group, including additional pages.

Choose **Max Profit** for the highest total net expected profit. **Max ROI** maximizes expected profit divided by total input cost. A group's return is a cost-weighted average, so this often selects one contract. **Low Risk** minimizes the probability of at least one losing contract among positive-EV choices. Break-even outcomes do not count as losses. Risk assumes independent outcomes and differs from the probability of an overall loss. Ties favor higher combined expected profit. The three strategies are alternatives and may use the same items.

Enable **Cross-Market Optimizer** to keep input costs on the selected market and compare sale proceeds for each possible outcome across available price catalogs. The comparison uses the same strategy on the selected market alone. Steam Wallet proceeds are excluded from cross-market sales by default and can be included as credit. If Steam is the input market its single-market reference still uses Steam Wallet. Expand a contract to see where each possible result has the best estimated payout. Loading it into Builder keeps cross-market pricing. Withdrawals, trading restrictions, market depth and price changes can affect realizable proceeds. No sale is placed.

The optimizer splits independent groups and uses branch and bound. If it hits the work limit it shows the best group found so far, at least as good as the Deep Scan baseline for Max Profit under the same pricing. Even a complete optimization covers only the checked combinations with full pricing. Different markets can reuse the same items, so their totals cannot be added.

**Quick scan** checks up to 12,000 combinations using price and normalized wear. **Deep Scan** keeps those results and checks up to 60,000 combinations in total. It enumerates small groups and searches larger groups for profitable mixes across collections and wear ranges. It checks final outcomes using the exact input floats. Both modes can miss contracts when the search is limited. Switch back to Quick scan to stop a deep scan.

**Trade Ups → History** shows new contracts confirmed through OpenSkinVault on this device. Expand a result to see the consumed items, asset IDs, floats and pattern seeds when available. The local `trade-ups.sqlite` file keeps each Steam account's records separate. Earlier contracts are not imported. Price history backups exclude this file.

## How to read the numbers

**Settings → Display currency** supports EUR (default), USD, GBP, PLN, RUB, TRY, CNY, BRL and CAD. The app remembers your choice on this device. It uses [CSGO Trader exchange rates](https://prices.csgotrader.app/latest/exchange_rates.json) and shows the rate and its timestamp in Settings. It checks hourly and falls back to EUR with a notice if no valid rate from the last 36 hours is available.

Quotes and price histories stay in EUR. OpenSkinVault applies one rate to every point on a chart so the percentage change reflects the portfolio, excluding currency fluctuations. This preference leaves the Steam Wallet currency unchanged. [Steam uses USD in Türkiye](https://help.steampowered.com/en/faqs/view/2720-4EC7-B95A-1D2A).

- **Settings → Primary market** sets the default for item prices, storage totals and charts on this device. Hover over or focus a price to compare offers. The values are before fees and may differ from cash proceeds.
- **Price history → Market** switches the chart independently of the default. Each account, market and storage unit has a separate time series. Each market also has its own total across all units. Background valuations use the last synced holdings. A new series starts with local observations, with no backfilled prices.
- **Storage value** includes the contents of storage units. The **Inventory** view lists loose items separately.
- **Settings → Steam price source → Smart Hybrid** is the default unless you previously saved another mode. It starts with sales estimates, groups matching names across loose items and storage units and ranks them by catalog price times quantity. It checks the largest holdings until the selected names cover at least 80% of the catalog value. The confirmation percentage uses the current priced portfolio value, including cached Steam listings less than 24 hours old. This share can differ from the 80% selection target. Each mode keeps a separate history.
- **Bulk sales (fast)** loads a public [CSGO Trader catalog](https://prices.csgotrader.app/latest/steam.json) during the initial inventory scan and matches all items locally. It uses 24-hour sales first, then 7, 30 or 90 days if needed. Item rows show the period. **≈** marks sale-based estimates. This mode sends no individual Steam price requests.
- **Lowest listings** checks the lowest Steam Community Market offer for every market name in EUR before fees. Direct quotes replace estimates item by item. The confirmed listing history remains available in this mode.
- **A dash** means the app lacks enough data. A missing quote or an incomplete unit can prevent a total from being recorded. Empty units can have a real zero value.
- **Markets** lets you compare Steam, CSFloat, BUFF163, Skinport and CS.MONEY for all storage units, one unit or loose items. OpenSkinVault reads public catalogs via CSGO Trader. Market names identify data sources. Paid placements are separate and disabled by default. No market sign-in or API key is needed. The data is matched locally and converted from USD to EUR. Coverage varies, so use **Only items priced on all markets** for comparable totals. Alternative listings never enter Steam history.
- **Markets → Price alerts** lets you add, pause or delete up to 100 rules per account. Pick an owned item, market, direction and target. Targets are converted to EUR cents at creation. New quotes trigger a desktop notification when the price crosses the threshold, at most once per hour per rule. The first quote sets a baseline. Steam alerts follow the mode chosen when adding the rule. Smart Hybrid alerts can use both estimates and confirmed listings. Monitoring runs with a loaded inventory, including in the tray. Check OS notification settings if alerts are muted.
- **Changes** include both price movements and changes in item quantities. An asterisk (*) marks a partial catalog total. The app records the number of items priced with each observation. It skips comparisons between partial valuations with different coverage counts. A 7-day comparison needs a recorded value from about a week ago.

<details>
<summary>Refresh intervals and Steam rate limits</summary>

OpenSkinVault checks the public [sales catalog](https://prices.csgotrader.app/latest/steam.json) and [exchange rates](https://prices.csgotrader.app/latest/exchange_rates.json) once an hour while a portfolio is loaded. Smart Hybrid shows the catalog modification time and download time separately. If either file is more than 36 hours old, estimates expire. **Smart Hybrid** and **Lowest listings** share the following limits.

Steam checks start eight seconds apart. After 20 quick, valid responses the interval can gradually fall to six seconds. Slow responses and failures increase it. HTTP 429 or 403 doubles the current interval up to two minutes and pauses the queue. Repeated HTTP 429 responses pause direct checks for 1, 2, 4 and then 6 hours. OpenSkinVault respects longer Retry-After headers and saves the interval and cooldown across restarts. Catalog updates continue during a pause. These are local settings. Valve may still limit requests.

The queue uses the value of all copies of an item across storage and inventory. High-priced items and large stacks get earlier checks. Lowest listings also gives visible items priority for up to three consecutive turns. The last confirmed Steam unit price sets the minimum time between checks.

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

After the first sync, OpenSkinVault releases its CS2 Game Coordinator connection after two minutes without an inventory action. An active transfer or confirmation keeps the connection open. The Steam login can stay active for Market access. Browsing, price checks, alerts and history use the last synced holdings, even while playing. Changes made in the game or on Steam appear after the next inventory sync.

**Cached inventory** shows when the holdings were last read, separately from price timestamps. Choose **Refresh** to sync now. Moves and other inventory operations reconnect and check the current items before proceeding. If the game is busy or a sync fails, try again after checking Steam. The app does not queue the operation for later.

Remembered profiles store the latest complete inventory and storage contents locally as `profiles/<Steam ID>/inventory-v1.json`. With a valid snapshot the app can start tracking prices without signing in to Steam or starting CS2. A session-only inventory stays in memory.

The SQLite database stores quotes and account-specific value history. Optional remembered sign-in uses Electron's `safeStorage`. **Settings → Sign out** clears the remembered login and keeps your history.

| System | Default profile folder |
| --- | --- |
| Windows | `%APPDATA%\OpenVault CS2` |
| Linux | `~/.config/OpenVault CS2` or `$XDG_CONFIG_HOME/OpenVault CS2` |
| macOS | `~/Library/Application Support/OpenVault CS2` |

The app contacts Steam for sign-in, inventory and public market prices. It fetches item metadata from [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API) and artwork from Steam's content servers. It downloads the same public files from CSGO Trader for everyone. Matching happens locally without sending your Steam account or inventory to CSGO Trader. No OpenSkinVault cloud account is required.

While tracking an inventory, the background service also fetches the [public Skinport sales catalog](https://docs.skinport.com/sales/history) in EUR. This request contains no item names or account identifiers. The app caches the sales medians and volumes locally for one hour and falls back to peer medians if sales data is unavailable.

### Comparing valuations

[![Original and adjusted storage values over 30 days using a sample inventory](docs/paired-history.png)](docs/paired-history.png)

For every loaded storage unit and the combined portfolio, the app saves matching original and realistic amounts with the same timestamp and coverage. Recording runs in the background at initial load, on catalog updates and every 15 minutes while tracking is active, even in original mode. These samples are separate for each profile, market and selected Steam source. They are included in backups. Older backups still import their original data.

In **Price history**, enable **Realistic valuation** to see green adjusted and dashed amber original lines. Hover over the chart to see both totals and the difference for that instant. Two samples are needed to draw the lines. Disable the option to see the full original history, including records from before paired recording started. No estimates are reconstructed for earlier periods.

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

### Preparing release notes for all platforms

Public releases use the `v0.1.x` series, with `v0.1.4` following `v0.1.3`. Use the plain version (`0.1.0`) in package metadata and update manifests. Reserve the `v` prefix for Git tags and display. For local tests before a release, append `-preview.N` to the upcoming version so the updater can still offer the public build.

Keep changes in [Unreleased](CHANGELOG.md#unreleased). When cutting a release, leave that heading empty and move its entries under `## [version] - YYYY-MM-DD` using the package version and UTC publication date. Run `node scripts/release-notes.cjs` after the version bump. Use its output as the GitHub release description. The app reads that description. The website imports the same headings and bullets on the next release snapshot refresh and manual deployment.

### Publishing a desktop update

1. Run the tests and packaging checks. Push the reviewed commit to main and wait for all four desktop jobs to pass.
2. Download artifacts from that exact run with `gh run download <run-id> --dir out/release-artifacts`. Use a fresh directory. Run `node scripts/assemble-release.cjs` to validate the manifests and generate a combined `SHA256SUMS.txt` in `out/release-<version>`.
3. Draft the release for that commit with the tag `v<version>` and the reviewed notes. Attach all eight files. Verify GitHub's uploaded digests against the local files before publishing as a stable release.
4. Check downloads with `node scripts/check-update-redirects.cjs v<version>` and refresh the website snapshot.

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
