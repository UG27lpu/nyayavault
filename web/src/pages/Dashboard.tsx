import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { useApp, denialMessage } from '../lib/app.tsx';
import { Card, Stat, Chip, Banner, Loading, Meter, Empty } from '../components/ui.tsx';
import Icon from '../components/Icon.tsx';
import { ago, when, deadlineTone, elapsedLabel } from '../lib/format.ts';

type Dash = {
  cases: number; sensitiveCases: number; documents: number; anchors: number;
  auditEvents: number; auditBatches: number; openAlerts: number; compromised: number;
  ledger: { driver: string; chainId: string; height: number; chainIntact?: boolean; validators?: string[]; consensus?: string };
  deadlines: { breached: number; critical: number; upcoming: {
    id: string; caseId: string; caseNumber?: string; kind: string; statuteRef: string;
    dueAt: string; daysRemaining: number; percentElapsed: number; escalateToRank: number | null;
  }[] };
  alerts: { id: string; kind: string; severity: string; title: string; created_at: string; actor_name?: string }[];
};
type RecentCase = { id: string; caseNumber: string; title: string; station: string; status: string; registeredAt: string; sensitiveMode: boolean };
const RANK = ['', 'Constable', 'Head Constable', 'Sub-Inspector', 'SHO / Inspector', 'DSP', 'SP', 'DIG', 'IG'];
export default function Dashboard() {
  const { user } = useApp();
  const [data, setData] = useState<Dash | null>(null);
  const [cases, setCases] = useState<RecentCase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [casesError, setCasesError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null); setCasesError(null);
    api.get<Dash>('/security/dashboard').then(setData).catch((caught) => setError(denialMessage(caught)?.body || String(caught)));
    api.get<{ cases: RecentCase[] }>('/cases').then((result) => setCases([...result.cases].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt)).slice(0, 4))).catch((caught) => setCasesError(denialMessage(caught)?.body || String(caught)));
  }, []);
  useEffect(load, [load]);
  if (!data) return <Loading what="Loading workspace" error={error} onRetry={load} />;
  const compromised = data.compromised > 0 || data.ledger.chainIntact === false;
  return <div className="workspace-page dashboard-page">
    <div className="page-heading"><div><div className="page-kicker">WORKSPACE OVERVIEW</div><h1>Welcome back, {user!.fullName.split(' ')[0]}.</h1><p className="page-description">Your cases, priorities and evidence — a little more connected.</p></div><div className="row"><Link className="btn" to="/search"><Icon name="search" size={16} />Find evidence</Link><Link className="btn primary" to="/cases">Open case register<Icon name="arrow" size={16} /></Link></div></div>
    {error && <Banner tone="warn" title="Overview could not refresh">{error}<button className="sm ghost" onClick={load}>Try again</button></Banner>}
    <div className="overview-metrics metric-grid">
      <Stat label="Registered cases" value={data.cases} note={`${data.sensitiveCases} protected matters · system snapshot`} />
      <Stat label="Documents sealed" value={data.documents} note={`${data.anchors} recorded ledger anchors`} />
      <Stat label="Deadlines breached" value={data.deadlines.breached} tone={data.deadlines.breached ? 'danger' : undefined} note={`${data.deadlines.critical} approaching expiry`} />
      <Stat label="Open alerts" value={data.openAlerts} tone={data.openAlerts ? 'warn' : undefined} note="Behavioural and integrity signals" />
    </div>
    <section className={`trust-ribbon${compromised ? ' attention' : ''}`} aria-label="Reported evidence integrity"><div className="trust-symbol"><Icon name={compromised ? 'alert' : 'shield'} size={23} /></div><div><strong>{compromised ? 'Integrity needs your attention' : data.ledger.chainIntact === true ? 'A connected, traceable record.' : 'Your evidence integrity snapshot'}</strong><p>{data.compromised > 0 ? `${data.compromised} document(s) failed verification. The object is locked and an incident has been opened.` : data.ledger.chainIntact === false ? 'A ledger link did not pass its integrity check.' : 'Review the recorded state of your evidence and the links that connect it.'}</p></div><Link to={compromised ? '/audit' : '/ledger'}>{compromised ? 'Review audit trail' : 'View integrity ledger'}<Icon name="arrow" size={16} /></Link></section>
    <div className="overview-columns">
      <div className="stack">
        <Card title="Recent cases" sub="The latest registered matters you have permission to see" actions={<Link className="text-action" to="/cases">View all<Icon name="arrow" size={14} /></Link>} tight>
          {casesError ? <div className="panel-message"><Banner tone="info" title="Case list unavailable">{casesError}</Banner></div> : !cases ? <Loading what="Loading recent cases" /> : cases.length === 0 ? <Empty>No visible cases in this workspace.</Empty> : <div className="recent-case-list">{cases.map((item) => <Link to={`/cases/${item.id}`} key={item.id} className="recent-case-row"><span className="record-icon"><Icon name="folder" size={19} /></span><span className="recent-case-info"><span className="case-reference">{item.caseNumber}</span><strong>{item.title}</strong><small>{item.station} · {when(item.registeredAt)}</small></span><span className="recent-case-status"><Chip tone={item.sensitiveMode ? 'seal' : 'n'}>{item.sensitiveMode ? 'Protected' : item.status.replace(/_/g, ' ')}</Chip><Icon name="chevron" size={15} /></span></Link>)}</div>}
        </Card>
        <Card title="Deadline watchlist" sub="Closest to expiry · statutory obligations" actions={<Link className="text-action" to="/compliance">Full board<Icon name="arrow" size={14} /></Link>} tight>
          {data.deadlines.upcoming.length === 0 ? <Empty>No open deadlines in your jurisdiction.</Empty> : <ul className="deadline-watchlist">{data.deadlines.upcoming.map((deadline) => {
            const tone = deadlineTone(deadline.percentElapsed);
            return <li key={deadline.id}><div className="watchlist-summary"><div><Link className="case-reference" to={`/cases/${deadline.caseId}`}>{deadline.caseNumber ?? 'Open case'}</Link><strong>{deadline.kind.replace(/_/g, ' ')}</strong><span className="tiny muted">{deadline.statuteRef}</span></div><Chip tone={tone}>{deadline.daysRemaining < 0 ? `${Math.abs(deadline.daysRemaining)}d overdue` : `${deadline.daysRemaining}d left`}</Chip></div><div className="watchlist-progress"><Meter value={deadline.percentElapsed} tone={tone} label={`${deadline.kind.replace(/_/g, ' ')} elapsed`} /><span>{elapsedLabel(deadline.percentElapsed)}</span></div><div className="watchlist-meta"><span>Due {when(deadline.dueAt)}</span>{deadline.escalateToRank && <span>Escalation: {RANK[deadline.escalateToRank] ?? `rank ${deadline.escalateToRank}`}</span>}</div></li>;
          })}</ul>}
        </Card>
      </div>
      <aside className="stack overview-aside" aria-label="Trust and activity">
        <Card title="The trust layer" actions={<Icon name="chain" size={18} />}>
          <div className="ledger-orbit" aria-hidden="true"><svg viewBox="0 0 260 100" fill="none"><path d="M26 50h208 M77 23l106 54 M77 77l106-54" stroke="currentColor" strokeOpacity=".25" /><rect x="106" y="26" width="48" height="48" rx="12" fill="var(--primary)" /><path d="m118 50 8 8 16-17" stroke="white" strokeWidth="1.5" />{[[26,50],[77,23],[77,77],[183,23],[183,77],[234,50]].map(([x,y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="6" fill="var(--surface)" stroke="currentColor" />)}</svg></div>
          <dl className="trust-facts"><dt>Ledger</dt><dd>{data.ledger.driver === 'local' ? 'Local demo ledger' : data.ledger.driver}</dd><dt>Recorded blocks</dt><dd className="num">{data.ledger.height}</dd><dt>Chain check</dt><dd><Chip tone={data.ledger.chainIntact === false ? 'danger' : data.ledger.chainIntact === true ? 'ok' : 'n'}>{data.ledger.chainIntact === false ? 'Broken link' : data.ledger.chainIntact === true ? 'Intact' : 'Not reported'}</Chip></dd><dt>Chain ID</dt><dd className="mono tiny">{data.ledger.chainId}</dd>{data.ledger.validators && <><dt>Participants</dt><dd>{data.ledger.validators.length}{data.ledger.driver === 'local' ? ' simulated' : ' configured'}</dd></>}</dl>
          <div className="trust-footnote">Reported state, not a new verification of every file. {data.ledger.driver === 'local' ? 'Consensus and participants are simulated in this demo.' : data.ledger.consensus}</div>
        </Card>
        <Card title="Recent signals" actions={<Link className="icon-button" aria-label="Open audit trail" to="/audit"><Icon name="external" size={15} /></Link>} tight>
          {data.alerts.length === 0 ? <Empty>No recent signals.</Empty> : <ul className="signal-feed">{data.alerts.map((alert) => <li key={alert.id}><span className={`signal-dot ${alert.severity}`} /><div><div className="spread"><span className="signal-label">{alert.severity}</span><span className="tiny muted">{ago(alert.created_at)}</span></div><p>{alert.title}</p>{alert.actor_name && <small>{alert.actor_name}</small>}</div></li>)}</ul>}
        </Card>
      </aside>
    </div>
    <section className="audit-summary"><div><Icon name="activity" size={20} /><span><strong>Accountability, built into the record.</strong><small>Events are Merkle-batched; each keeps an individually verifiable proof.</small></span></div><dl><div><dt>Events</dt><dd>{data.auditEvents}</dd></div><div><dt>Batches anchored</dt><dd>{data.auditBatches}</dd></div><div><dt>Transactions saved</dt><dd>{Math.max(data.auditEvents - data.auditBatches, 0)}</dd></div></dl><Link className="text-action" to="/audit">Audit trail<Icon name="arrow" size={15} /></Link></section>
  </div>;
}
