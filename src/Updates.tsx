import { useEffect, useState } from 'react';
import { ArrowDownToLine, RefreshCw, RotateCw } from 'lucide-react';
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

export function UpdateSetting({ info }: { info: AppUpdate }) {
  const [failed, setFailed] = useState(false);
  const { status, next, percent, notes, checkedAt } = info;
  const checking = status === 'checking';
  const available = status === 'available';
  const ready = status === 'ready';
  const downloading = status === 'downloading';
  const installing = status === 'installing';
  const mac = api?.platform === 'darwin';
  const text = {
    idle: 'Checks GitHub automatically every 4 hours.',
    current: 'You’re up to date.',
    disabled:
      api?.platform === 'linux' || api?.platform === 'darwin'
        ? 'Install new versions manually from OpenSkinVault releases on GitHub.'
        : 'Available in the installed Windows app.',
    checking: 'Checking GitHub for updates…',
    available: 'Version ' + next + ' is available.',
    downloading: 'Downloading ' + next + ' · ' + percent + '%',
    ready: mac
      ? 'Open the disk image, quit OpenSkinVault and drag the new app into Applications.'
      : 'Version ' + next + ' is ready. Restarting will disconnect Steam.',
    installing: mac ? 'Verifying the disk image…' : 'Verifying the installer and restarting…',
    error: 'Could not update OpenSkinVault.',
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
        <strong>App updates</strong>
        <p role="status">
          {failed ? 'Desktop connection unavailable.' : info.message || text}
          {checkedAt && status === 'current' && ' Last checked ' + timestamp(checkedAt) + '.'}
        </p>
        {downloading && <progress aria-label="Download progress" value={percent} max={100} />}
        {notes && (available || ready || downloading) && (
          <details>
            <summary>What’s new</summary>
            <p>{notes}</p>
          </details>
        )}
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
              ? 'Open disk image'
              : 'Restart & install'
            : available
            ? 'Download update'
            : checking
            ? 'Checking…'
            : 'Check for updates'}
        </button>
      )}
    </div>
  );
}
