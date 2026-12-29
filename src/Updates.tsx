import { tr } from './i18n';
import { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, RefreshCw, RotateCw, X } from 'lucide-react';
import { useSupportLinks } from './Support';
import { timestamp, type AppUpdate } from './model';

const api = window.vault;

export function useUpdates() {
  const [info, setInfo] = useState<AppUpdate>({ status: 'disabled', version: '' });
  useEffect(() => {
    if (!api) return;
    let active = true;
    const off = api.onUpdate((update) => {
      active = false;
      setInfo(update);
    });
    api
      .getUpdate()
      .then((update) => {
        if (active) setInfo(update);
      })
      .catch(() => {});
    return () => {
      active = false;
      off();
    };
  }, []);
  return info;
}

const hiddenKey = 'openvault.hiddenUpdate';

export function UpdateNotice({ info, review, disabled }: {
  info: AppUpdate; review: () => void; disabled: boolean;
}) {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(hiddenKey); } catch { return null; }
  });
  const { status, next } = info;
  const key = status + ':' + next;
  const downloading = status === 'downloading';
  if (!next || (!downloading && status !== 'available' && status !== 'ready') || hidden === key) return null;
  function dismiss() {
    setHidden(key);
    try { localStorage.setItem(hiddenKey, key); } catch { /* Session-only dismissal. */ }
  }
  return (
    <div className="update-notice">
      <ArrowDownToLine size={20} aria-hidden="true" />
      {downloading ? (
        <strong>
          {tr('Downloading ')}OpenSkinVault v{next} · {info.percent}%
          <progress aria-label={tr('Download progress')} value={info.percent} max={100} />
        </strong>
      ) : <strong role="status">OpenSkinVault v{next} {status === 'ready'
        ? tr('is ready to install.') : tr('is available.')}</strong>}
      <button className="primary" onClick={review} disabled={disabled}>{tr('Review update')}</button>
      <button className="icon-btn" onClick={dismiss} aria-label={tr('Dismiss update notice')}>
        <X size={18} />
      </button>
    </div>
  );
}

export function UpdateSetting({ info }: { info: AppUpdate }) {
  const { visit, error } = useSupportLinks();
  const [failed, setFailed] = useState(false);
  const { status, next, percent, notes, checkedAt } = info;
  const checking = status === 'checking';
  const available = status === 'available';
  const ready = status === 'ready';
  const downloading = status === 'downloading';
  const installing = status === 'installing';
  const mac = api?.platform === 'darwin';
  const text = {
    idle: tr('Checks GitHub automatically every 4 hours.'),
    current: tr('You’re up to date.'),
    disabled:
      api?.platform === 'linux' || api?.platform === 'darwin'
        ? tr('Install new versions manually from OpenSkinVault releases on GitHub.')
        : tr('Available in the installed Windows app.'),
    checking: tr('Checking GitHub for updates…'),
    available: tr('Version ') + 'v' + next + tr(' is available.'),
    downloading: tr('Downloading ') + 'v' + next + ' · ' + percent + '%',
    ready: mac
      ? tr('Open the disk image, quit OpenSkinVault and drag the new app into Applications.')
      : tr('Version ') + 'v' + next + tr(' is ready. Restarting will disconnect Steam.'),
    installing: mac ? tr('Verifying the disk image…') : tr('Verifying the installer and restarting…'),
    error: tr('Could not update OpenSkinVault.'),
  }[status];
  async function run() {
    if (!api) return;
    setFailed(false);
    try {
      if (ready) await api.installUpdate();
      else if (available) await api.downloadUpdate();
      else await api.checkUpdate();
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className="setting app-update">
      <ArrowDownToLine />
      <div>
        <strong>{tr('App updates')}</strong>{' '}
        {info.version && <span className="current-version">v{info.version}</span>}
        <p role="status">
          {failed ? tr('Desktop connection unavailable.') : info.message ? tr(info.message) : text}
          {checkedAt && status === 'current' && tr(' Last checked ') + timestamp(checkedAt) + '.'}
        </p>
        {downloading && <progress aria-label={tr('Download progress')} value={percent} max={100} />}
        {status !== 'disabled' && (
          <div className="auto-download">
            <button type="button" className="switch" role="switch" aria-checked={!!info.automatic}
              aria-label={tr('Download updates automatically')} aria-describedby="auto-description"
              disabled={installing} onClick={async () => {
                setFailed(false);
                try { await api?.setAutomaticDownloads(!info.automatic); }
                catch { setFailed(true); }
              }}><span /></button>
            <div>
              <b>{tr('Download updates automatically')}</b>
              <p id="auto-description">{tr('Checks at startup and every 4 hours. You choose when to install.')}</p>
            </div>
          </div>
        )}
        {notes && (available || ready || downloading) && (
          <details>
            <summary>{tr('What’s new')}</summary>
            <p>{notes.split(/\r?\n/).map(line => {
              const heading = /^### (Added|Changed|Fixed|Removed|Security)$/.exec(line);
              return heading ? tr(heading[1]) : line.replace(/^- /, '• ');
            }).join('\n')}</p>
          </details>
        )}
        <button className="link" onClick={() => void visit('changelog')}>
          {tr('Official changelog')} <ArrowUpRight size={14} />
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
      {status !== 'disabled' && !downloading && !installing && (
        <button className={available || ready ? 'primary' : 'soft'} onClick={run} disabled={checking}>
          {ready ? (
            <RotateCw size={16} />
          ) : available ? (
            <ArrowDownToLine size={16} />
          ) : (
            <RefreshCw size={15} />
          )}
          {ready
            ? mac
              ? tr('Open disk image')
              : tr('Restart & install')
            : available
            ? tr('Download update')
            : checking
            ? tr('Checking…')
            : tr('Check for updates')}
        </button>
      )}
    </div>
  );
}
