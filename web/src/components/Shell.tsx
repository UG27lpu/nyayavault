import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../lib/app.tsx';
import { api } from '../lib/api.ts';
import { initials } from '../lib/format.ts';
import { useGov, type StringKey } from '../lib/gov.tsx';
import { AccessibilityMenu, Breadcrumbs, SkipLink, type Crumb } from './GovChrome.tsx';
import Brand from './Brand.tsx';
import Icon, { type IconName } from './Icon.tsx';

type NavItem = { to: string; key: StringKey; icon: IconName; end?: boolean; badge?: boolean };
const NAV: { group: StringKey; items: NavItem[] }[] = [
  { group: 'navInvestigation', items: [
    { to: '/', key: 'navDashboard', icon: 'grid', end: true },
    { to: '/cases', key: 'navCases', icon: 'folder' },
    { to: '/documents', key: 'navDocuments', icon: 'file' },
    { to: '/evidence', key: 'navEvidence', icon: 'box' },
    { to: '/search', key: 'navSearch', icon: 'search' },
  ]},
  { group: 'navCompliance', items: [
    { to: '/compliance', key: 'navDeadlines', icon: 'clock' },
    { to: '/women-safety', key: 'navWomenSafety', icon: 'shield' },
  ]},
  { group: 'navAssurance', items: [
    { to: '/audit', key: 'navAudit', icon: 'activity', badge: true },
    { to: '/ledger', key: 'navLedger', icon: 'chain' },
    { to: '/policy', key: 'navPolicy', icon: 'key' },
  ]},
];
function useTrail(): Crumb[] {
  const { pathname } = useLocation();
  const { t } = useGov();
  return useMemo(() => {
    const [head, record] = pathname.split('/').filter(Boolean);
    const map: Record<string, StringKey> = { cases: 'navCases', evidence: 'navEvidence', documents: 'navDocuments', search: 'navSearch', compliance: 'navDeadlines', 'women-safety': 'navWomenSafety', audit: 'navAudit', ledger: 'navLedger', policy: 'navPolicy', accessibility: 'accessibility' };
    const key = head ? map[head] : undefined;
    if (!key) return [{ label: t('navDashboard') }];
    // Record IDs remain opaque. A breadcrumb must not disclose a restricted case number.
    if (record && (head === 'cases' || head === 'documents')) return [{ label: t(key), to: `/${head}` }, { label: head === 'cases' ? 'Case workspace' : 'Document' }];
    return [{ label: t(key) }];
  }, [pathname, t]);
}
export default function Shell({ children }: { children: ReactNode }) {
  const { user, signOut, purpose, setPurpose, purposeCodes } = useApp();
  const { t } = useGov();
  const navigate = useNavigate();
  const trail = useTrail();
  const { pathname } = useLocation();
  useEffect(() => { document.title = `${trail.at(-1)?.label ?? 'Workspace'} | NyayaVault`; }, [trail]);
  const [alerts, setAlerts] = useState(0);
  const [navOpen, setNavOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!window.matchMedia('(min-width: 1024px)').matches) setNavOpen(false);
  }, [pathname]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && event.target instanceof Element &&
        (event.target.closest('#workspace-navigation') || event.target === menuButton.current)) {
        setNavOpen(false); menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  useEffect(() => {
    let active = true;
    const load = () => api.get<{ openAlerts: number }>('/security/dashboard').then((d) => { if (active) setAlerts(d.openAlerts); }).catch(() => undefined);
    load(); const timer = setInterval(load, 20_000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return <div className={`app-shell${navOpen ? ' nav-open' : ' nav-closed'}`}>
    <SkipLink />
    <header className="topbar">
      <button ref={menuButton} className="icon-button nav-toggle" aria-label={navOpen ? 'Hide navigation' : 'Show navigation'} aria-expanded={navOpen} aria-controls="workspace-navigation" onClick={() => setNavOpen((open) => !open)}><Icon name="menu" /></button>
      <Breadcrumbs trail={trail} />
      <div className="topbar-tools">
        <div className="purpose-field"><label htmlFor="purpose">{t('accessPurpose')}</label><select id="purpose" value={purpose} title={purposeCodes[purpose] ?? purpose} onChange={(event) => setPurpose(event.target.value)}>
          {Object.entries(purposeCodes).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select></div>
        <Link className="icon-button" to="/search" aria-label="Search evidence" title="Search evidence"><Icon name="search" /></Link>
        <AccessibilityMenu />
      </div>
    </header>
    <aside id="workspace-navigation" className="sidebar" hidden={!navOpen}>
      <div className="sidebar-brand"><Brand compact /></div>
      <details className="workspace-switcher"><summary><span className="workspace-monogram">NV</span><span><strong>Investigation workspace</strong><small>{user!.station ?? user!.unit}</small></span><Icon name="chevrons" size={14} /></summary>
        <div className="workspace-options"><span className="page-kicker">Your workspace</span><Link to="/">Investigation workspace <Icon name="check" size={14} /></Link><Link to="/verify">Public verification <Icon name="external" size={14} /></Link><Link to="/citizen">Case updates <Icon name="external" size={14} /></Link></div>
      </details>
      <nav className="nav" aria-label="Sections" onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a') && !window.matchMedia('(min-width: 1024px)').matches) { setNavOpen(false); menuButton.current?.focus(); }
      }}>
        {NAV.map((section) => <div className="nav-section" key={section.group}><div className="nav-group">{t(section.group)}</div>
          {section.items.map((item) => <NavLink key={item.to} to={item.to} end={item.end ?? false}><Icon name={item.icon} size={17} /><span>{t(item.key)}</span>{item.badge && alerts > 0 && <span className="count" aria-label={`${alerts} open alerts`}>{alerts}</span>}</NavLink>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-utilities"><Link to="/verify" target="_blank" rel="noreferrer"><Icon name="shield" size={16} />Verify a file<Icon name="external" size={13} /><span className="sr-only"> (new tab)</span></Link><Link to="/citizen" target="_blank" rel="noreferrer"><Icon name="users" size={16} />Case updates<Icon name="external" size={13} /><span className="sr-only"> (new tab)</span></Link></div>
        <div className="demo-caption"><span className="status-dot" />Demo workspace<span>Fictional records</span></div>
        <details className="account-menu"><summary><span className="avatar">{initials(user!.fullName)}</span><span><strong>{user!.fullName}</strong><small>{user!.designation}</small></span><Icon name="chevrons" size={13} /></summary><div className="account-details"><span className="page-kicker">Your account ID</span><code>{user!.id}</code><span className="small muted">{user!.district}</span><button className="ghost sm" onClick={() => { signOut(); navigate('/'); }}><Icon name="logout" size={16} />{t('signOut')}</button></div></details>
      </div>
    </aside>
    <div className="workspace-main"><main id="main-content" className="content" tabIndex={-1}>{children}</main></div>
  </div>;
}
