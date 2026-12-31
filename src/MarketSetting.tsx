import { useState } from 'react';
import { Store } from 'lucide-react';
import { tr } from './i18n';

const key = 'openvault.marketWindow';
type Target = 'embedded' | 'external';
let target: Target = 'embedded';
let temporary = false;
try {
  if (localStorage.getItem(key) === 'external') target = 'external';
} catch { /* The in-app view is the default even without storage. */ }

export function marketTarget() { return target; }

export function MarketSetting() {
  const [value, setValue] = useState(target);
  function change(next: string) {
    target = next === 'external' ? 'external' : 'embedded';
    try {
      localStorage.setItem(key, target);
      temporary = false;
    } catch { temporary = true; }
    setValue(target);
  }
  return (
    <div className="setting">
      <Store />
      <div>
        <strong>{tr('Open Steam Market in')}</strong>
        <p>{tr('The built-in Market uses your connected Steam account. Your browser signs in separately.')}</p>
        {temporary && <p role="status">{tr('This preference only applies until you close the app.')}</p>}
      </div>
      <select aria-label={tr('Open Steam Market in')} value={value} onChange={e => change(e.target.value)}>
        <option value="embedded">OpenSkinVault</option>
        <option value="external">{tr('External browser')}</option>
      </select>
    </div>
  );
}
