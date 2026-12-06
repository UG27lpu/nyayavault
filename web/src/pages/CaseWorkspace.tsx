import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { useApp, denialMessage } from '../lib/app.tsx';
import { Card, Chip, Banner, Loading, Meter, Empty } from '../components/ui.tsx';
import { when, sensitivity, bytes, deadlineTone, elapsedLabel, shortHash } from '../lib/format.ts';
import Icon from '../components/Icon.tsx';

type Doc = {
  id: string; title: string; docClass: string; docType: string; sensitivity: number;
  language: string; mimeType: string; sizeBytes: number; hash: { algorithm: string; value: string };
  version: number; createdAt: string; integrityStatus: string; sealedCover: boolean;
  renditionType: string | null; legalHold: boolean; retentionClass: string;
};
type Detail = {
  case: { id: string; caseNumber: string; title: string; station: string; district: string; sections: string[];
          offenceCategory: string; sensitivity: number; sensitiveMode: boolean; status: string;
          registeredAt: string; victimPseudonym: string | null };
  documents: Doc[]; allDocuments: Doc[];
  assignments: { id: string; full_name: string; designation: string; role: string; assigned_at: string }[];
  deadlines: { id: string; kind: string; statuteRef: string; description: string; dueAt: string;
               status: string; daysRemaining: number; percentElapsed: number; escalateToRank: number | null }[];
  vault: { id: string; pseudonym: string; subject_kind: string }[];
  entities: { type: string; value: string; normalised: string; mentions: number; confidence: number; verified: number }[];
  completeness: { required: { docType: string; label: string; basis: string }[]; present: string[];
                  missing: { docType: string; label: string; basis: string }[]; percent: number };
  timeline: { at: string; kind: string; label: string; ref: string }[];
  sectionsAssessment: { sensitive: boolean; category: string; matched: string[] };
};

type Tab = 'documents' | 'timeline' | 'deadlines' | 'entities' | 'people';

export default function CaseWorkspace() {
  const { caseId } = useParams();
  const { purpose, toast } = useApp();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [denial, setDenial] = useState<{ title: string; body: string; ruleId?: string } | null>(null);
  const [tab, setTab] = useState<Tab>('documents');
  const [upload, setUpload] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(() => {
    const current = ++request.current;
    setDetail(null);
    setDenial(null);
    setError(null);
    api.get<Detail>(`/cases/${caseId}?purpose=${purpose}`)
      .then((result) => { if (current === request.current) setDetail(result); })
      .catch((caught) => {
        if (current !== request.current) return;
        const refused = denialMessage(caught);
        if (refused && refused.title !== 'Request failed') setDenial(refused);
        else setError(refused?.body || (caught instanceof Error ? caught.message : String(caught)));
      });
  }, [caseId, purpose]);

  useEffect(() => {
    load();
    return () => { request.current++; };
  }, [load]);

  if (denial) {
    return (
      <div className="stack" role="alert">
        <Link to="/cases" className="text-action"><Icon name="arrow" className="rotate-arrow" size={14} />All cases</Link>
        <Banner tone="danger" title={denial.title}>
          {denial.body}
          {denial.ruleId && <div className="mono tiny" style={{ marginTop: 7 }}>rule: {denial.ruleId}</div>}
          <div className="tiny" style={{ marginTop: 7, opacity: .85 }}>
            This denial has been written to the audit trail, with your identity, the purpose you selected
            and the rule that refused you.
          </div>
        </Banner>
      </div>
    );
  }
  if (!detail) return <Loading what="Opening case" error={error} onRetry={load} />;

  const c = detail.case;
  const level = sensitivity(c.sensitivity);

  return (
    <div className="workspace-page case-workspace-page">
      <Link to="/cases" className="text-action back-link"><Icon name="arrow" className="rotate-arrow" size={14} />Case register</Link>
      <section className="case-workspace-hero">
        <div><div className="case-identifier"><Icon name="folder" size={16} />{c.caseNumber}</div><h1>{c.title}</h1>
          <div className="row"><Chip>{c.status.replace(/_/g, ' ')}</Chip><Chip tone={level.chip}>L{c.sensitivity} {level.label}</Chip>{c.sensitiveMode && <Chip tone="seal"><Icon name="lock" size={12} />Women Safety</Chip>}</div>
        </div>
        <button className="primary" onClick={() => setUpload(true)}><Icon name="plus" size={16} />Capture document</button>
      </section>
      <nav className="case-resource-links" aria-label="Case evidence workspaces">
        <Link to={`/documents?caseId=${encodeURIComponent(c.id)}`}><Icon name="file" size={16} />Document library<Icon name="arrow" size={14} /></Link>
        <Link to={`/evidence?caseId=${encodeURIComponent(c.id)}`}><Icon name="box" size={16} />Physical exhibits<Icon name="arrow" size={14} /></Link>
      </nav>

      {c.sensitiveMode && (
        <Banner tone="seal" title="Protected matter · Sensitive Case Mode">
          Assigned access only. The complainant is identified as <strong className="mono">{c.victimPseudonym ?? 'a pseudonym'}</strong>.
          <details className="protection-details"><summary>Protection controls</summary>
          This case does not appear in station-wide listings. Rank alone grants nothing: access requires
          explicit assignment. Every view is watermarked, bulk export and print are disabled, and the
          complainant appears everywhere as{' '}
          <strong className="mono">{c.victimPseudonym ?? 'a pseudonym'}</strong> - her name is not in any
          working document.
          {detail.sectionsAssessment.matched.length > 0 && (
            <div className="tiny" style={{ marginTop: 6 }}>
              Triggered by: {detail.sectionsAssessment.matched.join('; ')}
            </div>
          )}
          </details>
        </Banner>
      )}

      <div className="workspace-summary" aria-label="Case summary">
        <div><span>Current documents</span><strong>{detail.documents.length}</strong><small>{detail.allDocuments.length} including superseded versions</small></div>
        <div><span>Open deadlines</span><strong>{detail.deadlines.filter((deadline) => deadline.status === 'open').length}</strong><small>Statutory obligations for this matter</small></div>
        <div><span>Assigned officers</span><strong>{detail.assignments.length}</strong><small>Explicit case-level assignments</small></div>
      </div>

      <div className="case-workspace-layout">
      <div className="workspace-record">
      <Card tight>
        <WorkspaceTabs
          value={tab} onChange={setTab}
          tabs={[
            { id: 'documents', label: `Documents (${detail.documents.length})` },
            { id: 'timeline', label: 'Chronology' },
            { id: 'deadlines', label: `Deadlines (${detail.deadlines.filter((d) => d.status === 'open').length})` },
            { id: 'entities', label: `Entities (${detail.entities.length})` },
            { id: 'people', label: 'People & vault' },
          ]}
        />
        <div id="case-workspace-panel" role="tabpanel" aria-labelledby={`case-tab-${tab}`} tabIndex={0} style={{ padding: tab === 'documents' ? 0 : 20 }}>
          {tab === 'documents' && <DocumentTable documents={detail.documents} />}
          {tab === 'timeline' && (detail.timeline.length === 0 ? <Empty>No events recorded for this case yet.</Empty> :
            <div className="timeline">
              {detail.timeline.map((event, index) => (
                <div className="ev" key={`${event.ref}-${index}`}>
                  <div className="when">{when(event.at)}</div>
                  <div className="what">{event.label}</div>
                </div>
              ))}
            </div>
          )}
          {tab === 'deadlines' && <DeadlineList deadlines={detail.deadlines} onDone={load} toast={toast} />}
          {tab === 'entities' && (
            detail.entities.length === 0 ? <Empty>No entities extracted yet.</Empty> : (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Extracted entities — scroll horizontally to see all fields">
                <table>
                  <caption className="sr-only">Extracted entities and verification state</caption>
                  <thead><tr><th scope="col">Type</th><th scope="col">Value</th><th scope="col">Mentions</th><th scope="col">Confidence</th><th scope="col">State</th></tr></thead>
                  <tbody>
                    {detail.entities.map((entity) => (
                      <tr key={`${entity.type}-${entity.normalised}`}>
                        <td><Chip tone="n">{entity.type}</Chip></td>
                        <td className="mono small">{entity.value}</td>
                        <td className="num">{entity.mentions}</td>
                        <td className="num small">{Math.round(entity.confidence * 100)}%</td>
                        <td>{entity.verified
                          ? <Chip tone="ok">human verified</Chip>
                          : <Chip tone="warn">machine-generated</Chip>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
          {tab === 'people' && (
            <div className="grid c2">
              <div>
                <h4 className="muted" style={{ marginBottom: 9 }}>ASSIGNED</h4>
                <div className="stack" style={{ gap: 7 }}>
                  {detail.assignments.length === 0 && <div className="small muted">No officers assigned.</div>}
                  {detail.assignments.map((person) => (
                    <div key={person.id} className="row" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <div className="small" style={{ fontWeight: 600 }}>{person.full_name}</div>
                        <div className="tiny muted">{person.designation}</div>
                      </div>
                      <Chip tone="a">{person.role}</Chip>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="muted" style={{ marginBottom: 9 }}>IDENTITY VAULT</h4>
                {detail.vault.length === 0 ? <div className="small muted">No protected identities on this case.</div> : (
                  <div className="stack" style={{ gap: 7 }}>
                    {detail.vault.map((entry) => (
                      <div key={entry.id} className="row" style={{ justifyContent: 'space-between' }}>
                        <span className="mono small">{entry.pseudonym}</span>
                        <Chip tone="seal">{entry.subject_kind.replace(/_/g, ' ')}</Chip>
                      </div>
                    ))}
                    <div className="tiny muted">
                      Real particulars are encrypted separately. Revealing one needs dual authorisation,
                      a written justification and a waiting period - see the Women Safety console.
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Card>
      </div>
      <aside className="stack case-insights" aria-label="Case details and completeness">
        <Card title="File readiness" sub="Required document set">
          <div className="readiness-value">{detail.completeness.percent}<span>% complete</span></div>
          <Meter value={detail.completeness.percent / 100} tone={detail.completeness.percent === 100 ? 'ok' : detail.completeness.percent > 60 ? 'warn' : 'danger'} />
          {detail.completeness.missing.length === 0
            ? <p className="small muted assurance-note">Every document this offence class requires is present.</p>
            : <div className="missing-documents"><h4>Still needed</h4><ul>{detail.completeness.missing.map((item) => <li key={item.docType}><Icon name="file" size={14} /><div><strong>{item.label}</strong><small>{item.basis}</small></div></li>)}</ul></div>}
        </Card>
        <Card title="Case particulars">
          <dl className="case-particulars"><dt>Sections</dt><dd>{c.sections.join(', ') || '—'}</dd><dt>Offence category</dt><dd>{c.offenceCategory.replace(/_/g, ' ')}</dd><dt>Registered</dt><dd>{when(c.registeredAt)}</dd><dt>Station / district</dt><dd>{c.station}<br />{c.district}</dd><dt>Complainant</dt><dd className="mono">{c.victimPseudonym ?? '—'}</dd></dl>
          {c.victimPseudonym && <div className="vault-note">Protected identity. Real particulars are held separately in the identity vault.</div>}
        </Card>
        <div className="workspace-guidance"><span className="page-kicker">Purpose-bound workspace</span><p>Access depends on your assignment, clearance and selected purpose. A visible case does not grant access to every document.</p></div>
      </aside>
      </div>

      {upload && <UploadModal caseId={c.id} sensitiveMode={c.sensitiveMode} onClose={() => setUpload(false)}
                              onDone={() => { setUpload(false); load(); }} />}
    </div>
  );
}

function WorkspaceTabs({ tabs, value, onChange }: {
  tabs: { id: Tab; label: string }[]; value: Tab; onChange: (id: Tab) => void;
}) {
  return <div className="tabs" role="tablist" aria-label="Case workflow">
    {tabs.map((item, index) => <button key={item.id} id={`case-tab-${item.id}`} role="tab"
      className={item.id === value ? 'on' : ''} aria-selected={item.id === value}
      aria-controls="case-workspace-panel" tabIndex={item.id === value ? 0 : -1}
      onClick={() => onChange(item.id)} onKeyDown={(event) => {
        let next: number;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        onChange(tabs[next]!.id);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
      }}>{item.label}</button>)}
  </div>;
}

function DocumentTable({ documents }: { documents: Doc[] }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const rows = documents.filter((doc) => `${doc.title} ${doc.docType.replace(/_/g, ' ')} ${doc.language}`.toLowerCase().includes(term));
  if (documents.length === 0) return <Empty>No documents in this case yet. Use “Capture document” to add the first record.</Empty>;
  return (
    <div className="evidence-register">
      <div className="evidence-toolbar"><div><h3>Document register</h3><span className="tiny muted" role="status">{rows.length} of {documents.length} current documents</span></div>
        <div><label htmlFor="document-filter" className="sr-only">Filter documents by title, type or language</label><input id="document-filter" type="search" placeholder="Filter documents…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      </div>
      {rows.length === 0 ? <Empty>No documents match. <button className="sm" onClick={() => setQuery('')}>Clear search</button></Empty> : <div className="table-wrap" tabIndex={0} role="region" aria-label="Documents — scroll horizontally to see all fields">
      <table className="document-table">
        <caption className="sr-only">Current documents in this case</caption>
        <thead><tr><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Fingerprint</th><th scope="col">Integrity</th><th scope="col">Sealed</th></tr></thead>
        <tbody>
          {rows.map((doc) => (
            <tr key={doc.id}>
              <td>
                <Link to={`/documents/${doc.id}`} style={{ fontWeight: 600 }}>{doc.title}</Link>
                <div className="tiny muted">
                  v{doc.version} · {bytes(doc.sizeBytes)} · {doc.language}
                  {doc.renditionType && ` · ${doc.renditionType} rendition`}
                </div>
              </td>
              <td className="small">{doc.docType.replace(/_/g, ' ')}</td>
              <td><span className="hash">{shortHash(doc.hash.value, 12, 8)}</span></td>
              <td>
                <div className="row" style={{ gap: 4 }}>
                  {doc.integrityStatus === 'compromised'
                    ? <Chip tone="danger">ALTERED</Chip>
                    : <Chip tone="ok">{doc.integrityStatus}</Chip>}
                  {doc.sealedCover && <Chip tone="seal">sealed cover</Chip>}
                  {doc.legalHold && <Chip tone="warn">legal hold</Chip>}
                </div>
              </td>
              <td className="small">{when(doc.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>}
      <div className="evidence-footnote">Current versions only · access to each document is evaluated separately<span className="mobile-scroll-hint"> · Scroll table to view all fields →</span></div>
    </div>
  );
}

function DeadlineList({ deadlines, onDone, toast }: {
  deadlines: Detail['deadlines']; onDone: () => void; toast: ReturnType<typeof useApp>['toast'];
}) {
  if (deadlines.length === 0) return <Empty>No statutory deadlines computed for this case.</Empty>;
  return (
    <div className="stack">
      {deadlines.map((deadline) => {
        const tone = deadline.status === 'met' ? 'ok' : deadlineTone(deadline.percentElapsed);
        return (
          <div key={deadline.id} className="card" style={{ boxShadow: 'none' }}>
            <div className="body">
              <div className="spread" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row" style={{ gap: 7 }}>
                    <strong>{deadline.kind.replace(/_/g, ' ')}</strong>
                    <Chip tone={tone}>{deadline.status}</Chip>
                  </div>
                  <div className="small muted" style={{ marginTop: 4 }}>{deadline.description}</div>
                  <div className="tiny mono muted" style={{ marginTop: 4 }}>{deadline.statuteRef}</div>
                </div>
                {deadline.status === 'open' && (
                  <button className="sm" onClick={() => {
                    const reason = deadline.percentElapsed >= 1
                      ? window.prompt('This deadline has passed. Record the reason for delay - it becomes part of the permanent case record.') ?? undefined
                      : undefined;
                    api.post(`/security/deadlines/${deadline.id}/complete`, { delayReason: reason })
                      .then(() => { toast('ok', 'Deadline marked complete'); onDone(); })
                      .catch((error) => toast('danger', 'Could not update', String(error)));
                  }}>Mark complete</button>
                )}
              </div>
              <div style={{ marginTop: 10 }}>
                <Meter value={deadline.percentElapsed} tone={tone} />
                <div className="row tiny muted" style={{ marginTop: 5, justifyContent: 'space-between' }}>
                  <span>{elapsedLabel(deadline.percentElapsed)}</span>
                  <span>
                    due {when(deadline.dueAt)}
                    {deadline.daysRemaining < 0
                      ? ` · ${Math.abs(deadline.daysRemaining)} days overdue`
                      : ` · ${deadline.daysRemaining} days left`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const DOC_TYPES = [
  ['case_diary', 'Case diary'], ['witness_statement', 'Witness statement'],
  ['victim_statement', 'Victim statement (woman officer required in sensitive cases)'],
  ['seizure_memo', 'Seizure memo'], ['arrest_memo', 'Arrest memo'], ['site_plan', 'Site plan'],
  ['scene_photograph', 'Scene photograph'], ['medical_report', 'Medical examination report'],
  ['fsl_report', 'FSL report'], ['chargesheet', 'Charge sheet'], ['correspondence', 'Correspondence'],
];

function UploadModal({ caseId, sensitiveMode, onClose, onDone }: {
  caseId: string; sensitiveMode: boolean; onClose: () => void; onDone: () => void;
}) {
  const { toast, purpose } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState('case_diary');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  const submit = async () => {
    if (!file) return;
    setBusy(true); setError(null);
    const form = new FormData();
    form.append('caseId', caseId);
    form.append('title', title || file.name);
    form.append('docType', docType);
    form.append('docClass', docType.includes('statement') ? 'statement' : docType.includes('report') ? 'forensic' : 'investigation');
    form.append('purpose', purpose);
    form.append('captureMeta', JSON.stringify({
      source: 'web-console', capturedAt: new Date().toISOString(),
      userAgent: navigator.userAgent.slice(0, 90),
    }));
    form.append('file', file);
    try {
      const result = await api.upload<{ documentId: string; hash: { value: string }; blockNumber: number | null; message: string }>('/documents', form);
      toast('ok', result.blockNumber === null ? 'Captured; anchor pending' : 'Document captured', result.message);
      onDone();
    } catch (caught) {
      setError(denialMessage(caught) ?? { title: 'Upload failed', body: String(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="modal capture-dialog" aria-labelledby="capture-dialog-title" aria-busy={busy}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (!busy && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) onClose();
      }}>
      <header><h2 id="capture-dialog-title">Capture and seal a document</h2><button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onClose}><Icon name="close" /></button></header>
      <div className="body">
      {error && <div role="alert" style={{ marginBottom: 13 }}><Banner tone="danger" title={error.title}>{error.body}</Banner></div>}
      <div className="field">
        <label htmlFor="capture-file">File</label>
        <input id="capture-file" type="file" disabled={busy} onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          setFile(picked);
          if (picked && !title) setTitle(picked.name.replace(/\.[^.]+$/, ''));
        }} />
      </div>
      <div className="field">
        <label htmlFor="capture-title">Title</label>
        <input id="capture-title" disabled={busy} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Witness statement - …" />
      </div>
      <div className="field">
        <label htmlFor="capture-type">Document type</label>
        <select id="capture-type" disabled={busy} value={docType} onChange={(e) => setDocType(e.target.value)}>
          {DOC_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {sensitiveMode && docType === 'victim_statement' && (
        <Banner tone="warn" title="Statutory role check applies">
          In a sensitive case this statement class may only be created by a woman police officer.
          If your account does not carry that attribute the upload is refused at this point - and the
          attempt is logged.
        </Banner>
      )}
      <div className="tiny muted" style={{ marginTop: 12, lineHeight: 1.6 }}>
        On submit the file is fingerprinted with SHA-256, encrypted under a fresh per-document key,
        signed with your credential, and its fingerprint written to the consortium ledger - in that
        order, before it is stored. This demonstration uses local credentials, not a production digital signature.
      </div>
      </div>
      <footer>
        <button className="ghost" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!file || busy} onClick={submit}>
          {busy ? 'Sealing…' : 'Hash, encrypt, sign and anchor'}
        </button>
      </footer>
    </dialog>
  );
}
