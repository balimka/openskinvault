import { tr } from './i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, CornerDownLeft, Search, type LucideIcon } from 'lucide-react';
import './commands.css';

export type Command = {
  id: string;
  label: string;
  section: 'Pages' | 'Actions' | 'Storage units';
  icon: LucideIcon;
  detail?: string;
  keywords?: string;
  current?: boolean;
  run: () => void;
};

export function CommandMenu({ commands, disabled }: { commands: Command[]; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const mac = window.vault?.platform === 'darwin';
  useEffect(() => {
    if (disabled) {
      setOpen(false);
      return;
    }
    function shortcut(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.isComposing) return;
      if (e.code !== 'KeyK' && e.key.toLowerCase() !== 'k') return;
      if (document.querySelector('dialog[open]:not(.commands), select:open')) return;
      e.preventDefault();
      if (!e.repeat) setOpen((value) => !value);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [disabled]);
  return (
    <>
      <button
        className="command-trigger"
        aria-label={tr('Open command menu')}
        aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Search size={16} />
        <span>{tr('Commands')}</span>
        <kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
      </button>
      {open && !disabled && <Palette commands={commands} close={() => setOpen(false)} />}
    </>
  );
}

function Palette({ commands, close }: { commands: Command[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const normalize = (value: string) => value.toLocaleLowerCase(document.documentElement.lang);
  const words = normalize(query.trim()).split(/\s+/);
  const results = commands.filter((command) => {
    const text = normalize([command.label, command.keywords, command.section, command.id, tr(command.section)].join(' '));
    return words.every((word) => text.includes(word));
  });
  const index = Math.min(active, results.length - 1);
  const selected = results[index];
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector('input')?.focus();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [index, query]);
  function execute(command: Command) {
    dialog.current?.close();
    close();
    command.run();
  }
  return (
    <dialog
      ref={dialog}
      className="commands"
      aria-label={tr('Command menu')}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="command-search">
        <Search size={21} />
        <input
          role="combobox"
          aria-label={tr('Find a command or storage unit')}
          aria-expanded="true"
          aria-controls="command-results"
          aria-autocomplete="list"
          aria-activedescendant={selected ? 'command-' + index : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={tr('Search pages, actions or storage units…')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !selected) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!e.repeat) execute(selected);
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
            }
          }}
        />
        <button aria-label={tr('Close command menu')} onClick={close}>
          <kbd>Esc</kbd>
        </button>
      </div>
      <div className="command-list" id="command-results" role="listbox" aria-label={tr('Commands')}>
        {results.map(({ id, icon: Icon, section, label, detail, current }, i) => (
          <div key={id} role="presentation">
            {results[i - 1]?.section !== section && <div className="command-section">{tr(section)}</div>}
            <div
              className="command-option"
              id={'command-' + i}
              role="option"
              aria-selected={index === i}
              onMouseMove={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execute(results[i])}
            >
              <Icon size={18} />
              <span>{label}</span>
              {detail && <small>{detail}</small>}
              {current && <Check size={16} aria-label={tr('Current page')} />}
              {index === i && <CornerDownLeft size={16} />}
            </div>
          </div>
        ))}
        {!results.length && (
          <div className="command-empty" role="status">
            {tr('No matches. Try a page or storage unit name.')}
          </div>
        )}
      </div>
      <div className="command-footer">
        <kbd>
          <ArrowUp size={13} />
        </kbd>
        <kbd>
          <ArrowDown size={13} />
        </kbd>{' '}
        {tr('Navigate')}
        <kbd>
          <CornerDownLeft size={13} />
        </kbd>{' '}
        {tr('Open')} <kbd>Esc</kbd> {tr('Close')}
      </div>
    </dialog>
  );
}
