import { tr } from './i18n';
import { useState } from 'react';
import { ArchiveRestore, Download, UserRoundPlus, UsersRound } from 'lucide-react';
import type { State } from './model';
import './personal.css';

type Runner = (run: () => Promise<void>, success?: string) => Promise<void>;
type Controls = { live: State; busy: boolean; act: Runner };
export function AccountTools({
  live, busy, act, add,
}: Controls & { add?: () => void }) {
  const others = (live.profiles ?? []).filter(p => p.id !== live.account?.id);
  const [picked, setPicked] = useState('');
  const [forget, setForget] = useState(false);
  const selected = others.find(p => p.id === picked) ?? others[0];
  const api = window.vault;
  if (!api || (!others.length && !live.account)) return null;
  const disabled = busy || (!live.account && !['offline', 'error'].includes(live.status));
  return (
    <div className={add ? 'setting profile-options' : 'profile-options'}>
      {add && <UsersRound />}
      <div>
        <strong>{tr('Steam profiles')}</strong>
        <p>{tr('Only one account tracks prices at a time. Use Remember me to keep an account for switching.')}</p>
        {live.account && !live.remembered && <p>{live.profiles?.some(p => p.id === live.account?.id)
          ? tr('Signing out also removes the previously saved login for this account.')
          : tr('This session will need another QR sign-in after switching.')}</p>}
        {selected && (
          <div className="profile-controls">
            <select aria-label={tr('Saved Steam account')} value={selected.id} disabled={disabled}
              onChange={event => { setPicked(event.target.value); setForget(false); }}>
              {others.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}
            </select>
            <button className="primary" disabled={disabled}
              onClick={() => void act(() => api.switchProfile(live.account?.id ?? null, selected.id))}>
              {tr('Switch account')}
            </button>
            {add && <button className="soft" disabled={disabled} onClick={() => setForget(!forget)}>
              {forget ? tr('Cancel') : tr('Forget')}
            </button>}
          </div>
        )}
        {selected && forget && add && (
          <div className="profile-controls">
            <p>{tr('Remove the saved login? Price history stays on this device.')}</p>
            <button className="soft" disabled={disabled} onClick={() => void act(async () => {
              if (live.selectedProfile === selected.id) await api.logout();
              else await api.forgetProfile(selected.id);
              setForget(false);
            })}>{tr('Confirm removal')}</button>
          </div>
        )}
      </div>
      {add && live.account && <button className="soft" disabled={disabled} onClick={() => void act(async () => {
        await api.switchProfile(live.account!.id, null);
        add();
      })}><UserRoundPlus size={16}/> {tr('Add account')}</button>}
    </div>
  );
}

export function HistoryFiles({ live, busy, act }: Controls) {
  const [message, setMessage] = useState('');
  const account = live.account?.id;
  function choose(restore: boolean) {
    if (!account || !window.vault) return;
    setMessage('');
    void act(async () => {
      const result = await window.vault!.historyFile(account, restore);
      if (result) setMessage(result.saved ? tr('Backup saved.') : tr('Records added: ') + result.added);
    });
  }
  return (
    <div className="setting history-files">
      <ArchiveRestore/>
      <div>
        <strong>{tr('Back up and restore')}</strong>
        <p>{account
          ? tr('Save all storage value observations and purchase prices for this account. The file contains your Steam ID and no sign-in credentials. Keep it private.')
          : tr('Connect a Steam account to back up its price history or merge a saved backup.')}</p>
        {message && <p role="status">{message}</p>}
      </div>
      <button className="soft" disabled={!account || busy} onClick={() => choose(false)}>
        <Download size={16}/> {tr('Back up')}
      </button>
      <button className="soft" disabled={!account || busy} onClick={() => choose(true)}>{tr('Restore')}</button>
    </div>
  );
}
