import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api.ts';
import DocumentSharing from '../components/DocumentSharing.tsx';
import { WorkspaceIcon, WorkspaceNotice, WorkspaceState } from '../components/CaseScope.tsx';
import { ref, requestMessage } from '../lib/workspace.ts';
import { useApp, denialMessage } from '../lib/app.tsx';
import { Chip } from '../components/ui.tsx';
import { when, sensitivity, bytes, shortHash } from '../lib/format.ts';

type Verification = {
  status: 'verified' | 'compromised' | 'missing'; expectedHash: string; actualHash: string | null;
  algorithm: string; anchored: boolean; txRef: string | null; blockNumber: number | null;
  anchoredAt: string | null; checkedAt: string; detail: string;
};
type Detail = {
  document: {
    id: string; caseId: string; title: string; docClass: string; docType: string; sensitivity: number;
    language: string; mimeType: string; sizeBytes: number; hash: { algorithm: string; value: string };
    version: number; createdAt: string; createdBy: string; integrityStatus: string; sealedCover: boolean;
    captureMeta: Record<string, unknown>; retentionClass: string; disposalDue: string | null;
    legalHold: boolean; renditionType: string | null; signed: boolean;
  };
  case: { id: string; caseNumber: string; sensitiveMode: boolean };
  versions: Detail['document'][]; renditions: Detail['document'][];
  custody: { id: string; action: string; created_at: string; reason: string; from_name: string | null;
             to_name: string | null; item_hash: string; anchor_id: string | null; received_sig: string | null }[];
  certificates: { id: string; status: string; created_at: string }[];
  anchor: { id: string; tx_ref: string; block_number: number | null; chain_id: string; contract: string; created_at: string } | null;
  derivedText: { text: string; language: string; engine: string; confidence: number;
                 machineGenerated: boolean; humanVerified: boolean; needsVerification: boolean } | null;
  entities: { id: string; type: string; value: string; confidence: number; verified: number }[];
  watermark: string; obligations: string[];
  retention: { label: string; note: string } | null;
};
type Tab = 'content' | 'integrity' | 'custody' | 'versions' | 'certificate' | 'redaction' | 'sharing';

export default function DocumentView() {
  const { documentId } = useParams();
  const { purpose } = useApp();
  return <DocumentDetail key={`${documentId}:${purpose}`} />;
}

function DocumentDetail() {
  const { documentId } = useParams();
  const { purpose, toast } = useApp();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [denial, setDenial] = useState<{ title: string; body: string; ruleId?: string } | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [tab, setTab] = useState<Tab>('content');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const load = useCallback(() => {
    const current = ++request.current;
    setDenial(null);
    api.get<Detail>(`/documents/${ref(documentId!)}?purpose=${ref(purpose)}`)
      .then((result) => { if (current === request.current) setDetail(result); })
      .catch((error) => { if (current === request.current) { setDetail(null); setDenial(denialMessage(error) ?? { title: 'Could not open document', body: requestMessage(error) }); } });
  }, [documentId, purpose]);
  useEffect(() => { load(); return () => { request.current++; }; }, [load]);
  const verify = useCallback(async () => {
    setBusy(true);
    try {
      const result = await api.get<Verification>(`/documents/${ref(documentId!)}/verify`);
      setVerification(result); setTab('integrity');
      toast(result.status === 'verified' ? 'ok' : 'danger', result.status === 'verified' ? 'Integrity verified' : 'Integrity check failed', result.detail);
      load();
    } catch (error) { toast('danger', 'Verification failed', requestMessage(error)); }
    finally { setBusy(false); }
  }, [documentId, toast, load]);

  if (denial) return <div className="workspace-page evidence-workspace"><Link to="/documents" className="ew-text-link"><WorkspaceIcon name="back" size={16} /> Document library</Link>
    <section className="panel ew-denied-record"><WorkspaceIcon name="lock" size={32} /><div className="page-kicker">Document access</div><h1>{denial.title}</h1><p>{denial.body}</p>{denial.ruleId && <code>{denial.ruleId}</code>}
      <button className="ew-button" onClick={load}>Try again</button>
      {denial.ruleId === 'deny-sealed-cover-direct-read' && <div className="ew-threshold-note"><h2>This document is under threshold custody</h2><p>Opening requires multiple custodians' approval and an enforced waiting period. No single account holds enough key shares to decrypt it.</p><Link className="ew-button" to="/women-safety">Request an unseal <WorkspaceIcon name="arrow" size={15} /></Link></div>}
    </section></div>;
  if (!detail) return <div className="workspace-page evidence-workspace"><WorkspaceState title="Opening document…" icon="file" /></div>;
  const doc = detail.document;
  const level = sensitivity(doc.sensitivity);
  const compromised = doc.integrityStatus === 'compromised' || verification?.status === 'compromised';
  const tabs: { id: Tab; label: string }[] = [
    { id: 'content', label: 'Content' }, { id: 'integrity', label: 'Integrity' },
    { id: 'custody', label: `Custody (${detail.custody.length})` }, { id: 'versions', label: `Versions (${detail.versions.length})` },
    { id: 'certificate', label: 'Evidence certificate' }, { id: 'redaction', label: 'Redaction' }, { id: 'sharing', label: 'Sharing' },
  ];
  return <div className="workspace-page evidence-workspace ew-document-workspace">
    <div className="ew-document-breadcrumb"><Link to={`/documents?caseId=${ref(doc.caseId)}`}><WorkspaceIcon name="back" size={15} /> Document library</Link><span>/</span><Link to={`/cases/${ref(doc.caseId)}`}>{detail.case.caseNumber}</Link></div>
    <header className="page-heading ew-page-heading ew-document-heading"><div className="ew-heading-with-icon"><span className="ew-file-icon ew-file-icon-large"><WorkspaceIcon name="file" size={28} /></span><div><div className="page-kicker">{doc.docType.replace(/_/g, ' ')} · Version {doc.version}</div><h1>{doc.title}</h1><p className="page-description">{bytes(doc.sizeBytes)} <span>·</span> {doc.language.toUpperCase()}{doc.renditionType && ` · ${doc.renditionType} rendition`}</p></div></div>
      <div className="ew-actions"><button className="ew-button" onClick={verify} disabled={busy}><WorkspaceIcon name="shield" size={16} />{busy ? 'Verifying…' : 'Verify integrity'}</button><button className="ew-button ew-button-primary" onClick={() => setTab('sharing')}><WorkspaceIcon name="users" size={16} /> Sharing & access</button></div>
    </header>
    {compromised && <div role="alert"><WorkspaceNotice tone="danger" title="This document has been altered since it was sealed">The stored fingerprint does not match the sealed record. The object is locked and an incident has been raised. The anchored fingerprint remains unchanged.</WorkspaceNotice></div>}
    <div className="ew-document-tabs" role="tablist" aria-label="Document tools">{tabs.map((item, index) => <button key={item.id} role="tab" id={`document-tab-${item.id}`} aria-selected={item.id === tab} aria-controls={`document-panel-${tab}`} tabIndex={item.id === tab ? 0 : -1} onClick={() => setTab(item.id)} onKeyDown={(event) => {
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
      if (next === null) return;
      event.preventDefault(); setTab(tabs[next]!.id);
      document.getElementById(`document-tab-${tabs[next]!.id}`)?.focus();
    }}>{item.label}</button>)}</div>
    <section id={`document-panel-${tab}`} role="tabpanel" aria-labelledby={`document-tab-${tab}`} tabIndex={0} className={tab === 'sharing' ? 'ew-sharing-tab' : 'ew-viewer-layout'}>
      {tab === 'sharing' ? <DocumentSharing key={doc.id} documentId={doc.id} /> : <>
        <div className="panel ew-viewer-main">
          {tab === 'content' && <Content detail={detail} />}
          {tab === 'integrity' && <Integrity detail={detail} verification={verification} onVerify={verify} onChanged={load} />}
          {tab === 'custody' && <Custody detail={detail} />}
          {tab === 'versions' && <Versions detail={detail} />}
          {tab === 'certificate' && <Certificate detail={detail} onChanged={load} />}
          {tab === 'redaction' && <Redaction detail={detail} onChanged={load} />}
        </div>
        <aside className="ew-record-sidebar" aria-label="Document properties">
          <section className="panel"><header className="panel-header ew-panel-header"><h2>Record details</h2><WorkspaceIcon name="file" size={17} /></header><div className="ew-panel-content"><dl className="ew-inline-properties"><dt>Classification</dt><dd><Chip tone={level.chip}>L{doc.sensitivity} {level.label}</Chip></dd><dt>Integrity</dt><dd><Chip tone={compromised ? 'danger' : doc.integrityStatus === 'verified' ? 'ok' : 'n'}>{doc.integrityStatus}</Chip></dd><dt>Created</dt><dd>{when(doc.createdAt)}</dd><dt>Retention</dt><dd>{detail.retention?.label ?? doc.retentionClass}{doc.disposalDue && <small>Disposal due {when(doc.disposalDue)}</small>}</dd>{doc.legalHold && <><dt>Legal hold</dt><dd><Chip tone="warn">Active</Chip></dd></>}</dl></div>
            <details className="ew-metadata-section" open><summary><WorkspaceIcon name="shield" size={16} /> Seal & fingerprint</summary><div><span className="ew-label">{doc.hash.algorithm}</span><Fingerprint value={doc.hash.value} /><p className="ew-help">{doc.signed ? 'SIMULATED-DSC · Ed25519 signature' : 'No signature recorded'}</p></div></details>
            {detail.anchor && <details className="ew-metadata-section"><summary><WorkspaceIcon name="link" size={16} /> Ledger anchor</summary><dl className="ew-inline-properties"><dt>Contract</dt><dd>{detail.anchor.contract}</dd><dt>Chain</dt><dd className="ew-mono">{detail.anchor.chain_id}</dd><dt>Transaction</dt><dd className="ew-mono">{detail.anchor.tx_ref}</dd><dt>Block</dt><dd>{detail.anchor.block_number ?? 'Pending'}</dd><dt>Anchored</dt><dd>{when(detail.anchor.created_at)}</dd></dl></details>}
            <details className="ew-metadata-section"><summary><WorkspaceIcon name="clock" size={16} /> Capture circumstances</summary>{Object.keys(doc.captureMeta).length ? <dl className="ew-inline-properties">{Object.entries(doc.captureMeta).map(([key, value]) => <div key={key} className="ew-definition-pair"><dt>{key.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt><dd>{String(value).replace(/PRAMANA/gi, 'NyayaVault')}</dd></div>)}</dl> : <p className="ew-help">No device attestation recorded.</p>}</details>
          </section>
          <section className="ew-session-note"><WorkspaceIcon name="lock" size={15} /><div><strong>Purpose-bound session</strong><p>{detail.watermark.replace(/PRAMANA/gi, 'NyayaVault')}</p><p>Attribution metadata only—not a watermark on original file bytes.</p>{detail.obligations.length > 0 && <details><summary>Policy obligations</summary><ul>{detail.obligations.map((item) => <li key={item}>{item}</li>)}</ul></details>}</div></section>
        </aside>
      </>}
    </section>
    <p className="ew-footnote"><WorkspaceIcon name="shield" size={13} /> Demo workspace · simulated credentials and local-ledger proofs are not production trust guarantees.</p>
  </div>;
}

function Fingerprint({ value, compareTo }: { value: string | null; compareTo?: string }) {
  const [copied, setCopied] = useState(false);
  const { toast } = useApp();
  return <div className="ew-fingerprint"><code>{value ? compareTo ? [...value].map((character, index) => character !== compareTo[index] ? <mark key={index}>{character}</mark> : <span key={index}>{character}</span>) : value : 'Not recorded'}</code>{value && <button className="ew-text-button" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); }
    catch { toast('danger', 'Could not copy fingerprint', 'Select and copy the displayed value instead.'); }
  }}>{copied ? 'Copied' : 'Copy fingerprint'}</button>}</div>;
}

function Content({ detail }: { detail: Detail }) {
  const { purpose, toast } = useApp();
  const [downloading, setDownloading] = useState(false);
  const derived = detail.derivedText;
  return <div className="ew-content-view">
    <header className="ew-preview-toolbar"><div><WorkspaceIcon name="file" size={17} /><span>Extracted text</span>{derived && <Chip tone={derived.needsVerification ? 'warn' : 'n'}>{derived.humanVerified ? 'Human verified' : 'Machine generated'}</Chip>}</div><span>{detail.document.language.toUpperCase()}</span></header>
    {derived?.text ? <div className="ew-document-paper"><div className="ew-paper-label">Derived text · not the sealed original</div><pre>{derived.text}</pre></div> : <WorkspaceState title="The original is safely stored." icon="file">No extracted text is available for this record. Downloading the original requires separate download permission.</WorkspaceState>}
    {derived && <div className="ew-extraction-note"><WorkspaceIcon name="search" size={16} /><p>{derived.engine} · {Math.round(derived.confidence * 100)}% confidence. This derived index is not authoritative evidence and never modifies the original.{derived.needsVerification && ' Queued for human verification.'}</p></div>}
    <footer className="ew-download-bar"><div><strong>Original file</strong><p>{bytes(detail.document.sizeBytes)} · {detail.document.mimeType}</p></div><button className="ew-button" disabled={downloading} onClick={async () => {
      setDownloading(true);
      try {
        const blob = await api.blob(`/documents/${ref(detail.document.id)}/content?purpose=${ref(purpose)}`);
        const href = URL.createObjectURL(blob); const link = document.createElement('a');
        link.href = href; link.download = detail.document.title; link.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
      } catch (error) { toast('danger', 'Download refused or unavailable', requestMessage(error)); }
      finally { setDownloading(false); }
    }}><WorkspaceIcon name="download" size={16} />{downloading ? 'Downloading…' : 'Download original'}</button><p className="ew-download-warning">Requires download permission. Exposes unwatermarked original bytes; downloads are logged and copies cannot be recalled.</p></footer>
  </div>;
}

function Integrity({ detail, verification, onVerify, onChanged }: { detail: Detail; verification: Verification | null; onVerify: () => void; onChanged: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const runDemo = async (action: 'tamper' | 'restore') => {
    setBusy(true);
    try {
      const result = await api.post<{ message?: string }>(`/demo/${action}/${ref(detail.document.id)}`);
      toast(action === 'tamper' ? 'danger' : 'ok', action === 'tamper' ? 'One bit flipped in storage' : 'Original restored', result.message ?? 'Now re-verify.');
      onVerify(); onChanged();
    } catch (error) { toast('danger', 'Demo action failed', requestMessage(error)); }
    finally { setBusy(false); }
  };
  return <div className="ew-panel-content ew-detail-stack">
    <div className="ew-section-heading"><div><h2>Integrity verification</h2><p>Compare stored bytes with the sealed fingerprint.</p></div><button className="ew-button ew-button-small" disabled={busy} onClick={onVerify}>Run verification</button></div>
    {verification ? <>
      <WorkspaceNotice tone={verification.status === 'verified' ? 'ok' : 'danger'} title={verification.status === 'verified' ? 'Verified · the record is unchanged' : verification.status === 'missing' ? 'Stored object missing' : 'Altered · fingerprint mismatch'}>{verification.detail}</WorkspaceNotice>
      <div className="ew-digest-comparison"><div><span className="ew-label">Sealed fingerprint</span><Fingerprint value={verification.expectedHash} /></div><div><span className="ew-label">Recomputed from storage</span><Fingerprint value={verification.actualHash} compareTo={verification.expectedHash} /></div></div>
      <dl className="ew-inline-properties"><dt>Anchored</dt><dd>{when(verification.anchoredAt)}</dd><dt>Transaction</dt><dd className="ew-mono">{verification.txRef ?? 'Not recorded'}</dd><dt>Checked</dt><dd>{when(verification.checkedAt)}</dd></dl>
    </> : <WorkspaceState title="Ready for a fresh check" icon="lock">Run verification to recompute the fingerprint from the stored object now.</WorkspaceState>}
    <details className="ew-demo-tools"><summary>Demonstration controls <Chip tone="warn">Demo only</Chip></summary><p>Flip one stored bit to demonstrate tamper detection. The anchored fingerprint is unchanged; a backup allows restoring the original. Use only with fictional demo data.</p><div className="ew-actions"><button className="ew-button ew-button-danger" disabled={busy} onClick={() => void runDemo('tamper')}>Flip one bit</button><button className="ew-button" disabled={busy} onClick={() => void runDemo('restore')}>Restore original</button></div></details>
  </div>;
}

function Custody({ detail }: { detail: Detail }) {
  return <div className="ew-panel-content"><div className="ew-section-heading"><div><h2>Document custody</h2><p>A traceable record of the document's movement.</p></div><WorkspaceIcon name="history" /></div>
    {!detail.custody.length ? <WorkspaceState title="No custody events" icon="file" /> : <ol className="ew-event-timeline">{[...detail.custody].reverse().map((event) => <li key={event.id}><span className="ew-timeline-marker"><WorkspaceIcon name="file" size={13} /></span><div className="ew-event-body"><strong>{event.action.replace(/_/g, ' ')}</strong><p>{event.reason}</p><div className="ew-help">{event.from_name ?? 'Origin'} → {event.to_name ?? 'Not recorded'} · {when(event.created_at)}</div><div className="ew-actions">{event.anchor_id && <Chip tone="ok">Anchored</Chip>}{event.received_sig ? <Chip tone="ok">Both parties signed</Chip> : event.action !== 'seal' && <Chip tone="warn">Awaiting recipient</Chip>}</div><details className="ew-proof"><summary>Item fingerprint</summary><Fingerprint value={event.item_hash} /></details></div></li>)}</ol>}
  </div>;
}

function Versions({ detail }: { detail: Detail }) {
  return <div className="ew-panel-content ew-detail-stack"><div><h2>Version history</h2><p className="ew-help">Each version is a separate immutable object with its own fingerprint and ledger anchor.</p></div><div className="ew-table-scroll" role="region" tabIndex={0} aria-label="Document versions"><table className="ew-version-table"><thead><tr><th scope="col">Version</th><th scope="col">Fingerprint</th><th scope="col">Sealed</th><th scope="col">Record</th></tr></thead><tbody>{detail.versions.map((version) => <tr key={version.id}><td><strong>Version {version.version}</strong>{version.id === detail.document.id && <Chip tone="ok">Current</Chip>}</td><td><code>{shortHash(version.hash.value, 14, 8)}</code></td><td>{when(version.createdAt)}</td><td>{version.id !== detail.document.id ? <Link to={`/documents/${ref(version.id)}`}>Open version</Link> : 'Open now'}</td></tr>)}</tbody></table></div>
    {detail.renditions.length > 0 && <section><h3>Renditions</h3><ul className="ew-renditions">{detail.renditions.map((item) => <li key={item.id}><WorkspaceIcon name="file" /><Link to={`/documents/${ref(item.id)}`}>{item.title}</Link><Chip>{item.renditionType}</Chip></li>)}</ul></section>}
  </div>;
}

type CertificateDetail = { certificateId: string; status: string; signatures: { role: string; name: string; designation: string; valid: boolean; keyFingerprint: string; signedAt: string }[] };
function Certificate({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<CertificateDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = detail.certificates[0];
  const loadCert = useCallback((id: string) => {
    setError(null);
    api.get<CertificateDetail>(`/documents/certificates/${ref(id)}`).then(setCurrent).catch((caught) => setError(requestMessage(caught)));
  }, []);
  useEffect(() => { if (latest) loadCert(latest.id); }, [latest, loadCert]);
  const generate = async () => {
    setBusy(true);
    try {
      const result = await api.post<{ certificateId: string }>(`/documents/${ref(detail.document.id)}/certificate`, { purpose: 'Production before court' });
      toast('ok', 'Certificate generated', 'Prepared from data captured at seal time.'); loadCert(result.certificateId); onChanged();
    } catch (caught) { toast('danger', 'Could not generate certificate', requestMessage(caught)); }
    finally { setBusy(false); }
  };
  const sign = async (role: 'device_custodian' | 'expert') => {
    if (!current) return;
    setBusy(true);
    try { await api.post(`/documents/certificates/${ref(current.certificateId)}/sign`, { role }); toast('ok', `Signed as ${role.replace(/_/g, ' ')}`); loadCert(current.certificateId); }
    catch (caught) { toast('danger', 'Could not sign', requestMessage(caught)); }
    finally { setBusy(false); }
  };
  return <div className="ew-panel-content ew-detail-stack"><div className="ew-section-heading"><div><h2>Evidence certificate</h2><p>Seal-time details, fingerprints and the required signatures.</p></div><WorkspaceIcon name="shield" /></div>
    <WorkspaceNotice title="Prepared for human review">NyayaVault prepares the electronic-record certificate using captured metadata. Verify the prescribed format and applicable law against indiacode.nic.in before relying on it. Demo signatures are SIMULATED-DSC.</WorkspaceNotice>
    {error && <div role="alert"><WorkspaceNotice tone="danger" title="Certificate unavailable">{error}</WorkspaceNotice></div>}
    {!current ? <button className="ew-button ew-button-primary" onClick={generate} disabled={busy}>{busy ? 'Generating…' : 'Generate evidence certificate'}</button> : <>
      <div className="ew-certificate-status"><div><span className="ew-label">Certificate ID</span><code>{current.certificateId}</code></div><Chip tone={current.status === 'signed' ? 'ok' : 'warn'}>{current.status === 'signed' ? 'Both signatures present' : 'Awaiting signatures'}</Chip></div>
      {(['device_custodian', 'expert'] as const).map((role) => {
        const block = current.signatures.find((item) => item.role === role);
        return <div className="ew-signature-record" key={role}><span className="ew-item-icon"><WorkspaceIcon name="users" /></span><div><h3>{role === 'device_custodian' ? 'Person in charge of the device' : 'Expert'}</h3>{block ? <p>{block.name} · {block.designation}<small>{block.keyFingerprint} · {when(block.signedAt)}</small></p> : <p>Not yet signed</p>}</div>{block ? <Chip tone={block.valid ? 'ok' : 'danger'}>{block.valid ? 'Signature valid' : 'Invalid signature'}</Chip> : <button className="ew-button ew-button-small" disabled={busy} onClick={() => void sign(role)}>Sign as {role === 'expert' ? 'expert' : 'device custodian'}</button>}</div>;
      })}
      <div className="ew-actions"><button className="ew-button" disabled={busy} onClick={async () => {
        const preview = window.open('', '_blank');
        try { const blob = await api.blob(`/documents/certificates/${ref(current.certificateId)}/pdf`); const url = URL.createObjectURL(blob); if (preview) preview.location.href = url; else { URL.revokeObjectURL(url); toast('danger', 'Allow pop-ups to open the certificate'); } }
        catch (caught) { preview?.close(); toast('danger', 'Certificate download failed', requestMessage(caught)); }
      }}><WorkspaceIcon name="download" size={16} /> Open certificate PDF</button><button className="ew-text-button" disabled={busy} onClick={generate}>Generate a fresh one</button></div>
      <p className="ew-help">The same person cannot provide both signatures. Each signature is bound to the certificate's content hash.</p>
    </>}
  </div>;
}

type Pii = { type: string; value: string; start: number; end: number; confidence: number };
function Redaction({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { toast } = useApp();
  const [proposals, setProposals] = useState<Pii[] | null>(null);
  const [approved, setApproved] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true; setProposals(null); setError(null);
    api.get<{ proposals: Pii[] }>(`/documents/${ref(detail.document.id)}/redaction/proposals`).then((result) => { if (current) { setProposals(result.proposals); setApproved(new Set(result.proposals.map((_, index) => index))); } }).catch((caught) => { if (current) setError(requestMessage(caught)); });
    return () => { current = false; };
  }, [detail.document.id, retry]);
  if (!proposals) return <WorkspaceState title="Scanning extracted text…" error={error} onRetry={() => setRetry((n) => n + 1)} icon="file" />;
  return <div className="ew-panel-content ew-detail-stack"><div><h2>Review redactions</h2><p className="ew-help">Machine-proposed spans. Your decision, before anything changes.</p></div>
    <WorkspaceNotice title="The original stays untouched">Approved spans are removed in a separate sealed rendition with its own fingerprint and access rules. Nothing is redacted until you confirm it.</WorkspaceNotice>
    {!proposals.length ? <WorkspaceState title="No personal data detected" icon="file">No proposals were found in the extracted text. This is not a guarantee that the original contains no personal data.</WorkspaceState> : <>
      <div className="ew-table-scroll" role="region" tabIndex={0} aria-label="Redaction proposals"><table><thead><tr><th scope="col">Approve</th><th scope="col">Type</th><th scope="col">Detected value</th><th scope="col">Confidence</th></tr></thead><tbody>{proposals.map((proposal, index) => <tr key={index}><td><input type="checkbox" aria-label={`Approve ${proposal.type}: ${proposal.value}`} checked={approved.has(index)} onChange={() => setApproved((current) => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next; })} /></td><td><Chip tone="warn">{proposal.type}</Chip></td><td className="ew-mono">{proposal.value}</td><td>{Math.round(proposal.confidence * 100)}%</td></tr>)}</tbody></table></div>
      <button className="ew-button ew-button-primary" disabled={busy || !approved.size} onClick={async () => {
        setBusy(true);
        try { const result = await api.post<{ documentId: string; message: string }>(`/documents/${ref(detail.document.id)}/redaction/apply`, { approved: proposals.filter((_, index) => approved.has(index)), purpose: 'DISCLOSURE' }); toast('ok', 'Redacted rendition sealed', result.message); onChanged(); }
        catch (caught) { toast('danger', 'Could not apply redactions', requestMessage(caught)); }
        finally { setBusy(false); }
      }}>{busy ? 'Sealing rendition…' : `Apply ${approved.size} approved redaction${approved.size === 1 ? '' : 's'}`}</button>
    </>}
  </div>;
}
