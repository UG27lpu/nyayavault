import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { denialMessage } from '../lib/app.tsx';
import { Card, Chip, Loading, Empty, Banner } from '../components/ui.tsx';
import Icon from '../components/Icon.tsx';
import { when, sensitivity } from '../lib/format.ts';

type CaseRow = {
  id: string; caseNumber: string; title: string; station: string; district: string;
  sections: string[]; offenceCategory: string; sensitivity: number; sensitiveMode: boolean;
  status: string; registeredAt: string; victimPseudonym: string | null;
};
export default function Cases() {
  const [data, setData] = useState<{ cases: CaseRow[]; total: number; visible: number } | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [sensitiveOnly, setSensitiveOnly] = useState(false);
  const [sort, setSort] = useState('recent');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api.get<{ cases: CaseRow[]; total: number; visible: number }>('/cases').then(setData).catch((caught) => setError(denialMessage(caught)?.body || String(caught)));
  }, []);
  useEffect(load, [load]);
  if (!data) return <Loading what="Loading cases" error={error} onRetry={load} />;
  const hidden = data.total - data.visible;
  const term = query.trim().toLowerCase();
  const rows = data.cases.filter((row) => (!term || `${row.caseNumber} ${row.title} ${row.sections.join(' ')} ${row.station} ${row.district}`.toLowerCase().includes(term)) && (!status || row.status === status) && (!sensitiveOnly || row.sensitiveMode)).sort((a, b) => sort === 'number' ? a.caseNumber.localeCompare(b.caseNumber) : b.registeredAt.localeCompare(a.registeredAt));
  const reset = () => { setQuery(''); setStatus(''); setSensitiveOnly(false); };
  return <div className="workspace-page cases-page">
    <div className="page-heading"><div><div className="page-kicker">YOUR MATTERS, CONNECTED</div><h1>Case register</h1><p className="page-description">A considered view of the cases you can work on.</p></div><Link className="btn" to="/search"><Icon name="search" size={16} />Search across evidence</Link></div>
    <div className="case-index-heading"><div className="index-views" role="group" aria-label="Case views"><button aria-pressed={!sensitiveOnly} className={!sensitiveOnly ? 'on' : ''} onClick={() => setSensitiveOnly(false)}>All visible<span>{data.visible}</span></button><button aria-pressed={sensitiveOnly} className={sensitiveOnly ? 'on' : ''} onClick={() => setSensitiveOnly(true)}><Icon name="lock" size={14} />Protected<span>{data.cases.filter((row) => row.sensitiveMode).length}</span></button></div><span className="tiny muted">{data.total} registered · {new Set(data.cases.map((row) => `${row.district}/${row.station}`)).size} visible stations</span></div>
    <Card tight>
      <div className="register-toolbar"><div className="filter-search"><Icon name="search" size={17} /><label className="sr-only" htmlFor="case-filter">Find a case</label><input id="case-filter" type="search" placeholder="Find by number, title, section or station…" value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="compact-filter"><label htmlFor="case-status"><Icon name="filter" size={14} />Status</label><select id="case-status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{[...new Set(data.cases.map((row) => row.status))].sort().map((value) => <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>)}</select></div><div className="compact-filter"><label htmlFor="case-sort">Sort</label><select id="case-sort" value={sort} onChange={(event) => setSort(event.target.value)}><option value="recent">Newest first</option><option value="number">Case number</option></select></div></div>
      {(query || status || sensitiveOnly) && <div className="register-summary"><span role="status">{rows.length} matching case{rows.length === 1 ? '' : 's'}</span><button className="ghost sm" onClick={reset}>Clear filters</button></div>}
      {rows.length === 0 ? <Empty><Icon name="folder" size={28} /><strong>No cases in this view.</strong><span>Try a different search or remove a filter.</span>{(query || status || sensitiveOnly) && <button className="sm" onClick={reset}>Reset filters</button>}</Empty> : <>
        <div className="table-wrap case-table" tabIndex={0} role="region" aria-label="Case register table"><table><caption className="sr-only">Visible cases in your workspace</caption><thead><tr><th scope="col">Case</th><th scope="col">Sections</th><th scope="col">Jurisdiction</th><th scope="col">Classification</th><th scope="col">Complainant</th><th scope="col">Registered</th></tr></thead><tbody>{rows.map((row) => {
          const level = sensitivity(row.sensitivity);
          return <tr key={row.id}><td className="case-cell"><div className="case-index-record"><span className="record-icon"><Icon name="folder" size={19} /></span><div><Link to={`/cases/${row.id}`} className="case-reference">{row.caseNumber}</Link><div className="case-title">{row.title}</div><span className="case-state"><span className="status-dot" />{row.status.replace(/_/g, ' ')}</span></div></div></td><td className="small">{row.sections.join(', ')}</td><td className="small">{row.station}<div className="tiny muted">{row.district}</div></td><td><div className="stack chip-stack"><Chip tone={level.chip}>L{row.sensitivity} {level.label}</Chip>{row.sensitiveMode && <Chip tone="seal"><Icon name="lock" size={11} />Women Safety</Chip>}</div></td><td className="mono small">{row.victimPseudonym ?? '—'}</td><td className="small muted">{when(row.registeredAt)}</td></tr>;
        })}</tbody></table></div>
        <ul className="case-mobile-list" role="list">{rows.map((row) => {
          const level = sensitivity(row.sensitivity);
          return <li key={row.id}><div className="spread"><Link className="case-reference" to={`/cases/${row.id}`}>{row.caseNumber}<Icon name="arrow" size={14} /></Link><Chip tone={level.chip}>L{row.sensitivity} {level.label}</Chip></div><h3>{row.title}</h3><div className="row"><Chip>{row.status.replace(/_/g, ' ')}</Chip>{row.sensitiveMode && <Chip tone="seal">Women Safety</Chip>}</div><dl className="mobile-case-meta"><dt>Sections</dt><dd>{row.sections.join(', ') || '—'}</dd><dt>Jurisdiction</dt><dd>{row.station} · {row.district}</dd><dt>Complainant</dt><dd className="mono">{row.victimPseudonym ?? '—'}</dd><dt>Registered</dt><dd>{when(row.registeredAt)}</dd></dl></li>;
        })}</ul>
      </>}
      <div className="index-footer"><span role="status">{rows.length} of {data.visible} visible cases</span><span><Icon name="shield" size={13} />Policy-scoped access</span></div>
    </Card>
    <details className="policy-note"><summary><Icon name="info" size={15} />Why you may not see every case<Icon name="chevron" size={12} /></summary><Banner tone="info" title={hidden > 0 ? `${hidden} case${hidden === 1 ? ' is' : 's are'} not listed for you` : 'Your case list follows your access policy'}>The list uses the same policy engine as a direct read. Unavailable matters do not appear, not even as restricted rows: the existence of a sealed matter can itself be sensitive. Access still depends on assignment, clearance and purpose.</Banner></details>
  </div>;
}
