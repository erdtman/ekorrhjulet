import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectLocale, i18n, setLocale } from './i18n';
import en from './locales/en.json';
import sv from './locales/sv.json';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(tree).flatMap(([k, v]) =>
      typeof v === 'string' ? [[prefix + k, v]] : Object.entries(flatten(v, `${prefix}${k}.`)),
    ),
  );
}

const messages = { en: flatten(en), sv: flatten(sv) };

describe('translations', () => {
  it('cover the same keys in both languages', () => {
    expect(Object.keys(messages.sv).sort()).toEqual(Object.keys(messages.en).sort());
  });

  it.each(Object.keys(messages.en))('%s has matching placeholders and plural forms', (key) => {
    const placeholders = (s: string) => [...new Set(s.match(/\{\w+\}/g))].sort();
    const forms = (s: string) => s.split('|').length;
    expect(messages.sv[key].trim()).not.toBe('');
    expect(placeholders(messages.sv[key])).toEqual(placeholders(messages.en[key]));
    expect(forms(messages.sv[key])).toBe(forms(messages.en[key]));
  });

  it('exist for every key the source uses', () => {
    const sources = import.meta.glob<string>(['./**/*.{vue,ts}', '!./**/*.test.ts', '!./testing/**'], {
      query: '?raw', import: 'default', eager: true,
    });
    const used = Object.values(sources).flatMap((src) => [...src.matchAll(/\bt\(\s*'([\w.]+)'/g)].map((m) => m[1]));
    expect(used.length).toBeGreaterThan(50); // the scan itself still works
    expect([...new Set(used)].filter((key) => !(key in messages.en))).toEqual([]);
    // Keys built at runtime: t(`category.${category}`)
    for (const c of ['tryck', 'bal', 'ben', 'drag']) expect(messages.en).toHaveProperty([`category.${c}`]);
  });

  it('pluralizes', () => {
    const { t } = i18n.global;
    expect([t('home.days', 1), t('home.days', 5)]).toEqual(['1 day', '5 days']);
    setLocale('sv');
    expect([t('teams.members', 1), t('teams.members', 2)]).toEqual(['1 medlem', '2 medlemmar']);
  });
});

describe('detectLocale', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['sv', 'sv'], ['sv-SE', 'sv'], ['SV-FI', 'sv'], ['en-US', 'en'], ['de', 'en'], [undefined, 'en'],
  ])('browser language %s gives %s', (language, expected) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(language as string);
    expect(detectLocale()).toBe(expected);
  });
});

describe('setLocale', () => {
  it('switches messages and the document language, falling back to English', () => {
    setLocale('sv-SE');
    expect(document.documentElement.lang).toBe('sv');
    expect(i18n.global.t('login.title')).toBe(sv.login.title);
    setLocale('fr');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.global.t('login.title')).toBe(en.login.title);
  });
});
