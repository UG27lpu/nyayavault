import { useState } from 'react';
import { Banner, Card, Chip } from '../components/ui.tsx';
import { when } from '../lib/format.ts';
import { PublicShell } from '../components/GovChrome.tsx';
import { WorkspaceHeading } from './WorkspaceHeading.tsx';

type Status = {
  caseNumber: string; status: string; registeredAt: string; station: string;
  progress: { sent_at: string; template: string; body: string; channel: string }[];
  statutoryUpdate: { dueAt: string; status: string; basis: string } | null;
  note: string;
};

/**
 * Citizen case-status portal.
 *
 * The complainant checks progress with a reference number and an OTP, without
 * visiting the station. It shows the stage of the investigation and the statutory
 * communications sent - never investigative content.
 */
export default function CitizenPortal() {
  const [reference, setReference] = useState('FIR-2026-0142');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState<{ sentTo: string; demoOtp: string } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const requestOtp = async () => {
    setBusy(true); setError(null); setStatus(null);
    try {
      const response = await fetch('/api/public/citizen/request-otp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceNo: reference.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? 'Not found');
      setSent(payload);
      setOtp(payload.demoOtp ?? '');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Request failed');
    } finally { setBusy(false); }
  };

  const check = async () => {
    setBusy(true); setError(null);
    try {
      const response = await fetch('/api/public/citizen/status', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceNo: reference.trim(), otp: otp.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? 'Could not verify');
      setStatus(payload);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Request failed');
    } finally { setBusy(false); }
  };

  return (
    <PublicShell trail={[{ label: 'Case updates' }]}>
      <div className="shell secondary-workspace public-workspace citizen-workspace">
        <WorkspaceHeading section="NyayaVault · Case updates" title="Know where things stand."
          description="Check the progress of your case and review notices sent to you. Investigative records remain private." />
        <p className="small muted" lang="hi">शिकायतकर्ता हेतु प्रकरण की स्थिति</p>

        <div className="stack">
          <div className="secondary-portal-progress" aria-label="Case lookup steps">
            <span className={!sent ? 'active' : ''}>1 · Case reference</span>
            <span className={sent && !status ? 'active' : ''}>2 · Verification code</span>
            <span className={status ? 'active' : ''}>3 · Your updates</span>
          </div>
          <Card title="Find your case" sub="Use the reference provided with your case registration.">
            <div className="field">
              <label htmlFor="citizen-reference">Case reference number</label>
              <input id="citizen-reference" value={reference} onChange={(event) => setReference(event.target.value)}
                     placeholder="FIR-2026-0142" className="mono" />
            </div>
            <button className="primary" onClick={requestOtp} disabled={busy || !reference.trim()}>
              {busy ? 'Requesting…' : 'Request verification code'}
            </button>

            {sent && (
              <>
                <div className="divider" />
                <Banner tone="info" title={`Demo code for ${sent.sentTo}`}>
                  SMS delivery is simulated in this build. Use <strong className="mono">{sent.demoOtp}</strong> to
                  explore the fictional case. No message has been sent to a real phone.
                </Banner>
                <div className="field" style={{ marginTop: 13 }}>
                  <label htmlFor="citizen-otp">Verification code</label>
                  <input id="citizen-otp" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value)} className="mono" maxLength={6} />
                </div>
                <button className="primary" onClick={check} disabled={busy || otp.length !== 6}>Check status</button>
              </>
            )}

            {error && <div style={{ marginTop: 13 }}><Banner tone="danger" title="Could not retrieve">{error}</Banner></div>}
          </Card>

          {status && (
            <Card title={status.caseNumber} sub={status.station}>
              <dl className="kv">
                <dt>Current stage</dt><dd><Chip tone="a">{status.status.replace(/_/g, ' ')}</Chip></dd>
                <dt>Registered on</dt><dd>{when(status.registeredAt)}</dd>
              </dl>

              {status.statutoryUpdate && (
                <>
                  <div className="divider" />
                  <Banner tone={status.statutoryUpdate.status === 'breached' ? 'warn' : 'info'}
                          title="Statutory progress update">
                    You are entitled to be informed of the progress of the investigation within ninety
                    days, including by electronic means. Due {when(status.statutoryUpdate.dueAt)}.
                    <div className="tiny mono" style={{ marginTop: 6, opacity: .85 }}>{status.statutoryUpdate.basis}</div>
                  </Banner>
                </>
              )}

              <div className="divider" />
              <h4 className="muted" style={{ marginBottom: 9 }}>Communications sent to you</h4>
              {status.progress.length === 0
                ? <div className="small muted">No communications have been issued yet.</div>
                : (
                  <div className="timeline">
                    {status.progress.map((entry, index) => (
                      <div className="ev" key={index}>
                        <div className="when">{when(entry.sent_at)} · {entry.channel}</div>
                        <div className="what small">{entry.body}</div>
                      </div>
                    ))}
                  </div>
                )}

              <div className="divider" />
              <div className="tiny muted">{status.note}</div>
            </Card>
          )}

          <div className="secondary-privacy-note">
            <strong>A limited view, by design.</strong>
            <p>This demo contains fictional records only. Case lookup shows status and communications,
              not evidence or protected identities. For urgent help, contact your local emergency service.</p>
          </div>
          <div className="center small muted">
            <a href="/verify">Verify a document</a> · <a href="/">Back to workspace</a>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
