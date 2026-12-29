import languages from '../electron/languages.json' with { type: 'json' };

export { languages };
export type Language = keyof typeof languages;
type Messages = Readonly<Record<string, string>>;
const dictionaries: Partial<Record<Language, Messages>> = { en: {} };

// Vite bundles each language separately. Validate the code before loading
// the local file so an invalid preference cannot select an arbitrary path.
export async function loadLanguage(language: Language, load = importMessages) {
  if (readLanguage(language) !== language) throw Error('Unsupported language');
  if (!dictionaries[language]) dictionaries[language] = await load(language);
}

async function importMessages(language: Language): Promise<Messages> {
  const data = await import(`../electron/locales/${language}.json`);
  return data.default;
}

export type Theme = 'light' | 'dark' | 'system';

export function readLanguage(value: string | null): Language {
  return typeof value === 'string' && Object.hasOwn(languages, value) ? value as Language : 'en';
}

export function readTheme(value: string | null): Theme {
  return value === 'dark' || value === 'system' ? value : 'light';
}

export function resolvedTheme(theme: Theme, prefersDark: boolean) {
  return theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
}

// Only UI keys are translated. Keep the spaces around inline JSX fragments.
export function translate(message: string, language: Language) {
  const key = message.trim();
  const messages = dictionaries[language];
  return messages && Object.hasOwn(messages, key) ? message.replace(key, () => messages[key]) : message;
}

// Match complete app messages before inserting dynamic values. A name or ID
// is never looked up as interface copy or parsed as a second template.
export function translateDesktop(message: string, language: Language) {
  const text = message.replace(/^Error invoking remote method 'vault:[^']+': Error: /, '');
  if (language === 'en') return text;
  const format = (key: string, values: Record<string, string>) =>
    translate(key, language).replace(/\{(\w+)\}/g, (token, k) => Object.hasOwn(values, k) ? values[k] : token);
  const opened = /^Container opened\. Received (.+) #(\d+)\.$/s.exec(text);
  if (opened) return format('Container opened. Received {name} #{id}.', {
    name: opened[1] === 'item' ? translate('item', language) : opened[1], id: opened[2],
  });
  const disconnected = /^Disconnected after (\d+) confirmed moves\. Check your inventory\.$/.exec(text);
  if (disconnected) return format('Disconnected after {count} confirmed moves. Check your inventory.', { count: disconnected[1] });
  const changed = /^Item location changed after (\d+) confirmed moves\.$/.exec(text);
  if (changed) return format('Item location changed after {count} confirmed moves.', { count: changed[1] });
  const moves = /^(\d+) of (\d+) moves confirmed\.(?: (.+))?$/s.exec(text);
  if (moves) {
    const count = format('{done} of {total} moves confirmed.', { done: moves[1], total: moves[2] });
    const reason = moves[3];
    if (!reason) return count;
    const stopped = /^Withdrawal of #(\d+) stopped\. (.+) Check the source unit and Inventory\. No deposit sent\.$/s.exec(reason);
    if (stopped) return count + ' ' + format('Withdrawal of #{id} stopped. {reason} Check the source unit and Inventory. No deposit sent.', {
      id: stopped[1], reason: translate(stopped[2], language),
    });
    const partial = /^Withdrawal of #(\d+) confirmed\. Deposit unconfirmed\. (.+) Check Inventory and destination #(\d+)\. No automatic retry\.$/s.exec(reason);
    if (partial) return count + ' ' + format('Withdrawal of #{id} confirmed. Deposit unconfirmed. {reason} Check Inventory and destination #{destination}. No automatic retry.', {
      id: partial[1], reason: translate(partial[2], language), destination: partial[3],
    });
    return count + ' ' + translate(reason, language);
  }
  const unknown = /^Trade-up result unknown\. (.+) Check CS2, then sign out and reconnect\. No automatic retry\.$/.exec(text);
  if (unknown) {
    const item = /^CS2 returned item #(\d+), but inventory changes are unconfirmed\.$/.exec(unknown[1]);
    return format('Trade-up result unknown. {reason} Check CS2, then sign out and reconnect. No automatic retry.', {
      reason: item ? format('CS2 returned item #{id}, but inventory changes are unconfirmed.', { id: item[1] }) : translate(unknown[1], language),
    });
  }
  return translate(text, language);
}
