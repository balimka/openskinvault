'use strict';

// Called only for a trusted build after npm run build. Keep credentials out of
// the builder config: the builder can write the effective configuration to disk.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { load } = require('js-yaml');
const { installerName } = require('../electron/updates.cjs');
const { productName, version } = require('../package.json');

function signingConfig(platform, env) {
  function need(name, pattern) {
    const value = env[name];
    if (!value?.trim() || (pattern && !pattern.test(value))) throw Error('Missing or invalid ' + name);
    return value;
  }

  const base64 = /^[A-Za-z0-9+/]{64,}={0,2}$/;
  if (platform === 'darwin') {
    need('CSC_LINK', base64);
    need('CSC_KEY_PASSWORD');
    need('APPLE_API_KEY_BASE64', base64);
    need('APPLE_API_KEY_ID', /^[A-Z0-9]{10}$/);
    need('APPLE_API_ISSUER', /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
    return {
      forceCodeSigning: true,
      mac: {
        type: 'distribution',
        identity: need('APPLE_TEAM_ID', /^[A-Z0-9]{10}$/),
        hardenedRuntime: true,
        notarize: true,
      },
      dmg: { sign: true },
    };
  }
  if (platform !== 'win32') throw Error('Signing requires a native Windows or macOS runner');
  const provider = need('WIN_SIGNING_PROVIDER', /^(pfx|store|azure)$/);
  const publisherName = need('WIN_PUBLISHER_NAME');
  const win = { signExecutable: true, verifyUpdateCodeSignature: true };
  if (provider === 'azure') {
    need('AZURE_TENANT_ID');
    need('AZURE_CLIENT_ID');
    need('AZURE_CLIENT_SECRET');
    win.azureSignOptions = {
      publisherName,
      endpoint: need('AZURE_SIGNING_ENDPOINT', /^https:\/\/[a-z0-9-]+\.codesigning\.azure\.net\/?$/i),
      codeSigningAccountName: need('AZURE_SIGNING_ACCOUNT'),
      certificateProfileName: need('AZURE_SIGNING_PROFILE'),
    };
  } else {
    win.signtoolOptions = { publisherName, signingHashAlgorithms: ['sha256'] };
    if (provider === 'store') {
      win.signtoolOptions.certificateSha1 = need('WIN_CERT_SHA1', /^[a-f0-9]{40}$/i);
    } else {
      need('WIN_CSC_LINK', base64);
      need('WIN_CSC_KEY_PASSWORD');
    }
  }
  return { forceCodeSigning: true, win };
}

async function signWindows(config) {
  const { build, Platform, Arch } = require('electron-builder');
  await build({ config, targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), publish: 'never' });
  require('./check-release.cjs');
  const metadata = load(fs.readFileSync('out/win-unpacked/resources/app-update.yml', 'utf8'));
  assert.deepEqual([metadata.publisherName].flat(), [process.env.WIN_PUBLISHER_NAME],
    'The packaged updater must require the expected signer');
  execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    "$ErrorActionPreference = 'Stop'",
    "$files = @('out\\win-unpacked\\OpenSkinVault.exe', $env:OSV_INSTALLER)",
    'foreach ($file in $files) {',
    '  $s = Get-AuthenticodeSignature -LiteralPath $file',
    '  if ($s.Status -ne "Valid" -or !$s.TimeStamperCertificate -or',
    '      $s.SignerCertificate.GetNameInfo("SimpleName", $false) -cne $env:WIN_PUBLISHER_NAME) {',
    '    throw "Invalid signature, timestamp or publisher for $file"',
    '  }',
    '}',
  ].join('\n')], { stdio: 'inherit', env: { ...process.env, OSV_INSTALLER: path.resolve('out', installerName(version)) } });
}

async function signMac(config) {
  const { build, Platform, Arch } = require('electron-builder');
  const { APPLE_API_KEY_ID: keyId, APPLE_API_ISSUER: issuer, APPLE_TEAM_ID: team } = process.env;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'osv-sign-'));
  const key = path.join(temp, 'AuthKey_' + keyId + '.p8');
  try {
    fs.writeFileSync(key, Buffer.from(process.env.APPLE_API_KEY_BASE64, 'base64'), { mode: 0o600, flag: 'wx' });
    delete process.env.APPLE_API_KEY_BASE64;
    process.env.APPLE_API_KEY = key;
    // electron-builder notarizes and staples the app before assembling the signed image.
    await build({ config, targets: Platform.MAC.createTarget('dmg', Arch[process.arch]), publish: 'never' });
    const dmg = path.resolve('out', installerName(version, 'darwin', process.arch));
    const bundles = fs.globSync('out/mac*/' + productName + '.app');
    assert.equal(bundles.length, 1, 'Expected one packaged app in a clean build directory');
    const app = path.resolve(bundles[0]);
    const run = (tool, args) => execFileSync(tool, args, { stdio: 'inherit' });
    for (const file of [app, dmg]) {
      run('codesign', ['--verify', '--strict', '--deep', '-R',
        'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "' + team + '"', file]);
    }
    run('xcrun', ['stapler', 'validate', app]);
    run('spctl', ['--assess', '--type', 'execute', app]);
    const result = JSON.parse(execFileSync('xcrun', ['notarytool', 'submit', dmg,
      '--key', key, '--key-id', keyId, '--issuer', issuer, '--wait', '--output-format', 'json'], { encoding: 'utf8' }));
    assert.equal(result.status, 'Accepted', 'Disk image notarization failed: ' + result.id);
    run('xcrun', ['stapler', 'staple', dmg]);
    run('xcrun', ['stapler', 'validate', dmg]);
    run('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', dmg]);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function main() {
  const config = signingConfig(process.platform, process.env);
  if (config.win) await signWindows(config);
  else await signMac(config);
}

if (require.main === module) main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { signingConfig };
