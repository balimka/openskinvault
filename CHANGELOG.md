# OpenSkinVault changelog

[Published releases](https://openskinvault.com/changelog/) · [Downloads](https://github.com/balimka/openskinvault/releases)

The entries under Unreleased describe the development build. Dates refer to publication in UTC.

## [Unreleased]

## [0.1.4] - 2026-12-31

### Added

- Cached inventory shows when items were last synced. Remembered profiles reopen from the last complete local snapshot.
- Inventory and storage units flag unusually high prices across markets. Markets shows the difference for all copies compared with the median on other markets.
- Price history compares original quotes and adjusted estimates for each storage unit and all units combined. New backups include both series. To see history from before this update, turn off Realistic valuation.

### Changed

- After two minutes without inventory actions, OpenSkinVault releases the CS2 connection. Prices, alerts and history continue using the last synced holdings. Refresh or an inventory action reconnects and checks the items.
- Realistic valuation is on by default. It adjusts unusually high quotes using recent sales where available on Skinport or the median on other markets. Listing drafts and price alerts keep the original quotes. Switch modes in Settings, Markets or Price history.

### Fixed

- A late catalog update no longer causes the next 15-minute history sample to be skipped.

## [0.1.3] - 2026-12-31

### Added

- Open Steam Market inside OpenSkinVault or choose an external browser in Settings. The built-in view asks Steam to sign in with the connected account and keeps the Market session in memory. Steam Guard may still be required.
- Edit buyer prices beside Steam MultiSell. See estimated fees and proceeds per item and for the batch, then use Copy price to paste each amount into Steam.
- Adjust a unit price by 0.01 or lower the current batch or all selected prices by 0.01 at once.
- Use Steam lowest −0.01 to check current listings and set draft prices one minor currency unit below the lowest offer. This can raise or lower a draft. Checks show progress, respect Steam cooldowns and can be cancelled.
- Find @OpenSkinVault on X in Support.

### Fixed

- When inventory refreshes, remove unavailable copies from the review without replacing them. Keep edited prices for the remaining copies.
- Keep manual edits during a price check, even when background quotes change. Unsupported wallet currencies now show a manual entry prompt.

## [0.1.2] - 2026-12-29

### Added

- Search Inventory and loaded storage units for positive expected-value trade-ups. Choose Quick scan or Deep Scan and load a suggestion into Builder for manual review.
- Compare independent groups of contracts with Portfolio Optimizer. Choose Max Profit, Max ROI or Low Risk. Each item is used at most once per group.
- Compare net proceeds for each possible outcome with Cross-Market Optimizer. One market sets the input cost. Steam Wallet credit is optional.
- Filter Profit & loss by whether an average purchase price is recorded.
- Start with a skippable walkthrough in eight languages. Replay it from the home screen or Settings.

### Changed

- Portfolio Optimizer checks up to 120,000 combinations, including swaps between compatible contracts and up to four passes over unused items. The app flags incomplete searches.
- Profit finder deducts estimated sale fees on all five markets. Withdrawal fees are excluded. Positive expected profit can still mean a loss.
- Choose Steam sign-in or a clearly labeled demo when signed out. Saved sessions reconnect without opening the demo.

### Security

- Windows packages are unsigned. The macOS disk images contain ad hoc signed apps without Apple notarization. Verify your download against SHA256SUMS.txt.

## [0.1.0] - 2026-12-29

### Added

- Move selected items directly between two storage units using one free inventory slot.
- Minimize an active transfer, track progress across pages and receive a desktop notification when the app is in the background.
- Back up and merge storage value history and purchase costs for a single Steam account.
- Track profit and loss against the purchase costs you enter for individual items or multiple copies.
- Set price alerts for owned items and receive desktop notifications when a price crosses your target.
- Review confirmed trade-ups recorded on this device, including the inputs and the received item.
- Compare prices and keep separate histories for two additional markets.
- Switch between remembered Steam profiles. Only the active account refreshes.
- Choose a light, dark or system theme and switch between eight interface languages.

### Changed

- Smart Hybrid now starts with bulk estimates and checks the highest-value holdings on Steam. Saved price modes stay unchanged.
- Use shorter public version numbers starting with v0.1.0. The window title and Settings show the current version.
- Review release notes in Settings and optionally download updates automatically. You choose when to install.
- Show a desktop notification when a new release is detected while the window is hidden or minimized.
- Keep market names on price data and source controls, with no promotional placement.

### Fixed

- Recheck item locations before transfers and keep local move diagnostics for interrupted batches.
- Exclude CS2 placeholder records from inventory values, slot counts and item actions while keeping genuine copies and trade-locked items.
- Keep purchase price edits tied to the copies you reviewed and prevent price alerts from silently switching items after a refresh.
- Check fresh cached listing prices when switching accounts or returning to Steam listings.
- Remove the saved login for the active account on sign-out even after a one-time QR login.

### Security

- Windows packages are unsigned. The macOS disk images contain ad hoc signed apps without Apple notarization. Verify your download against SHA256SUMS.txt.

## [0.1.0-alpha.5] - 2026-12-28

### Changed

- Renamed OpenVault to OpenSkinVault while keeping the existing profile, price history and update filenames.
- Added optional donations and support controls. New material uses the OpenSkinVault Source Available License.

### Fixed

- Changed the Windows executable name to address a Windows 11 launch failure. Check your startup preference after updating.

## [0.1.0-alpha.4] - 2026-12-28

### Added

- Added nine display currencies, a command menu, trade lock indicators and trade-up result details.
- Added Steam MultiSell preparation and fee estimates. Sales are confirmed in Steam.

### Changed

- Made bulk Steam sales the default source and kept their history separate from individual listings.

## [0.1.0-alpha.3] - 2026-12-27

### Added

- Added Linux and macOS previews and update checks in packaged builds.
- Added three-market comparison and separate price histories, storage renaming, batch moves and CSV export.
- Added trade-ups, equipping skins and opening supported containers.

## [0.1.0-alpha.1] - 2026-12-27

### Added

- Released the portable Windows preview with storage search, Steam prices in euros, local value history and tray tracking.
