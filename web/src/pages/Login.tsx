import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/app.tsx';
import { api } from '../lib/api.ts';
import { Banner } from '../components/ui.tsx';
import { AccessibilityMenu, SkipLink } from '../components/GovChrome.tsx';
import Brand from '../components/Brand.tsx';
import Icon from '../components/Icon.tsx';

type Persona = {
  username: string; fullName: string; designation: string; role: string;
  district: string; station: string | null; rankLevel: number;
  isWomanOfficer: boolean; clearanceLevel: number;
};
function EvidenceIllustration() {
  return <figure className="chain-illustration"><svg viewBox="0 0 540 310" fill="none" role="img" aria-label="Illustration of three connected evidence records, from capture to verification">
    <path d="M42 250 270 118 498 250 M42 70l228 132L498 70" stroke="currentColor" strokeOpacity=".14" />
    <path d="m95 181 162-94 169 98-165 95-166-99Z" fill="var(--art-sage)" stroke="currentColor" strokeOpacity=".2" />
    <path d="m95 181 166 96 165-92v25l-165 95-166-98v-26Z" fill="var(--art-sage-dark)" stroke="currentColor" strokeOpacity=".2" />
    <path d="m261 277v28" stroke="currentColor" strokeOpacity=".25" />
    <path d="m139 155 117-68 123 71-119 69-121-72Z" fill="var(--art-paper)" stroke="currentColor" strokeOpacity=".4" />
    <path d="m139 155 121 72v22l-121-72v-22Z M260 227l119-69v22l-119 69v-22Z" fill="var(--art-paper-edge)" stroke="currentColor" strokeOpacity=".25" />
    <path d="m171 130 84-49 90 52-86 49-88-52Z" fill="var(--surface)" stroke="currentColor" strokeOpacity=".5" />
    <path d="m171 130 88 52v22l-88-51v-23Z M259 182l86-49v23l-86 48v-22Z" fill="var(--art-paper-edge)" stroke="currentColor" strokeOpacity=".3" />
    <path d="m207 123 37-21 43 25-37 21-43-25Z M218 145l28 16 M282 142l32-18" stroke="currentColor" strokeWidth="1.5" strokeOpacity=".5" />
    <path d="M73 105V52h118 M384 82h78v94 M99 238v32h73" stroke="currentColor" strokeOpacity=".35" strokeDasharray="3 5" />
    <circle cx="73" cy="105" r="5" fill="var(--terracotta)" /><circle cx="384" cy="82" r="5" fill="var(--primary)" /><circle cx="172" cy="270" r="5" fill="var(--primary)" />
    <rect x="31" y="24" width="148" height="43" rx="7" fill="var(--art-paper)" stroke="currentColor" strokeOpacity=".2" /><path d="M48 38h10v15H48z M51 42h4 M51 46h4" stroke="currentColor" /><text x="69" y="50" fill="currentColor" fontFamily="system-ui, sans-serif" fontSize="12">Record captured</text>
    <rect x="360" y="166" width="151" height="43" rx="7" fill="var(--art-paper)" stroke="currentColor" strokeOpacity=".2" /><path d="m376 188 4 4 8-10" stroke="currentColor" strokeWidth="1.6" /><text x="399" y="192" fill="currentColor" fontFamily="system-ui, sans-serif" fontSize="12">Fingerprint linked</text>
    <circle cx="315" cy="47" r="24" stroke="currentColor" strokeOpacity=".2" /><path d="m304 46 7 7 13-14" stroke="currentColor" strokeWidth="1.5" />
  </svg><figcaption><span>01 / CAPTURE</span><span>02 / CONNECT</span><span>03 / VERIFY</span></figcaption></figure>;
}
export default function Login() {
  const { signIn, toast } = useApp();
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('pramana');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [personaError, setPersonaError] = useState(false);
  useEffect(() => { document.title = 'Sign in | NyayaVault'; }, []);
  useEffect(() => {
    api.get<{ personas: Persona[] }>('/auth/personas').then((r) => {
      setPersonas(r.personas); setUsername(r.personas.find((p) => p.username === 'r.deshmukh')?.username ?? r.personas[0]?.username ?? '');
    }).catch(() => setPersonaError(true));
  }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(null);
    try { await signIn(username, password); toast('ok', 'Welcome to NyayaVault', 'Your demonstration workspace is ready.'); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Sign-in failed'); }
    finally { setBusy(false); }
  };
  const selected = personas.find((persona) => persona.username === username);
  return <div className="login-page"><SkipLink />
    <section className="login-story">
      <Brand />
      <div className="login-story-content"><div className="story-kicker"><span />THE EVIDENCE WORKSPACE</div><h1>Clarity for<br />{' '}every case.</h1><p>Bring the record together.<br />Keep the chain of trust intact.</p><EvidenceIllustration />
        <div className="story-note"><Icon name="chain" size={20} /><p>From the first document to the final review,<br />every connection tells a stronger story.</p></div>
      </div>
      <div className="login-story-footer"><span>Evidence, connected.</span><span>NyayaVault</span></div>
    </section>
    <main id="main-content" className="login-entry" tabIndex={-1}>
      <div className="login-entry-top"><span className="demo-pill"><span className="status-dot" />Local demo</span><AccessibilityMenu /></div>
      <div className="login-form-wrap">
        <div className="page-kicker">YOUR NEXT CHAPTER STARTS HERE</div><h2>Welcome back.</h2><p className="page-description">Step into your evidence workspace.</p>
        <form className="login-form" onSubmit={submit} aria-busy={busy}>
          <div className="field"><label htmlFor="demo-persona">Demo perspective</label><select id="demo-persona" value={selected?.username ?? ''} disabled={busy} onChange={(event) => setUsername(event.target.value)}><option value="" disabled>{personaError ? 'Personas unavailable — enter a username below' : personas.length ? 'Choose a perspective' : 'Loading perspectives…'}</option>{personas.map((persona) => <option key={persona.username} value={persona.username}>{persona.fullName} · {persona.designation}</option>)}</select>
            {selected && <div className="field-hint">{selected.station ?? selected.district} · Clearance L{selected.clearanceLevel}{selected.isWomanOfficer ? ' · Woman officer' : ''}</div>}
          </div>
          <div className="field"><label htmlFor="u">Username</label><input id="u" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required disabled={busy} /></div>
          <div className="field"><label htmlFor="p">Password</label><input id="p" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required disabled={busy} aria-describedby="demo-credentials" /></div>
          {error && <div role="alert" className="login-error"><Banner tone="danger" title="Unable to sign in">{error}</Banner></div>}
          <button type="submit" className="primary login-submit" disabled={busy || !username}>{busy ? 'Opening workspace…' : 'Open workspace'}<Icon name="arrow" size={17} /></button>
          <div id="demo-credentials" className="demo-credentials"><Icon name="info" size={16} /><div>Just exploring? Every demo account uses <code>pramana</code>.<small>Fictional records. Demo credentials, not production authentication.</small></div></div>
        </form>
        <div className="login-quick-personas"><span className="page-kicker">A DIFFERENT PERSPECTIVE</span><div>{[{ username: 'r.deshmukh', label: 'Assigned officer' }, { username: 'a.pawar', label: 'General investigation' }, { username: 'd.security', label: 'Security oversight' }].map((item) => personas.some((persona) => persona.username === item.username) && <button key={item.username} type="button" className="persona-shortcut" disabled={busy} aria-pressed={username === item.username} onClick={() => setUsername(item.username)}>{item.label}</button>)}</div><p>Each perspective has different access. Rank alone never opens a protected case.</p></div>
      </div>
      <footer className="login-entry-footer"><Link to="/verify">Verify a file<Icon name="external" size={13} /></Link><Link to="/citizen">Get case updates<Icon name="external" size={13} /></Link></footer>
    </main>
  </div>;
}
