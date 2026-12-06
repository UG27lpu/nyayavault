import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { ref, requestMessage, useApiResource, type CasePeople } from '../lib/workspace.ts';
import { when } from '../lib/format.ts';
import CaseScope, { WorkspaceIcon, WorkspaceNotice, WorkspaceState } from '../components/CaseScope.tsx';
import { Chip } from '../components/ui.tsx';

type Transfer = {
  id: string; fromUserId: string; toUserId: string; reason: string; location: string;
  status: string; requestedAt: string; resolvedAt: string | null; responseReason: string | null;
};
type Exhibit = {
  id: string; caseId: string; label: string; description: string; tagType: string; tagId: string;
  location: string; sealStatus: string; custodianId: string | null; revision: number;
};
type ExhibitEvent = {
  id: string; sequence: number; action: string; actorId: string; reason: string;
  createdAt: string; eventHash: string; anchorId: string | null; anchorStatus: string; credentialType: string;
};
type Detail = { exhibit: Exhibit; pendingTransfer: Transfer | null; events: ExhibitEvent[]; transfers: Transfer[] };
const SEALS = ['intact', 'broken', 'resealed', 'unsealed'];
const HANDLERS = ['io', 'supervisor', 'fsl', 'court', 'records'];

export default function Evidence() {
  const { purpose } = useApp();
  return <div className="workspace-page evidence-workspace">
    <header className="page-heading ew-page-heading">
      <div><div className="page-kicker">Evidence repository</div><h1>Every item. Every handoff.</h1><p className="page-description">A clear line of custody, from collection to the next custodian.</p></div>
      <Link className="ew-button" to="/documents"><WorkspaceIcon name="file" /> Document library <WorkspaceIcon name="arrow" size={15} /></Link>
    </header>
    <CaseScope>{(caseId) => <EvidenceCase key={`${caseId}:${purpose}`} caseId={caseId} />}</CaseScope>
  </div>;
}

function EvidenceCase({ caseId }: { caseId: string }) {
  const { purpose, user, assignments } = useApp();
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState('');
  const [registering, setRegistering] = useState(false);
  const [search, setSearch] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const query = `?purpose=${ref(purpose)}`;
  const list = useApiResource<{ exhibits: (Exhibit & { pendingTransfer: Transfer | null })[] }>(`/exhibits?caseId=${ref(caseId)}&purpose=${ref(purpose)}`, revision);
  const people = useApiResource<CasePeople>(`/cases/${ref(caseId)}${query}`);
  // Display hints, not authorization. The backend checks policy and current assignment on every mutation.
  const handler = HANDLERS.includes(assignments[caseId] ?? '') && ['sho', ...HANDLERS].includes(user!.role);
  const changed = () => setRevision((n) => n + 1);
  if (!list.data) return <section className="panel"><WorkspaceState title="Loading physical exhibits…" error={list.error} onRetry={list.retry} icon="box" /></section>;
  const exhibits = list.data.exhibits;
  const active = selected || exhibits[0]?.id;
  const term = search.trim().toLowerCase();
  const visible = exhibits.filter((item) => (!pendingOnly || item.pendingTransfer) && (!term || `${item.label} ${item.tagId} ${item.location}`.toLowerCase().includes(term)));
  const name = (id: string | null) => people.data?.assignments.find((person) => person.id === id)?.full_name ?? id ?? 'Unassigned';
  return <>
    <div className="ew-metrics" aria-label="Case exhibit summary">
      <div className="metric-card"><WorkspaceIcon name="box" /><span>Registered items</span><strong>{exhibits.length}</strong></div>
      <div className="metric-card"><WorkspaceIcon name="clock" /><span>Pending handoffs</span><strong>{exhibits.filter((item) => item.pendingTransfer).length}</strong></div>
      <div className="metric-card"><WorkspaceIcon name="users" /><span>In your custody</span><strong>{exhibits.filter((item) => item.custodianId === user!.id).length}</strong></div>
    </div>
    <div className="ew-section-heading"><div><h2>Physical exhibits</h2><p>One case. A complete record of each item.</p></div>
      {handler && <button className="ew-button ew-button-primary" onClick={() => setRegistering(true)}><WorkspaceIcon name="plus" /> Register physical evidence</button>}
    </div>
    <div className="ew-exhibit-layout">
      <section className="panel ew-register" aria-label="Physical exhibit register">
        <div className="ew-register-tools">
          <div className="ew-search"><WorkspaceIcon name="search" /><input aria-label="Find a physical exhibit" type="search" placeholder="Find an item, tag or location" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <div className="ew-register-switch"><button className={!pendingOnly ? 'ew-switch-active' : ''} aria-pressed={!pendingOnly} onClick={() => setPendingOnly(false)}>All items <span>{exhibits.length}</span></button><button className={pendingOnly ? 'ew-switch-active' : ''} aria-pressed={pendingOnly} onClick={() => setPendingOnly(true)}>Pending handoff</button></div>
        </div>
        {!visible.length ? <WorkspaceState title={exhibits.length ? 'No matching exhibits' : 'Your register starts here'} icon="box">{exhibits.length ? 'Try another search or view all items.' : 'Register a physical item to start its custody record.'}</WorkspaceState> : <div className="ew-exhibit-list">
          {visible.map((item) => <button key={item.id} className={`ew-exhibit-item${active === item.id ? ' is-selected' : ''}`} aria-pressed={active === item.id} onClick={() => setSelected(item.id)}>
            <span className="ew-item-heading"><span className="ew-item-icon"><WorkspaceIcon name="box" /></span><strong>{item.label}</strong><WorkspaceIcon name="arrow" size={15} /></span>
            <span className="ew-item-tag">{item.tagType.toUpperCase()} · {item.tagId}</span>
            <span className="ew-item-location"><WorkspaceIcon name="folder" size={14} /> {item.location}</span>
            <span className="ew-item-bottom"><span className="ew-custodian-name">{name(item.custodianId)}</span><Chip tone={item.pendingTransfer ? 'warn' : item.sealStatus === 'broken' ? 'danger' : 'n'}>{item.pendingTransfer ? 'Handoff pending' : `Seal ${item.sealStatus}`}</Chip></span>
          </button>)}
        </div>}
        <footer className="ew-register-footer">{visible.length} of {exhibits.length} items in this case</footer>
      </section>
      {active ? <ExhibitDetail key={active} exhibitId={active} query={query} revision={revision} handler={handler} people={people.data} peopleError={people.error} onChanged={changed} /> : <section className="panel"><WorkspaceState title="The whole story, in one place" icon="shield" >An item's location, seal, custodian and signed history will appear here.</WorkspaceState></section>}
    </div>
    <p className="ew-footnote"><WorkspaceIcon name="lock" size={13} /> Case assignment and clearance govern access. Each action is rechecked by the server.</p>
    {registering && <RegisterDialog caseId={caseId} query={query} onClose={() => setRegistering(false)} onDone={(id) => { setRegistering(false); setSelected(id); setSearch(''); setPendingOnly(false); changed(); }} />}
  </>;
}

function RegisterDialog({ caseId, query, onClose, onDone }: { caseId: string; query: string; onClose: () => void; onDone: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => { element?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const value = (name: string) => String(values.get(name) ?? '').trim();
    setBusy(true); setError(null);
    try {
      const result = await api.post<{ exhibit: Exhibit }>(`/exhibits${query}`, {
        caseId, label: value('label'), description: value('description'), location: value('location'),
        tagType: value('tagType'), ...(value('tagId') ? { tagId: value('tagId') } : {}), sealStatus: value('sealStatus'),
      });
      onDone(result.exhibit.id);
    } catch (caught) { setError(requestMessage(caught)); }
    finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="ew-dialog" aria-labelledby="register-title" aria-describedby="register-description" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={submit} aria-busy={busy}>
      <header className="ew-dialog-header"><span className="ew-item-icon"><WorkspaceIcon name="box" size={23} /></span><button className="ew-icon-button" type="button" aria-label="Close registration" disabled={busy} onClick={onClose}><WorkspaceIcon name="close" /></button></header>
      <div className="ew-dialog-intro"><div className="page-kicker">New exhibit</div><h2 id="register-title">Register physical evidence</h2><p id="register-description">Start a signed custody record. You will be recorded as the current custodian.</p></div>
      {error && <ActionError message={error} />}
      <fieldset disabled={busy} className="ew-form-fields">
        <div className="field"><label htmlFor="exhibit-label">Item label</label><input id="exhibit-label" name="label" required maxLength={200} placeholder="e.g. Sealed mobile device" autoFocus /></div>
        <div className="field"><label htmlFor="exhibit-description">Description</label><textarea id="exhibit-description" name="description" required maxLength={4000} rows={3} placeholder="Identify the item and its collection circumstances" /></div>
        <div className="ew-field-pair"><div className="field"><label htmlFor="exhibit-location">Current location</label><input id="exhibit-location" name="location" required maxLength={500} placeholder="Storage room, locker or facility" /></div>
          <div className="field"><label htmlFor="exhibit-seal">Seal state</label><select id="exhibit-seal" name="sealStatus">{SEALS.map((v) => <option key={v}>{v}</option>)}</select></div></div>
        <div className="ew-field-pair"><div className="field"><label htmlFor="exhibit-tag-type">Tag type</label><select id="exhibit-tag-type" name="tagType">{['qr', 'barcode', 'rfid', 'manual'].map((v) => <option key={v}>{v}</option>)}</select></div>
          <div className="field"><label htmlFor="exhibit-tag">Tag identifier (optional)</label><input id="exhibit-tag" name="tagId" maxLength={160} placeholder="Generate automatically" /></div></div>
        <p className="ew-help"><WorkspaceIcon name="lock" size={14} /> Physical-item registration only. No original document is uploaded.</p>
        <footer className="ew-form-actions"><button className="ew-button" type="button" onClick={onClose}>Cancel</button><button className="ew-button ew-button-primary" type="submit">{busy ? 'Registering…' : 'Register item'}<WorkspaceIcon name="arrow" size={16} /></button></footer>
      </fieldset>
    </form>
  </dialog>;
}

function ExhibitDetail({ exhibitId, query, revision, handler, people, peopleError, onChanged }: {
  exhibitId: string; query: string; revision: number; handler: boolean; people: CasePeople | null; peopleError: string | null; onChanged: () => void;
}) {
  const { user, toast } = useApp();
  const { data, error, retry } = useApiResource<Detail>(`/exhibits/${ref(exhibitId)}${query}`, revision);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const mutate = async (path: string, body: unknown) => {
    if (busy) return;
    setBusy(true); setActionError(null);
    try {
      await api.post(`/exhibits/${ref(exhibitId)}/${path}${query}`, body);
      toast('ok', 'Exhibit record updated', 'Custody and anchor state will be reloaded from the server.');
      form.current?.reset(); onChanged();
    } catch (caught) { setActionError(requestMessage(caught)); }
    finally { setBusy(false); }
  };
  if (!data) return <section className="panel"><WorkspaceState title="Loading exhibit history…" error={error} onRetry={retry} icon="box" /></section>;
  const { exhibit, pendingTransfer, events, transfers } = data;
  const custodian = exhibit.custodianId === user!.id;
  const recipient = pendingTransfer?.toUserId === user!.id;
  const name = (id: string | null) => people?.assignments.find((person) => person.id === id)?.full_name ?? id ?? 'Unassigned';
  return <article className="ew-detail-column" aria-busy={busy} aria-label="Selected exhibit">
    <section className="panel ew-exhibit-overview">
      <header className="panel-header ew-panel-header"><div><div className="page-kicker">Exhibit record · revision {exhibit.revision}</div><h2>{exhibit.label}</h2></div><Chip tone={exhibit.sealStatus === 'broken' ? 'danger' : 'ok'}>Seal {exhibit.sealStatus}</Chip></header>
      <div className="ew-panel-content"><p className="ew-item-description">{exhibit.description}</p>
        <dl className="ew-property-grid"><div><dt><WorkspaceIcon name="folder" size={15} /> Current location</dt><dd>{exhibit.location}</dd></div><div><dt><WorkspaceIcon name="users" size={15} /> Current custodian</dt><dd>{name(exhibit.custodianId)}<small>{exhibit.custodianId ?? 'No custodian recorded'}</small></dd></div><div><dt>Tag identifier</dt><dd className="ew-mono">{exhibit.tagId}<small>{exhibit.tagType.toUpperCase()}</small></dd></div><div><dt>Record ID</dt><dd className="ew-mono">{exhibit.id}</dd></div></dl>
      </div>
      {actionError && <div className="ew-panel-content"><ActionError message={actionError} /></div>}
      <div className="ew-custody-action">
        {pendingTransfer ? <>
          <div className="ew-section-heading"><h3><WorkspaceIcon name="clock" /> Handoff awaiting recipient response</h3><Chip tone="warn">Pending</Chip></div>
          <div className="ew-handoff-route"><div><span>From</span><strong>{name(pendingTransfer.fromUserId)}</strong></div><WorkspaceIcon name="arrow" /><div><span>To</span><strong>{name(pendingTransfer.toUserId)}</strong><small>{pendingTransfer.toUserId}</small></div></div>
          <dl className="ew-inline-properties"><dt>Destination</dt><dd>{pendingTransfer.location}</dd><dt>Requested</dt><dd>{when(pendingTransfer.requestedAt)}</dd><dt>Reason</dt><dd>{pendingTransfer.reason}</dd></dl>
          <p className="ew-help">Only the named recipient may acknowledge or reject; only the current custodian may cancel. Custody and location stay unchanged until acknowledgement. Assignment and policy still apply.</p>
          {handler && (custodian || recipient) && <form ref={form} onSubmit={(event) => event.preventDefault()}><fieldset disabled={busy} className="ew-form-fields">
            <div className="field"><label htmlFor="handoff-response">Response reason</label><textarea id="handoff-response" name="reason" required maxLength={2000} rows={2} placeholder={recipient ? 'Record the receipt or reason for rejection' : 'Explain why this handoff is being cancelled'} /></div>
            <div className="ew-actions">{(recipient ? ['acknowledge', 'reject'] : ['cancel']).map((action) => <button key={action} type="button" className={`ew-button${action === 'acknowledge' ? ' ew-button-primary' : ''}`} onClick={() => {
              if (!form.current?.reportValidity()) return;
              const reason = String(new FormData(form.current).get('reason')).trim();
              void mutate(`transfers/${ref(pendingTransfer.id)}/${action}`, { reason });
            }}>{action === 'acknowledge' ? <><WorkspaceIcon name="check" /> Acknowledge receipt</> : action === 'reject' ? 'Reject handoff' : 'Cancel handoff'}</button>)}</div>
          </fieldset></form>}
        </> : custodian && handler ? <form ref={form} onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          void mutate('transfers', { toUserId: values.get('toUserId'), location: String(values.get('location')).trim(), reason: String(values.get('reason')).trim() });
        }}>
          <h3><WorkspaceIcon name="users" /> Initiate handoff</h3><p className="ew-help">As the recorded custodian, you can propose a transfer to an assigned handler. The server checks recipient eligibility.</p>
          {peopleError && <ActionError message={`Recipient assignments unavailable: ${peopleError}`} />}
          <fieldset disabled={busy || !people} className="ew-form-fields"><div className="ew-field-pair">
            <div className="field"><label htmlFor="handoff-recipient">Assigned recipient</label><select id="handoff-recipient" name="toUserId" required defaultValue=""><option value="">Select an assigned handler</option>{people?.assignments.filter((person) => person.id !== user!.id && HANDLERS.includes(person.role)).map((person) => <option key={person.id} value={person.id}>{person.full_name} · {person.designation} · {person.id}</option>)}</select></div>
            <div className="field"><label htmlFor="handoff-location">Destination location</label><input id="handoff-location" name="location" required maxLength={500} placeholder="Where the item will be held" /></div>
          </div><div className="field"><label htmlFor="handoff-reason">Reason for transfer</label><textarea id="handoff-reason" name="reason" required maxLength={2000} rows={2} placeholder="Purpose of this handoff" /></div>
            <button type="submit" className="ew-button ew-button-primary">{busy ? 'Submitting…' : 'Initiate transfer'}<WorkspaceIcon name="arrow" size={16} /></button>
          </fieldset>
        </form> : <p className="ew-help"><WorkspaceIcon name="lock" size={14} /> Only the recorded current custodian can initiate a handoff. This account has no handoff action available.</p>}
      </div>
    </section>
    <section className="panel">
      <header className="panel-header ew-panel-header"><div><h2>Custody & anchor history</h2><p>Signed lifecycle events, with proof status.</p></div><WorkspaceIcon name="history" /></header>
      <div className="ew-panel-content">
        {!events.length ? <WorkspaceState title="No lifecycle events yet" icon="box">Legacy items may have no anchor history. No custody history is inferred.</WorkspaceState> : <ol className="ew-event-timeline">{[...events].reverse().map((event) => <li key={event.id}>
          <span className={`ew-timeline-marker${event.anchorStatus === 'anchored' ? ' is-anchored' : ''}`}><WorkspaceIcon name={event.anchorStatus === 'anchored' ? 'check' : 'clock'} size={13} /></span>
          <div className="ew-event-body"><div className="ew-section-heading"><strong>{event.action.replace(/_/g, ' ')}</strong><Chip tone={event.anchorStatus === 'anchored' ? 'ok' : 'warn'}>{event.anchorStatus}</Chip></div>
            <p>{event.reason}</p><div className="ew-help">{name(event.actorId)} · {when(event.createdAt)}</div>
            <details className="ew-proof"><summary>View signed proof <span>#{event.sequence}</span></summary><dl className="ew-inline-properties"><dt>Credential</dt><dd>{event.credentialType}</dd><dt>Fingerprint</dt><dd className="ew-mono">{event.eventHash}</dd><dt>Anchor ID</dt><dd className="ew-mono">{event.anchorId ?? 'Not yet anchored'}</dd></dl></details>
            {custodian && handler && event.anchorStatus !== 'anchored' && <button className="ew-button ew-button-small" disabled={busy} onClick={() => void mutate(`events/${ref(event.id)}/anchor`, undefined)}>Retry anchor</button>}
          </div>
        </li>)}</ol>}
        <p className="ew-help">Pending or failed anchoring never rolls back a recorded handoff. Demo ledger and simulated signatures are not production trust guarantees.</p>
        {transfers.length > 0 && <details className="ew-transfer-history"><summary>Transfer history <span>{transfers.length}</span></summary>{[...transfers].reverse().map((transfer) => <div key={transfer.id} className="ew-transfer-entry">
          <div className="ew-section-heading"><strong>{name(transfer.fromUserId)} <WorkspaceIcon name="arrow" size={13} /> {name(transfer.toUserId)}</strong><Chip>{transfer.status}</Chip></div>
          <p>{transfer.reason} · {transfer.location}</p><div className="ew-help">Requested {when(transfer.requestedAt)}{transfer.resolvedAt && ` · resolved ${when(transfer.resolvedAt)}`}</div>{transfer.responseReason && <p>Response: {transfer.responseReason}</p>}
        </div>)}</details>}
      </div>
    </section>
  </article>;
}

function ActionError({ message }: { message: string }) {
  return <div role="alert"><WorkspaceNotice tone="danger" title="Request could not be completed">{message}</WorkspaceNotice></div>;
}
