import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApiResource, type PermittedCase } from '../lib/workspace.ts';
import '../pages/evidence-workspaces.css';

/** Local workspace affordances; no assets, fonts or icons are fetched from third parties. */
export function WorkspaceIcon({ name, size = 18 }: { name: 'box' | 'file' | 'folder' | 'search' | 'plus' | 'arrow' | 'back' | 'lock' | 'clock' | 'check' | 'close' | 'download' | 'shield' | 'history' | 'users' | 'link' | 'alert'; size?: number }) {
  const paths: Record<typeof name, ReactNode> = {
    box: <><path d="m3 7 9-4 9 4v10l-9 4-9-4Z M3 7l9 4 9-4 M12 11v10 M8 5l9 4" /></>,
    file: <><path d="M14 3H5v18h14V8Z M14 3v5h5 M8 12h8 M8 16h6" /></>,
    folder: <path d="M3 7V4h6l3 3h9v13H3Z" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    plus: <path d="M12 5v14 M5 12h14" />,
    arrow: <path d="M4 12h16 m-6-6 6 6-6 6" />,
    back: <path d="M20 12H4 m6-6-6 6 6 6" />,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3 M12 14v3" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12 M18 6 6 18" />,
    download: <path d="M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5" />,
    shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z m-4 9 3 3 5-6" /></>,
    history: <><path d="M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v6l4 2" /></>,
    users: <><circle cx="9" cy="7" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3 M16 4a3 3 0 0 1 0 6 M18 14a5 5 0 0 1 3 4v3" /></>,
    link: <path d="m9 15 6-6 M8 17l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0 M16 7l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" />,
    alert: <><path d="m12 3 10 18H2Z M12 9v5 M12 17v.5" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

export function WorkspaceNotice({ title, children, tone = 'info' }: { title: string; children?: ReactNode; tone?: 'info' | 'warn' | 'danger' | 'ok' }) {
  return <div className={`ew-notice ew-notice-${tone}`}>
    <WorkspaceIcon name={tone === 'danger' || tone === 'warn' ? 'alert' : tone === 'ok' ? 'shield' : 'lock'} />
    <div><strong>{title}</strong>{children && <div>{children}</div>}</div>
  </div>;
}

export function WorkspaceState({ title, children, error, onRetry, icon = 'folder' }: { title: string; children?: ReactNode; error?: string | null; onRetry?: () => void; icon?: 'folder' | 'box' | 'file' | 'lock' | 'shield' }) {
  return <div className="empty-state ew-state" role={error ? 'alert' : 'status'}>
    <span className="ew-state-icon"><WorkspaceIcon name={icon} size={24} /></span><h2>{error ? 'Unable to load this record' : title}</h2>
    <p>{error || children}</p>{onRetry && error && <button className="ew-button" onClick={onRetry}>Try again</button>}
  </div>;
}

/** A URL is only a preference: only IDs returned by the authorized /cases route can be selected. */
export default function CaseScope({ children }: { children: (caseId: string) => ReactNode }) {
  const { data, error, retry } = useApiResource<{ cases: PermittedCase[] }>('/cases');
  const [params, setParams] = useSearchParams();
  if (!data) return <WorkspaceState title="Loading your cases…" error={error} onRetry={retry} />;
  const requested = params.get('caseId') ?? '';
  const caseId = data.cases.some((row) => row.id === requested) ? requested : '';
  return <>
    <section className="panel ew-case-scope" aria-label="Case access scope">
      <span className="ew-scope-icon"><WorkspaceIcon name="folder" size={21} /></span>
      <div className="field ew-case-field"><label htmlFor="workspace-case">Permitted case</label>
        <select id="workspace-case" value={caseId} onChange={(event) => {
          const next = new URLSearchParams(params);
          if (event.target.value) next.set('caseId', event.target.value); else next.delete('caseId');
          setParams(next);
        }}><option value="">Select a case to get started</option>{data.cases.map((row) => <option key={row.id} value={row.id}>{row.caseNumber} · {row.title}</option>)}</select>
      </div>
      <span className="ew-access-note"><WorkspaceIcon name="lock" size={14} /> Your permitted cases only</span>
    </section>
    {caseId ? children(caseId) : <section className="panel"><WorkspaceState title={data.cases.length ? 'A focused view of your case.' : 'No cases available'} icon="folder">
      {data.cases.length ? 'Choose a case above to explore its records. Nothing is loaded across cases.' : 'This account has no permitted cases in the current case register.'}
    </WorkspaceState></section>}
  </>;
}
