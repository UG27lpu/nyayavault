import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/** Shared language and reading preferences. Module name retained for compatibility. */

export type Locale = 'en' | 'hi';
export type FontScale = 'sm' | 'md' | 'lg';
export type Theme = 'light' | 'dark';

type GovState = {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  fontScale: FontScale;
  setFontScale: (next: FontScale) => void;
  stepFont: (direction: -1 | 0 | 1) => void;
  highContrast: boolean;
  setHighContrast: (next: boolean) => void;
  theme: Theme;
  toggleTheme: () => void;
  t: (key: StringKey) => string;
  /** Picks the right member of an `{ en, hi }` pair for the active locale. */
  pick: (pair: { en: string; hi: string }) => string;
};

const Ctx = createContext<GovState | null>(null);

export function useGov(): GovState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useGov must be used inside <GovProvider>');
  return value;
}

/** Convenience for components that only need the translator. */
export const useT = () => useGov().t;

const FONT_SCALES: FontScale[] = ['sm', 'md', 'lg'];

export function GovProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(
    () => (localStorage.getItem('pramana.locale') as Locale | null) ?? 'en',
  );
  const [fontScale, setFontScaleState] = useState<FontScale>(
    () => (localStorage.getItem('pramana.fontScale') as FontScale | null) ?? 'md',
  );
  const [highContrast, setHighContrastState] = useState(
    () => localStorage.getItem('pramana.contrast') === 'high',
  );
  // Explicit reading preferences remain stable across workspace and public views.
  const [theme, setThemeState] = useState<Theme>(
    () => (localStorage.getItem('pramana.theme') as Theme | null) ?? 'light',
  );

  // The root element carries the preferences so plain CSS can respond to them,
  // which keeps every page and every third-party-free component in step.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.fontScale = fontScale;
    root.dataset.contrast = highContrast ? 'high' : 'normal';
    root.dataset.theme = theme;
    // Keeps form controls, scrollbars and the browser's own UI in step.
    root.style.colorScheme = theme;
  }, [locale, fontScale, highContrast, theme]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    localStorage.setItem('pramana.locale', next);
  }, []);

  const setFontScale = useCallback((next: FontScale) => {
    setFontScaleState(next);
    localStorage.setItem('pramana.fontScale', next);
  }, []);

  const setHighContrast = useCallback((next: boolean) => {
    setHighContrastState(next);
    localStorage.setItem('pramana.contrast', next ? 'high' : 'normal');
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next: Theme = current === 'light' ? 'dark' : 'light';
      localStorage.setItem('pramana.theme', next);
      return next;
    });
  }, []);

  const stepFont = useCallback((direction: -1 | 0 | 1) => {
    if (direction === 0) return setFontScale('md');
    setFontScaleState((current) => {
      const index = FONT_SCALES.indexOf(current);
      const next = FONT_SCALES[Math.min(Math.max(index + direction, 0), FONT_SCALES.length - 1)]!;
      localStorage.setItem('pramana.fontScale', next);
      return next;
    });
  }, [setFontScale]);

  const toggleLocale = useCallback(
    () => setLocale(locale === 'en' ? 'hi' : 'en'),
    [locale, setLocale],
  );

  const t = useCallback((key: StringKey) => STRINGS[key][locale], [locale]);
  const pick = useCallback((pair: { en: string; hi: string }) => pair[locale], [locale]);

  const value = useMemo<GovState>(
    () => ({
      locale, setLocale, toggleLocale, fontScale, setFontScale, stepFont,
      highContrast, setHighContrast, theme, toggleTheme, t, pick,
    }),
    [locale, setLocale, toggleLocale, fontScale, setFontScale, stepFont, highContrast, setHighContrast,
     theme, toggleTheme, t, pick],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ------------------------------------------------------------------ strings --
 * Product navigation and accessibility controls only.
 * Case content is never machine-translated - a statement recorded in Marathi is
 * produced in court in Marathi, and a translated evidential document would be a
 * new document requiring its own seal.
 */

const STRINGS = {
  govtOfIndia:      { en: 'NyayaVault',                          hi: 'NyayaVault' },
  ministry:         { en: 'Evidence workspace',                  hi: 'साक्ष्य कार्यक्षेत्र' },
  bureau:           { en: 'NyayaVault',                          hi: 'NyayaVault' },
  division:         { en: 'Protected matters',                   hi: 'संरक्षित प्रकरण' },
  platformName:     { en: 'NyayaVault',                          hi: 'NyayaVault' },
  platformTagline:  { en: 'Clarity for every case.',              hi: 'हर प्रकरण में स्पष्टता।' },

  skipToMain:       { en: 'Skip to main content',                hi: 'मुख्य सामग्री पर जाएँ' },
  screenReader:     { en: 'Screen reader access',                hi: 'स्क्रीन रीडर पहुँच' },
  textSize:         { en: 'Text size',                           hi: 'पाठ का आकार' },
  decreaseText:     { en: 'Decrease text size',                  hi: 'पाठ का आकार घटाएँ' },
  normalText:       { en: 'Normal text size',                    hi: 'सामान्य पाठ आकार' },
  increaseText:     { en: 'Increase text size',                  hi: 'पाठ का आकार बढ़ाएँ' },
  highContrast:     { en: 'High contrast',                       hi: 'उच्च कंट्रास्ट' },
  darkMode:         { en: 'Dark mode',                           hi: 'गहरा रूप' },
  lightMode:        { en: 'Light mode',                          hi: 'हल्का रूप' },
  language:         { en: 'Language',                            hi: 'भाषा' },

  navInvestigation: { en: 'Workspace',                       hi: 'अन्वेषण' },
  navCompliance:    { en: 'Case oversight',                          hi: 'अनुपालन' },
  navAssurance:     { en: 'Trust & access',                           hi: 'आश्वासन' },
  navPublic:        { en: 'Public services',                     hi: 'सार्वजनिक सेवाएँ' },
  navDashboard:     { en: 'Overview',                           hi: 'डैशबोर्ड' },
  navCases:         { en: 'Cases',                               hi: 'प्रकरण' },
  navEvidence:      { en: 'Physical exhibits',                   hi: 'भौतिक साक्ष्य' },
  navDocuments:     { en: 'Documents',                           hi: 'दस्तावेज़' },
  navSearch:        { en: 'Search',                              hi: 'खोज' },
  navDeadlines:     { en: 'Statutory deadlines',                 hi: 'वैधानिक समय-सीमा' },
  navWomenSafety:   { en: 'Women Safety',                        hi: 'महिला सुरक्षा' },
  navAudit:         { en: 'Audit trail',                         hi: 'अंकेक्षण अभिलेख' },
  navLedger:        { en: 'Integrity ledger',                   hi: 'कंसोर्टियम बहीखाता' },
  navPolicy:        { en: 'Access policy',                       hi: 'अभिगम नीति' },
  navVerifier:      { en: 'Public verifier',                     hi: 'सार्वजनिक सत्यापक' },
  navCitizen:       { en: 'Citizen portal',                      hi: 'नागरिक पोर्टल' },

  home:             { en: 'Home',                                hi: 'मुखपृष्ठ' },
  signIn:           { en: 'Sign in',                             hi: 'लॉग इन' },
  signOut:          { en: 'Sign out',                            hi: 'लॉग आउट' },
  accessPurpose:    { en: 'Access purpose',                      hi: 'अभिगम प्रयोजन' },
  officerConsole:   { en: 'Your workspace',                     hi: 'अधिकारी कंसोल' },

  accessibility:    { en: 'Accessibility statement',             hi: 'सुगम्यता वक्तव्य' },
  terms:            { en: 'Terms and conditions',                hi: 'नियम एवं शर्तें' },
  privacy:          { en: 'Privacy policy',                      hi: 'गोपनीयता नीति' },
  copyright:        { en: 'Copyright policy',                    hi: 'कॉपीराइट नीति' },
  hyperlinking:     { en: 'Hyperlinking policy',                 hi: 'हाइपरलिंकिंग नीति' },
  rti:              { en: 'Right to Information',                hi: 'सूचना का अधिकार' },
  help:             { en: 'Help',                                hi: 'सहायता' },
  feedback:         { en: 'Feedback',                            hi: 'प्रतिक्रिया' },
  sitemap:          { en: 'Sitemap',                             hi: 'साइट मानचित्र' },
  contentManaged:   { en: 'NyayaVault · Evidence, connected.', hi: 'NyayaVault · साक्ष्य, एक साथ।' },
  lastUpdated:      { en: 'Last updated',                        hi: 'अंतिम अद्यतन' },
  gigwNote:         { en: 'Reading preferences available', hi: 'पठन प्राथमिकताएँ उपलब्ध हैं' },

  prototypeTitle:   { en: 'Demo workspace', hi: 'डेमो कार्यक्षेत्र' },
  prototypeBody:    { en: 'Fictional records. Local demonstration credentials and ledger.',
                      hi: 'काल्पनिक अभिलेख। स्थानीय डेमो क्रेडेंशियल और बहीखाता।' },
} as const;

export type StringKey = keyof typeof STRINGS;
