import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronUp, CircleAlert, CircleCheck, Minus, X } from 'lucide-react';
import { desktopMessage, tr } from './i18n';
import { count, type Item } from './model';

type Move = {
  items: Item[];
  from?: string;
  to?: string;
  batch: boolean;
};
type Result = { title: 'Transfer complete' | 'Transfer stopped' | 'Transfer interrupted'; message: string };
type Job = Move & { done: number; compact: boolean; stopping: boolean; result?: Result };
type Run = () => Promise<{ done?: number; message: string } | void>;
export type StartMove = (move: Move, run: Run) => void;

// Keep the request and subscription alive when a storage page unmounts.
export function useMoveProgress(act: (run: () => Promise<void>) => Promise<void>) {
  const [job, setJob] = useState<Job>();
  const result = job?.result;
  useEffect(() => {
    if (result?.title !== 'Transfer complete') return;
    const timer = setTimeout(() => setJob(current => current?.result === result ? undefined : current), 10000);
    return () => clearTimeout(timer);
  }, [result]);
  function patch(changes: Partial<Job>) {
    setJob(current => current && { ...current, ...changes });
  }
  const start: StartMove = (move, run) => {
    void act(async () => {
      const total = move.items.length;
      setJob({ ...move, compact: !move.batch, done: 0, stopping: false });
      const off = move.batch && window.vault?.onBatch((done, size) => {
        if (total === size) patch({ done });
      });
      try {
        const reply = await run();
        const done = reply?.done ?? total;
        patch({ done, result: {
          title: done === total ? 'Transfer complete' : 'Transfer stopped',
          message: reply?.message ?? 'Transfer confirmed by CS2.',
        } });
      } catch (error) {
        patch({ result: { title: 'Transfer interrupted',
          message: error instanceof Error ? error.message : 'Check your inventory.' } });
      } finally {
        if (off) off();
      }
    });
  };
  async function stop() {
    if (!job?.batch || job.stopping || job.result) return;
    patch({ stopping: true });
    try { await window.vault!.stopBatch(); }
    catch { setJob(current => current?.items === job.items ? { ...current, stopping: false } : current); }
  }
  return {
    start,
    active: !!job && !result,
    visible: !!job,
    view: job && <MoveProgress job={job} stop={stop} dismiss={() => setJob(undefined)}
      compact={value => patch({ compact: value })} />,
  };
}

function MoveProgress({ job, stop, compact, dismiss }: {
  job: Job; stop: () => void; compact: (value: boolean) => void; dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { done, items, result, stopping } = job;
  const total = items.length;
  const expanded = !result && !job.compact;
  useEffect(() => {
    const el = dialog.current;
    if (!expanded || !el) return;
    el.showModal();
    return () => el.close();
  }, [expanded]);
  if (result) {
    const success = result.title === 'Transfer complete';
    return (
      <div className={'move-dock move-result' + (success ? '' : ' incomplete')}>
        {success ? <CircleCheck size={21} /> : <CircleAlert size={21} />}
        <div role={result.title === 'Transfer interrupted' ? 'alert' : 'status'}>
          <strong>{tr(result.title)}</strong>
          <div>{desktopMessage(result.message)}</div>
        </div>
        <button onClick={dismiss} aria-label={tr('Dismiss result')}><X size={18} /></button>
      </div>
    );
  }
  const syncing = done === total;
  const title = syncing ? tr('Refreshing inventory…') : stopping ? tr('Stopping…') : tr('Moving items');
  const route = (job.from ?? tr('Inventory')) + ' → ' + (job.to ?? tr('Inventory'));
  const summary = (
    <span className="move-summary">
      <span className="move-heading"><ArrowLeftRight size={17} /><strong>{title}</strong>
        <b>{count(done)} / {count(total)}</b>
      </span>
      <span className="move-route" title={route}>{route}</span>
      <progress value={done} max={total} aria-label={tr('confirmed')} />
    </span>
  );
  if (!expanded) return (
    <button className="move-dock move-compact" onClick={() => compact(false)}
      title={tr('Show transfer details')} aria-label={tr('Show transfer details') + ' · ' + title + ' · ' + done + ' / ' + total}>
      {summary}<ChevronUp size={18} />
    </button>
  );
  const item = items[done];
  return (
    <dialog ref={dialog} className="inv-dialog move-dialog" aria-label={title}
      onCancel={event => { event.preventDefault(); compact(true); }}
      onClose={() => { if (dialog.current && !dialog.current.open) compact(true); }}>
      <div className="dialog-inner">
        <div className="section-title">
          <h2>{tr('Transfer')}</h2>
          <button className="icon-btn" onClick={() => compact(true)} aria-label={tr('Minimize transfer')}
            title={tr('Minimize transfer')}><Minus size={20} /></button>
        </div>
        {summary}
        {item && <div className="move-current"><strong>{item.name}</strong> <small>#{item.id}</small></div>}
        <div className="move-actions">
          {job.batch && <button className="soft" disabled={stopping || syncing} onClick={stop}>
            {stopping ? tr('Stopping…') : tr('Stop after this item')}
          </button>}
          <button className="primary" onClick={() => compact(true)}>{tr('Run in background')}</button>
        </div>
      </div>
    </dialog>
  );
}
