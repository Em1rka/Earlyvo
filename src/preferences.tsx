import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { formatDate } from './booking';
import { guestMessages } from './translations/guest';
import { partnerMessages } from './translations/partner';

type Language = 'en' | 'ru' | 'ky';
type Substitutions = Record<string, string | number>;
const languages: Record<Language, string> = { en: 'English', ru: 'Русский', ky: 'Кыргызча' };
const languageKey = 'earlyvo-language';
const countMessages = {
  guest: ['{count} guest', '{count} guests'],
  booking: ['{count} booking', '{count} bookings'],
  tablesLeft: ['{count} table left', '{count} tables left'],
  tablesAvailable: ['{count} table available', '{count} tables available'],
} as const;

function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Keep the choice for the current visit. */ }
}

function isLanguage(value: string | null): value is Language {
  return value !== null && Object.hasOwn(languages, value);
}

function translate(language: Language, source: string, substitutions?: Substitutions) {
  let message = source;
  if (language !== 'en' && Object.hasOwn(guestMessages, source)) message = guestMessages[source][language === 'ru' ? 0 : 1];
  if (language !== 'ru' && Object.hasOwn(partnerMessages, source)) message = partnerMessages[source][language === 'en' ? 0 : 1];
  return substitutions ? message.replace(/\{(\w+)\}/g, (token, name: string) => String(substitutions[name] ?? token)) : message;
}

type Preferences = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (source: string, substitutions?: Substitutions) => string;
  formatDate: (date: string, options: Intl.DateTimeFormatOptions) => string;
  countLabel: (count: number, kind: keyof typeof countMessages) => string;
};

const PreferencesContext = createContext<Preferences | null>(null);

export function PreferencesProvider({ partner = false, children }: { partner?: boolean; children: ReactNode }) {
  const [language, updateLanguage] = useState<Language>(() => {
    const saved = readPreference(languageKey);
    return isLanguage(saved) ? saved : partner ? 'ru' : 'en';
  });
  const t: Preferences['t'] = (source, substitutions) => translate(language, source, substitutions);
  const plurals = new Intl.PluralRules(language);

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = `Earlyvo — ${translate(language, partner ? 'Кабинет заведения' : 'Book early, pay less.')}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', translate(language, partner ? 'Кабинет кафе и ресторанов Earlyvo.' : 'Find early booking offers at cafés in Bishkek.'));
  }, [language, partner]);

  return <PreferencesContext.Provider value={{
    language,
    setLanguage: (next) => { writePreference(languageKey, next); updateLanguage(next); },
    t,
    formatDate: (date, options) => formatDate(date, options, language),
    countLabel: (count, kind) => {
      const category = plurals.select(count);
      const [one, other] = countMessages[kind];
      const key = category === 'one' ? one : language === 'ru' && category === 'many' ? `${other} (many)` : other;
      return t(key, { count });
    },
  }}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const preferences = useContext(PreferencesContext);
  if (!preferences) throw new Error('PreferencesProvider is required');
  return preferences;
}

export function LanguagePicker() {
  const { language, setLanguage, t } = usePreferences();
  return <select className="language-picker" aria-label={t('Language')} value={language} onChange={(event) => { if (isLanguage(event.target.value)) setLanguage(event.target.value); }}>
    {Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
  </select>;
}
