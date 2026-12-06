import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useGov } from '../lib/gov.tsx';
import Brand, { BrandMark } from './Brand.tsx';
import Icon from './Icon.tsx';

// Compatibility exports keep existing public routes on the shared product shell.
export function SkipLink() {
  const { t } = useGov();
  return <a className="skip-link" href="#main-content">{t('skipToMain')}</a>;
}
export function Emblem({ size = 34 }: { size?: number }) { return <BrandMark size={size} />; }

export function AccessibilityMenu() {
  const { t, locale, toggleLocale, fontScale, stepFont, highContrast, setHighContrast, theme, toggleTheme } = useGov();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && menu.current) menu.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, []);
  return <details className="preferences-menu" ref={menu}>
    <summary className="icon-button" aria-label="Reading preferences" title="Reading preferences"><Icon name="settings" /></summary>
    <div className="preferences-popover">
      <div className="popover-heading">Reading preferences</div>
      <div className="preference-row"><span>{t('textSize')}</span><div className="segmented" role="group" aria-label={t('textSize')}>
        <button type="button" aria-label={t('decreaseText')} aria-pressed={fontScale === 'sm'} onClick={() => stepFont(-1)}>A−</button>
        <button type="button" aria-label={t('normalText')} aria-pressed={fontScale === 'md'} onClick={() => stepFont(0)}>A</button>
        <button type="button" aria-label={t('increaseText')} aria-pressed={fontScale === 'lg'} onClick={() => stepFont(1)}>A+</button>
      </div></div>
      <button className="preference-action" type="button" aria-pressed={highContrast} onClick={() => setHighContrast(!highContrast)}><Icon name="sun" />{t('highContrast')}<span>{highContrast ? 'On' : 'Off'}</span></button>
      <button className="preference-action" type="button" aria-pressed={theme === 'dark'} onClick={toggleTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} />{theme === 'dark' ? t('lightMode') : t('darkMode')}</button>
      <button className="preference-action" type="button" aria-label={t('language')} onClick={toggleLocale}><span className="language-label" aria-hidden="true">文</span>{locale === 'en' ? <span lang="hi">हिन्दी</span> : 'English'}</button>
      <Link className="preference-action" to="/accessibility"><Icon name="help" />Accessibility & help</Link>
    </div>
  </details>;
}
export function TopStrip() { return <AccessibilityMenu />; }
export function Masthead({ compact }: { compact?: boolean }) {
  return <header className={`public-header${compact ? ' compact' : ''}`}><Brand /><nav aria-label="Public tools"><Link to="/verify">Verify a file</Link><Link to="/citizen">Case updates</Link><AccessibilityMenu /></nav></header>;
}
export function PrototypeBand() {
  const { t } = useGov();
  return <div className="demo-notice"><span className="status-dot" />{t('prototypeTitle')}<span className="muted">{t('prototypeBody')}</span></div>;
}
export type Crumb = { label: string; to?: string };
export function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  return <nav className="crumbs" aria-label="Breadcrumb"><ol>
    <li><Link to="/">Workspace</Link><Icon name="chevron" size={12} /></li>
    {trail.map((crumb, index) => <li key={`${crumb.label}-${index}`}>
      {crumb.to && index !== trail.length - 1 ? <Link to={crumb.to}>{crumb.label}</Link> : <span aria-current={index === trail.length - 1 ? 'page' : undefined}>{crumb.label}</span>}
      {index !== trail.length - 1 && <Icon name="chevron" size={12} />}
    </li>)}
  </ol></nav>;
}
export function GovFooter() {
  return <footer className="public-footer"><span>NyayaVault · Local demonstration with fictional records.</span><Link to="/accessibility">Accessibility & help</Link></footer>;
}
export function PublicShell({ trail, children }: { trail?: Crumb[]; children: React.ReactNode }) {
  const title = trail?.at(-1)?.label ?? 'Public tools';
  useEffect(() => { document.title = `${title} | NyayaVault`; }, [title]);
  return <div className="public-page"><SkipLink /><Masthead />
    <main id="main-content" className="public" tabIndex={-1}>{trail && <Breadcrumbs trail={trail} />}{children}</main><GovFooter />
  </div>;
}
