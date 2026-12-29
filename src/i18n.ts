import { readLanguage, translate, translateDesktop } from './localization';

export function tr(message: string) {
  return translate(message, readLanguage(document.documentElement.lang));
}

export function desktopMessage(message: string) {
  return translateDesktop(message, readLanguage(document.documentElement.lang));
}
