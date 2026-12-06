import { useCallback, useRef, useState } from 'react';
import { Banner, Card, Chip, Hash } from '../components/ui.tsx';
import { when } from '../lib/format.ts';
import { PublicShell } from '../components/GovChrome.tsx';
import { WorkspaceHeading } from './WorkspaceHeading.tsx';

type Verdict = {
  verdict: 'VERIFIED' | 'NOT_FOUND' | 'NOT_VERIFIED';
  status: 'verified' | 'anchor_missing' | 'anchor_mismatch';
  algorithm: string; hash: string;
  anchoredAt?: string; chainId?: string; contract?: string; transactionRef?: string;
  blockNumber?: number | null; message: string; disclosure?: string;
};

/** File bytes are consumed locally; the only network argument is their digest. */
export async function verifyLocalFile(file: Pick<File, 'arrayBuffer'>): Promise<Verdict> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return requestVerdict(hex);
}

async function requestVerdict(hash: string): Promise<Verdict> {
  const digest = hash.trim().toLowerCase().replace(/^0x/, '');
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Enter a valid 64-character SHA-256 fingerprint.');
  const response = await fetch(`/api/public/verify/${digest}`, { method: 'GET' });
  if (!response.ok) throw new Error('The verifier could not establish a proof. Please try again.');
  return response.json();
}

/**
 * The public verifier - no login, no account, nothing to trust.
 *
 * Hand the laptop to a judge and let them drop the file in themselves. It reveals
 * whether a fingerprint was anchored and when, and nothing whatsoever about
 * content, case or parties. Integrity stops being a claim and becomes something
 * the other side can check.
 */
export default function Verifier() {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const latestCheck = useRef(0);

  const verify = useCallback(async (value: File | string) => {
    const check = ++latestCheck.current;
    setBusy(true); setVerdict(null); setError('');
    try {
      const result = typeof value === 'string' ? await requestVerdict(value) : await verifyLocalFile(value);
      if (check === latestCheck.current) setVerdict(result);
    } catch (cause) {
      if (check === latestCheck.current) {
        setError(cause instanceof Error ? cause.message : 'Unable to verify. No proof has been established.');
      }
    } finally { if (check === latestCheck.current) setBusy(false); }
  }, []);

  return (
    <PublicShell trail={[{ label: 'Document verifier' }]}>
      <div className="shell secondary-workspace public-workspace verifier-workspace">
        <WorkspaceHeading section="NyayaVault · Public tools" title="Trust the record. Check the file."
          description="Compare a document’s fingerprint with the configured ledger. No account required, and your file stays with you." />

        <div className="stack">
          <div className="secondary-verifier-steps" aria-label="How verification works">
            <div><span className="secondary-step">01</span><strong>Choose a file</strong><span>Read locally in your browser</span></div>
            <div><span className="secondary-step">02</span><strong>Compute its fingerprint</strong><span>SHA-256, from the original bytes</span></div>
            <div><span className="secondary-step">03</span><strong>Compare the record</strong><span>Only the digest is sent</span></div>
          </div>

          <button
            type="button"
            className={`drop secondary-file-drop${over ? ' over' : ''}`}
            aria-label="Choose a file to verify" aria-busy={busy}
            onClick={() => input.current?.click()}
            onDragOver={(event) => { event.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault(); setOver(false);
              const file = event.dataTransfer.files[0];
              if (file) void verify(file);
            }}
          >
            <span className="secondary-file-symbol" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" focusable="false">
                <path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M12 16V3m-4 4 4-4 4 4M7 17h1" />
              </svg>
            </span>
            <span className="big">{busy ? 'Computing fingerprint…' : 'Drop a file here, or click to choose one'}</span>
            <span className="muted small">The file never leaves your browser. Only its SHA-256 fingerprint is sent.</span>
          </button>
          <input ref={input} type="file" hidden onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void verify(file);
            event.target.value = '';
          }} />

          {error && <Banner tone="danger" title="Verification unavailable">{error}</Banner>}

          {verdict && (
            <Card>
              {verdict.verdict === 'VERIFIED' ? (
                <Banner tone="ok" title="VERIFIED - this exact file was sealed and anchored">
                  {verdict.message}
                </Banner>
              ) : (
                <Banner tone="danger" alarm title={verdict.verdict === 'NOT_FOUND'
                  ? 'NOT FOUND - no validated anchor found' : 'NOT VERIFIED - ledger proof is inconsistent'}>
                  {verdict.message}
                </Banner>
              )}

              <div className="divider" />
              <dl className="kv">
                <dt>Algorithm</dt><dd className="mono">{verdict.algorithm}</dd>
                <dt>Fingerprint</dt><dd><Hash value={verdict.hash} /></dd>
                {verdict.verdict === 'VERIFIED' && (
                  <>
                    <dt>Anchored at</dt><dd>{when(verdict.anchoredAt)}</dd>
                    <dt>Ledger</dt><dd className="mono small">{verdict.chainId}</dd>
                    <dt>Contract</dt><dd className="mono small">{verdict.contract}</dd>
                    <dt>Transaction</dt><dd className="mono small">{verdict.transactionRef}</dd>
                    <dt>Block</dt><dd className="num">{verdict.blockNumber ?? 'pending'}</dd>
                  </>
                )}
              </dl>

              {verdict.disclosure && (
                <>
                  <div className="divider" />
                  <div className="tiny muted">{verdict.disclosure}</div>
                </>
              )}
            </Card>
          )}

          <Card title="Already have the fingerprint?" sub="Paste a SHA-256 digest instead of the file">
            <form className="row secondary-search-form"
                  onSubmit={(event) => { event.preventDefault(); if (manual.trim()) void verify(manual); }}>
              <input aria-label="SHA-256 fingerprint" value={manual} onChange={(event) => setManual(event.target.value)}
                     placeholder="e.g. 81ffe0ee6415cd670150bfc3fb6fe32d…" className="mono" />
              <button className="primary" type="submit" disabled={busy || !manual.trim()}>Check</button>
            </form>
          </Card>

          <Card title="Why a single changed bit is enough">
            <p className="small">
              A cryptographic fingerprint is a short string derived from every byte of a file. Change one
              pixel, one comma, one bit, and the fingerprint changes completely and unpredictably. You
              cannot feasibly work backwards from it to the file or construct a different file with
              the same fingerprint.
            </p>
            <p className="small">
              A match means these bytes agree with a validated anchor in the configured ledger. It
              does not establish who created the document or whether its contents are true. A missing
              match alone cannot tell you why the file differs or whether it was ever registered.
            </p>
            <div className="row" style={{ gap: 6, marginTop: 4 }}>
              <Chip tone="n">no account</Chip>
              <Chip tone="n">no content disclosed</Chip>
              <Chip tone="n">independently checkable</Chip>
            </div>
          </Card>

          <Banner tone="info" title="About this demonstration">
            The default ledger is a local simulation: all validator keys live in one process, not with
            independent operators. A successful check confirms consistency with that ledger, not a
            production trust guarantee. Any result-specific disclosure appears above.
          </Banner>

          <div className="center small muted">
            <a href="/">← Back to workspace</a> · <a href="/citizen">Case updates</a>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
