# Signing desktop releases

Signing is opt-in. The public alpha.5 installer remains unsigned and its macOS images use ad hoc signatures. The workflow never publishes a release or changes an existing asset.

## Before signing

1. Obtain a trusted publisher identity from your provider. This workflow does not enroll you or purchase certificates.
2. In GitHub **Settings → Environments**, protect `release-win` and `release-mac` with a deployment branch rule for the `main` branch only and a required reviewer. Create just the environments you intend to use. Check the commit, dependencies and workflow before approving each job. See [GitHub environment protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
3. Store the secrets below **only** in the corresponding protected environment. Keep `desktop-checks` empty. Use GitHub's secret form or a secure stdin prompt. Never put signing keys, passwords or base64 strings in source control, build variables, shell history, chat or tickets. Base64 is reversible.
4. Use a new application version for the first signed release. Keep the publisher identity consistent across future updates.

## Windows x64

Set `WIN_PUBLISHER_NAME` to the signing certificate's exact subject common name. Choose one method.

| Method | Configuration |
| --- | --- |
| Hardware token or Windows key provider on a local machine | Set local environment variables `WIN_SIGNING_PROVIDER=store`, `WIN_PUBLISHER_NAME` and `WIN_CERT_SHA1` (40-character certificate thumbprint without spaces). Install the provider's middleware and register the code-signing certificate in the Windows certificate store. Run the commands below under that Windows account. The thumbprint selects the certificate. Signatures use SHA-256. |
| Existing trusted PFX, if your issuer permits this | In `release-win`, set variable `WIN_SIGNING_PROVIDER=pfx` and `WIN_PUBLISHER_NAME`. Set secrets `WIN_CSC_LINK` (base64 of the PFX on one line) and `WIN_CSC_KEY_PASSWORD`. Never export a hardware-protected private key. |
| Microsoft Artifact Signing | In `release-win`, set variables `WIN_SIGNING_PROVIDER=azure`, `WIN_PUBLISHER_NAME`, `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`, `AZURE_TENANT_ID` and `AZURE_CLIENT_ID`. Set secret `AZURE_CLIENT_SECRET`. Use a validated Public Trust profile and grant the Entra application the certificate profile signer role at that profile only. |

Use [Microsoft's eligibility and enrollment guide](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) before creating an account. See [electron-builder v26 Windows signing](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/) for the provider configuration. Public Trust availability for individuals differs from that for organizations.

On a clean Windows x64 checkout with Node 24, PowerShell 7 and a configured local provider, run each command only after the previous one succeeds.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
node scripts/sign-release.cjs
```

The signing script checks the installed app payload and NSIS installer for a valid timestamped Authenticode signature and matching publisher. It also checks the update manifest and the packaged updater's publisher setting. Use the resulting installer, blockmap and `latest.yml` together. Signing an installer after packaging would invalidate update metadata. Signing does not guarantee that SmartScreen will suppress warnings.

## macOS Intel and Apple Silicon

Use an active Apple Developer Program membership for [Developer ID distribution](https://developer.apple.com/developer-id/) and a team App Store Connect API key authorized for notarization. See [Apple's notarization guide](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) and [electron-builder v26 notarization](https://www.electron.build/v26/docs/notarization/).

In `release-mac`, create these entries.

| Name | Type | Value |
| --- | --- | --- |
| `MAC_CSC_LINK` | Secret | Single-line base64 of a password-protected Developer ID Application .p12 with its private key |
| `MAC_CSC_KEY_PASSWORD` | Secret | Password for the .p12 |
| `APPLE_API_KEY_BASE64` | Secret | Single-line base64 of the App Store Connect team API .p8 file |
| `APPLE_TEAM_ID` | Variable | Developer team ID from the signing certificate |
| `APPLE_API_KEY_ID` | Variable | Key ID |
| `APPLE_API_ISSUER` | Variable | Team API issuer UUID |

Each architecture builds with hardened runtime. The app is notarized and stapled before packaging. The signed disk image is submitted separately and stapled after acceptance. The script checks the Developer ID, team, tickets and Gatekeeper assessments. Compute the published SHA-256 digest **after** stapling. Installation still requires opening the DMG and replacing the app.

## Run and verify

In **Actions → Desktop checks → Run workflow**, select `main` and `win`, `mac` or `both`. Push and default runs stay unsigned. Linux builds normally. The signing jobs fail if required configuration or verification is missing. Do not publish partial artifacts from a failed run.

Download the selected `signed-openvault-*` artifacts and the matching Linux artifact from the same commit. Test installation and an upgrade on clean systems before publishing, update the platform notices in the app, site and release notes to reflect actual signature status, then generate checksums from the final files.
