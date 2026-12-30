// Public links only. This file is shipped with each project. No remote configuration.
const donations = {
  github: 'https://github.com/sponsors/balimka',
  paypal: 'https://www.paypal.me/balimka',
  kofi: 'https://ko-fi.com/balimka',
  bitcoin: '', // public HTTPS payment page, e.g. a BTCPay donation page
};
const sponsor = { enabled: false, name: '', url: '', affiliate: false };

export function publicLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function campaign(config = sponsor) {
  const url = publicLink(config.url);
  const name = typeof config.name === 'string' ? config.name.trim() : '';
  if (config.enabled !== true || !url || !name || name.length > 40) return null;
  return { name, url, affiliate: config.affiliate === true };
}

export const giving = [
  { id: 'kofi', label: 'Ko-fi', url: donations.kofi },
  { id: 'github', label: 'GitHub Sponsors', url: donations.github },
  { id: 'paypal', label: 'PayPal', url: donations.paypal },
  { id: 'bitcoin', label: 'Bitcoin', url: donations.bitcoin },
].filter(item => publicLink(item.url));

const repo = 'https://github.com/balimka/openskinvault';
const links = new Map([
  ['support', 'https://openskinvault.com/#support'],
  ['changelog', 'https://openskinvault.com/changelog/'],
  ['x', 'https://x.com/OpenSkinVault'],
  ['repo', repo],
  ['feedback', repo + '/issues'],
  ['contribute', repo + '/pulls'],
  ...giving.map(item => [item.id, item.url]),
]);

export function resolveLink(id) {
  if (id === 'sponsor') return campaign()?.url ?? null;
  return links.get(id) ?? null;
}
