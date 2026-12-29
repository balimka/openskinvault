'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { signingConfig } = require('../scripts/sign-release.cjs');
const { getConfig, validateConfiguration } = require('app-builder-lib/out/util/config/config');
const fs = require('node:fs');
const { load } = require('js-yaml');

const dummy = 'A'.repeat(88);
const publisher = 'Test Publisher';
const profiles = {
  pfx: { WIN_SIGNING_PROVIDER: 'pfx', WIN_PUBLISHER_NAME: publisher,
    WIN_CSC_LINK: dummy, WIN_CSC_KEY_PASSWORD: 'dummy-password' },
  store: { WIN_SIGNING_PROVIDER: 'store', WIN_PUBLISHER_NAME: publisher, WIN_CERT_SHA1: 'A'.repeat(40) },
  azure: { WIN_SIGNING_PROVIDER: 'azure', WIN_PUBLISHER_NAME: publisher, AZURE_CLIENT_SECRET: 'dummy-password',
    AZURE_CLIENT_ID: 'client', AZURE_TENANT_ID: 'tenant', AZURE_SIGNING_ENDPOINT: 'https://weu.codesigning.azure.net/',
    AZURE_SIGNING_ACCOUNT: 'test', AZURE_SIGNING_PROFILE: 'test' },
  apple: { CSC_LINK: dummy, CSC_KEY_PASSWORD: 'dummy-password', APPLE_API_KEY_BASE64: dummy,
    APPLE_API_KEY_ID: 'ABC1234567', APPLE_TEAM_ID: 'ZYX1234567', APPLE_API_ISSUER: '00000000-0000-0000-0000-000000000000' },
};

test('unsigned builds keep their defaults and signing requires a complete identity', () => {
  const workflow = load(fs.readFileSync('.github/workflows/desktop.yml', 'utf8'));
  assert.equal(workflow.on.workflow_dispatch.inputs.signing.default, 'unsigned');
  assert.match(workflow.jobs.desktop.if, /refs\/heads\/main/);
  const { build } = require('../package.json');
  assert.equal(build.win.signExecutable, false);
  assert.equal(build.mac.identity, '-');
  assert.equal(build.mac.notarize, false);
  for (const [name, env] of Object.entries(profiles)) {
    for (const field of Object.keys(env)) {
      assert.throws(() => signingConfig(name === 'apple' ? 'darwin' : 'win32', { ...env, [field]: '' }),
        new RegExp(field));
    }
  }
  assert.throws(() => signingConfig('win32', { ...profiles.azure, AZURE_SIGNING_ENDPOINT: 'https://example.com' }));
});

for (const [name, env] of Object.entries(profiles)) {
  test('signed ' + name + ' config overrides package defaults and passes electron-builder validation', async () => {
    const options = signingConfig(name === 'apple' ? 'darwin' : 'win32', env);
    assert(!JSON.stringify(options).includes(dummy));
    assert(!JSON.stringify(options).includes('dummy-password'));
    const config = await getConfig(process.cwd(), null, options);
    await validateConfiguration(config, { isEnabled: false });
    assert.equal(config.forceCodeSigning, true);
    if (name === 'apple') {
      assert.equal(config.mac.identity, env.APPLE_TEAM_ID);
      assert.equal(config.mac.notarize, true);
      assert.equal(config.mac.hardenedRuntime, true);
      assert.equal(config.dmg.sign, true);
    } else {
      assert.equal(config.win.signExecutable, true);
      assert.equal(config.win.verifyUpdateCodeSignature, true);
      const provider = name === 'azure' ? config.win.azureSignOptions : config.win.signtoolOptions;
      assert.equal(provider.publisherName, publisher);
      assert.equal(config.win.executableName, 'OpenSkinVault');
    }
  });
}
