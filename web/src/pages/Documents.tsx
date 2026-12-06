import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, RequestFailed } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { ref, requestMessage } from '../lib/workspace.ts';
import { bytes, when } from '../lib/format.ts';
import CaseScope, { WorkspaceIcon, WorkspaceNotice, WorkspaceState } from '../components/CaseScope.tsx';
import { Chip } from '../components/ui.tsx';

type LibraryDocument = {
  id: string; caseId: string; title: string; docType: string; version: number;
  createdAt: string; sizeBytes: number; integrityStatus: string; language: string;
};

/** Case metadata supplies candidates, never display authority. Check every document read. */
export async function loadLibrary(caseId: string, purpose: string): Promise<LibraryDocument[]> {
  const query = `?purpose=${ref(purpose)}`;
  const candidates = await api.get<{ documents: { id: string }[] }>(`/cases/${ref(caseId)}${query}`);
  const documents: LibraryDocument[] = [];
  for (let start = 0; start < candidates.documents.length; start += 6) {
    const batch = await Promise.all(candidates.documents.slice(start, start + 6).map(async ({ id }) => {
      try {
        const result = await api.get<{ document: LibraryDocument }>(`/documents/${ref(id)}${query}`);
        return result.document.caseId === caseId ? result.document : null;
      } catch (error) {
        if (error instanceof RequestFailed && (error.status === 403 || error.status === 404)) return null;
        throw error;
      }
    }));
    for (const document of batch) if (document) documents.push(document);
  }
  return documents;
}

export default function Documents() {
  const { purpose } = useApp();
  return <div className="workspace-page evidence-workspace">
    <header className="page-heading ew-page-heading"><div><div className="page-kicker">Evidence repository</div><h1>The record, brought together.</h1>
      <p className="page-description">Find the right document. Understand its history. Share with intention.</p></div><Link className="ew-button" to="/evidence"><WorkspaceIcon name="box" /> Physical exhibits <WorkspaceIcon name="arrow" size={15} /></Link></header>
    <CaseScope>{(caseId) => <CaseDocuments key={`${caseId}:${purpose}`} caseId={caseId} purpose={purpose} />}</CaseScope>
  </div>;
}

function CaseDocuments({ caseId, purpose }: { caseId: string; purpose: string }) {
  const [documents, setDocuments] = useState<LibraryDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [integrity, setIntegrity] = useState('');
  useEffect(() => {
    let current = true;
    setDocuments(null); setError(null);
    loadLibrary(caseId, purpose).then((rows) => { if (current) setDocuments(rows); })
      .catch((caught) => { if (current) setError(requestMessage(caught)); });
    return () => { current = false; };
  }, [caseId, purpose, retry]);
  if (!documents) return <section className="panel"><WorkspaceState title="Checking document access…" error={error} onRetry={() => setRetry((n) => n + 1)} icon="file">Each record is checked before it appears in your library.</WorkspaceState></section>;
  const term = search.trim().toLowerCase();
  const filtered = documents.filter((doc) => (!type || doc.docType === type) && (!integrity || doc.integrityStatus === integrity) && (!term || `${doc.title} ${doc.docType.replace(/_/g, ' ')} ${doc.language}`.toLowerCase().includes(term)));
  const reset = () => { setSearch(''); setType(''); setIntegrity(''); };
  return <>
    <section className="panel ew-library-panel">
      <header className="panel-header ew-panel-header"><div className="ew-heading-with-icon"><span className="ew-item-icon"><WorkspaceIcon name="folder" size={21} /></span><div><h2>Document library <span className="ew-count">{documents.length}</span></h2><p>Current versions you can read in this case.</p></div></div>
        <button className="ew-button ew-button-small" onClick={() => setRetry((n) => n + 1)}><WorkspaceIcon name="history" size={15} /> Refresh access</button>
      </header>
      <div className="ew-library-toolbar">
        <div className="ew-search"><WorkspaceIcon name="search" /><input aria-label="Find a document" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, type or language" /></div>
        <div className="field"><label htmlFor="library-type">Document type</label><select id="library-type" value={type} onChange={(event) => setType(event.target.value)}><option value="">All document types</option>{[...new Set(documents.map((doc) => doc.docType))].sort().map((value) => <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>)}</select></div>
        <div className="field"><label htmlFor="library-integrity">Integrity</label><select id="library-integrity" value={integrity} onChange={(event) => setIntegrity(event.target.value)}><option value="">All integrity states</option>{[...new Set(documents.map((doc) => doc.integrityStatus))].sort().map((value) => <option key={value}>{value}</option>)}</select></div>
      </div>
      <div className="ew-library-results"><span role="status">{filtered.length} document{filtered.length === 1 ? '' : 's'}{search || type || integrity ? ' matching your filters' : ''}</span><div className="ew-actions">{(search || type || integrity) && <button className="ew-text-button" onClick={reset}>Clear filters</button>}<span><WorkspaceIcon name="lock" size={13} /> Purpose: {purpose.toLowerCase().replace(/_/g, ' ')}</span></div></div>
      {!filtered.length ? <WorkspaceState title="No permitted documents match." icon="file">{documents.length ? 'Try a different search, type or integrity filter.' : 'Choose another permitted case or access purpose. Restricted records are never listed here.'}</WorkspaceState> : <div className="ew-table-scroll" role="region" tabIndex={0} aria-label="Permitted documents"><table className="ew-document-table">
        <thead><tr><th scope="col">Document name</th><th scope="col">Type</th><th scope="col">Integrity</th><th scope="col">Size</th><th scope="col">Created</th></tr></thead>
        <tbody>{filtered.map((doc) => <tr key={doc.id}>
          <td><div className="ew-document-name"><span className="ew-file-icon"><WorkspaceIcon name="file" size={23} /></span><div><Link to={`/documents/${ref(doc.id)}`}>{doc.title}</Link><span>Version {doc.version} <i /> {doc.language.toUpperCase()}</span></div></div></td>
          <td><span className="ew-type-label">{doc.docType.replace(/_/g, ' ')}</span></td>
          <td><Chip tone={doc.integrityStatus === 'compromised' ? 'danger' : doc.integrityStatus === 'verified' ? 'ok' : 'n'}>{doc.integrityStatus}</Chip></td>
          <td className="ew-nowrap">{bytes(doc.sizeBytes)}</td><td className="ew-nowrap">{when(doc.createdAt)}</td>
        </tr>)}</tbody>
      </table></div>}
      <footer className="ew-library-footer"><span>Current versions only</span><span>Document-level permissions checked</span></footer>
    </section>
    <div className="ew-library-guidance"><WorkspaceNotice title="A library scoped to your work">Only records allowed for this case and purpose appear. Search covers titles, types and languages—not full text. Loading the library records document-read audit events.</WorkspaceNotice><Link className="ew-text-link" to={`/cases/${ref(caseId)}`}>Open case workspace <WorkspaceIcon name="arrow" size={15} /></Link></div>
  </>;
}
