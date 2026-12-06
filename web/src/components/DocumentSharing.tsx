import { useState, type FormEvent } from 'react';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { ref, requestMessage, useApiResource } from '../lib/workspace.ts';
import { when } from '../lib/format.ts';
import { Chip } from './ui.tsx';
import { WorkspaceIcon, WorkspaceNotice, WorkspaceState } from './CaseScope.tsx';

type Scope = 'read' | 'comment' | 'download';
type Grant = {
  shareId: string; documentIds: string[] | null; granteeId: string; grantedBy: string;
  purpose: string; scope: Scope[] | null; expiresAt: string; revokedAt: string | null;
  createdAt: string; active: boolean;
};

export default function DocumentSharing({ documentId }: { documentId: string }) {
  const { toast } = useApp();
  const [revision, setRevision] = useState(0);
  const path = `/documents/${ref(documentId)}/shares`;
  const { data, error, retry } = useApiResource<{ shares: Grant[]; canManage: boolean }>(`${path}?purpose=DISCLOSURE`, revision);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const mutate = async (operation: () => Promise<{ anchorStatus?: string }>, label: string) => {
    if (busy) return;
    setBusy(true); setActionError(null);
    try {
      const result = await operation();
      toast('ok', label, result.anchorStatus === 'pending' ? 'Grant state saved; audit proof is pending anchoring.' : 'Grant state saved. Access is rechecked on each request.');
      setConfirm(null); setRevision((n) => n + 1);
    } catch (caught) { setActionError(requestMessage(caught)); }
    finally { setBusy(false); }
  };
  if (!data) return <WorkspaceState title="Loading sharing grants…" error={error} onRetry={retry} icon="lock" />;
  const active = data.shares.filter((grant) => grant.active && Date.parse(grant.expiresAt) > Date.now());
  const history = data.shares.filter((grant) => !active.includes(grant));
  const grants = (items: Grant[], historical = false) => !items.length ? <div className="ew-grants-empty"><WorkspaceIcon name={historical ? 'history' : 'users'} size={22} /><strong>{historical ? 'No grant history yet' : 'No active grants'}</strong><p>{historical ? 'Expired and revoked grants remain here for reference.' : data.canManage ? 'Create a scoped grant to share this document with another account.' : 'There are no active grants addressed to this account.'}</p></div> : <ul className="ew-grant-list">{items.map((grant) => {
    const isActive = active.includes(grant);
    const singleDocument = grant.documentIds?.length === 1 && grant.documentIds[0] === documentId;
    return <li key={grant.shareId} className={`ew-grant-record${historical ? ' is-historical' : ''}`}>
      <div className="ew-grant-heading"><span className="ew-recipient-avatar"><WorkspaceIcon name="users" size={18} /></span><div><span className="ew-label">Recipient account</span><strong className="ew-mono">{grant.granteeId}</strong></div><Chip tone={isActive ? 'ok' : 'n'}>{grant.revokedAt ? 'Revoked' : isActive ? 'Active' : Date.parse(grant.expiresAt) <= Date.now() ? 'Expired' : 'Inactive'}</Chip></div>
      <div className="ew-grant-scopes"><Chip>{grant.scope?.includes('read') ? 'Read scope' : 'Invalid scope'}</Chip><Chip tone={grant.scope?.includes('download') ? 'warn' : 'n'}>{grant.scope?.includes('download') ? 'Download scope' : 'No download scope'}</Chip>{grant.scope?.includes('comment') && <Chip>Comment scope recorded</Chip>}<span>{grant.purpose.toLowerCase().replace(/_/g, ' ')}</span></div>
      <div className="ew-grant-expiry"><WorkspaceIcon name="clock" size={14} /><span>{grant.revokedAt ? `Revoked ${when(grant.revokedAt)}` : `Expires ${when(grant.expiresAt)}`}</span>
        {data.canManage && singleDocument && !grant.revokedAt && confirm !== grant.shareId && <button className="ew-text-button ew-text-danger" disabled={busy} onClick={() => setConfirm(grant.shareId)}>Revoke grant</button>}
      </div>
      {!singleDocument && <p className="ew-help">{grant.documentIds?.length === 0 ? 'Whole-case grant' : 'Multi-document or invalid grant'}. This grant cannot be revoked from document detail.</p>}
      {confirm === grant.shareId && data.canManage && singleDocument && !grant.revokedAt && <div className="ew-revoke-confirm"><p>Revoke this grant? Existing copies and other access rights are not removed.</p><div className="ew-actions"><button className="ew-button ew-button-danger ew-button-small" disabled={busy} onClick={() => void mutate(() => api.delete(`${path}/${ref(grant.shareId)}`), 'Sharing grant revoked')}>Confirm revoke</button><button className="ew-button ew-button-small" disabled={busy} onClick={() => setConfirm(null)}>Keep grant</button></div></div>}
      <details className="ew-proof"><summary>Grant details</summary><dl className="ew-inline-properties"><dt>Granted by</dt><dd className="ew-mono">{grant.grantedBy}</dd><dt>Created</dt><dd>{when(grant.createdAt)}</dd><dt>Expires</dt><dd>{when(grant.expiresAt)}</dd><dt>Grant ID</dt><dd className="ew-mono">{grant.shareId}</dd></dl></details>
    </li>;
  })}</ul>;
  return <div className="ew-sharing" aria-busy={busy}>
    <div className="ew-sharing-intro"><div><h2>Share with intention.</h2><p>Give the right account the right access, for the right amount of time.</p></div><span className="ew-access-note"><WorkspaceIcon name="lock" size={14} /> {data.canManage ? 'You can manage grants' : 'Your grants only'}</span></div>
    {actionError && <div role="alert"><WorkspaceNotice tone="danger" title="Sharing change failed">{actionError}</WorkspaceNotice></div>}
    <div className="ew-sharing-layout">
      <div className="ew-sharing-records">
        <section className="panel"><header className="panel-header ew-panel-header"><h3>Active grants ({active.length})</h3><button className="ew-icon-button" aria-label="Refresh grants" disabled={busy} onClick={() => { setConfirm(null); setRevision((n) => n + 1); }}><WorkspaceIcon name="history" size={16} /></button></header>{grants(active)}</section>
        <section className="panel"><header className="panel-header ew-panel-header"><h3>Grant history ({history.length})</h3><WorkspaceIcon name="history" size={17} /></header>{grants(history, true)}</section>
        <p className="ew-help">{data.canManage ? 'Management is checked with purpose DISCLOSURE. The server validates every change.' : 'This account cannot manage grants. Only your own grant history is shown.'} Grants never override policy denials or other access rights.</p>
        <WorkspaceNotice tone="warn" title="Downloads expose the original bytes">Download scope permits retrieving an unwatermarked original. Copies cannot be recalled. Read scope permits document detail, not the original file.</WorkspaceNotice>
      </div>
      <aside className="ew-share-sidebar" aria-label={data.canManage ? 'Create a sharing grant' : 'About sharing scopes'}>
        {data.canManage ? <CreateGrant busy={busy} onCreate={(body) => void mutate(() => api.post(path, body), 'Sharing grant created')} /> : <section className="panel ew-panel-content"><WorkspaceIcon name="shield" size={25} /><h3>Access is purpose-bound</h3><p className="ew-help">Your grant applies to this document, its stated purpose and expiry. It does not open the rest of the case or confer sharing-management rights.</p></section>}
        <p className="ew-help"><WorkspaceIcon name="lock" size={13} /> Comment scope can be recorded, but there is no comment-posting endpoint or interface.</p>
      </aside>
    </div>
  </div>;
}

function CreateGrant({ busy, onCreate }: { busy: boolean; onCreate: (body: { granteeId: string; purpose: string; scope: Scope[]; days: number }) => void }) {
  const { purposeCodes } = useApp();
  const [download, setDownload] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    onCreate({ granteeId: String(values.get('granteeId')).trim(), purpose: String(values.get('grantPurpose')),
      scope: ['read', ...(values.has('comment') ? ['comment' as const] : []), ...(values.has('download') ? ['download' as const] : [])], days: Number(values.get('days')) });
  };
  return <form className="panel ew-create-grant" onSubmit={submit}>
    <header className="panel-header ew-panel-header"><div><h3>New sharing grant</h3><p>Document access, deliberately scoped.</p></div><WorkspaceIcon name="plus" /></header>
    <fieldset disabled={busy} className="ew-form-fields ew-panel-content">
      <div className="field"><label htmlFor="share-recipient">Recipient account ID</label><input id="share-recipient" name="granteeId" required maxLength={128} autoComplete="off" spellCheck={false} aria-describedby="recipient-id-help" placeholder="Enter exact account ID" /><p id="recipient-id-help" className="ew-help">Ask the recipient for the ID in their signed-in account panel, or use an authorized case assignment ID. Not a username. The backend validates another active account.</p></div>
      <div className="field"><label htmlFor="share-purpose">Grant purpose</label><select id="share-purpose" name="grantPurpose" defaultValue="DISCLOSURE"><option value="DISCLOSURE">DISCLOSURE</option>{Object.entries(purposeCodes).filter(([code]) => code !== 'DISCLOSURE').map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}</select></div>
      <fieldset className="ew-scope-options"><legend>Permissions</legend>
        <label><input type="checkbox" checked disabled /><span><strong>Read document</strong><small>Required · detail and extracted text</small></span><WorkspaceIcon name="lock" size={13} /></label>
        <label><input type="checkbox" name="comment" aria-label="Comment scope (no posting UI)" /><span><strong>Comment scope</strong><small>Permission only; no posting interface</small></span></label>
        <label><input type="checkbox" name="download" aria-label="Download original bytes" checked={download} onChange={(event) => setDownload(event.target.checked)} /><span><strong>Download original</strong><small>Allow retrieval of original file bytes</small></span></label>
      </fieldset>
      {download && <div role="status" className="ew-download-caution"><WorkspaceIcon name="alert" size={15} /> The recipient may retain an unwatermarked original. Enable only if this is intended.</div>}
      <div className="field"><label htmlFor="share-days">Expires after (days)</label><div className="ew-expiry-input"><input id="share-days" name="days" type="number" min={1} max={365} step={1} defaultValue={30} required /><span>days</span></div><p className="ew-help">Between 1 and 365 days from creation.</p></div>
      <button className="ew-button ew-button-primary" type="submit">{busy ? 'Saving…' : 'Create grant'}<WorkspaceIcon name="arrow" size={16} /></button>
    </fieldset>
  </form>;
}
