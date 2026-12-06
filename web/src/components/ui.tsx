import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Icon from './Icon.tsx';

export function Card({ title, sub, actions, children, tight }: {
  title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; tight?: boolean;
}) {
  return <section className="card panel">{(title || actions) && <header className="panel-header"><div>{title && <h3>{title}</h3>}{sub && <div className="sub">{sub}</div>}</div><div className="spacer" />{actions}</header>}<div className={`body${tight ? ' tight' : ''}`}>{children}</div></section>;
}
export function Stat({ label, value, note, tone }: {
  label: string; value: ReactNode; note?: ReactNode; tone?: 'ok' | 'warn' | 'danger';
}) {
  return <div className={`stat metric-card${tone ? ` ${tone}` : ''}`}><div className="k">{label}</div><div className="v">{value}</div>{note && <div className="n">{note}</div>}</div>;
}
export function Chip({ tone = 'n', children }: { tone?: string; children: ReactNode }) {
  return <span className={`chip ${tone}`}>{children}</span>;
}
export function Banner({ tone, title, children, alarm }: {
  tone: 'ok' | 'warn' | 'danger' | 'info' | 'seal'; title: ReactNode; children?: ReactNode; alarm?: boolean;
}) {
  return <div className={`banner ${tone}${alarm ? ' alarm' : ''}`}><span className="banner-icon"><Icon name={tone === 'ok' ? 'check' : tone === 'seal' ? 'lock' : tone === 'info' ? 'info' : 'alert'} size={19} /></span><div><div className="t">{title}</div>{children && <div className="m">{children}</div>}</div></div>;
}
export function Empty({ children }: { children: ReactNode }) { return <div className="empty empty-state">{children}</div>; }
export function Meter({ value, tone, label = 'Progress' }: { value: number; tone?: 'ok' | 'warn' | 'danger'; label?: string }) {
  const percent = Math.min(Math.max(Number.isFinite(value) ? value : 0, 0), 1) * 100;
  return <div className={`meter${tone ? ` ${tone}` : ''}`} role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${percent}%` }} /></div>;
}
export function Tabs<T extends string>({ tabs, value, onChange }: {
  tabs: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void;
}) {
  return <div className="tabs" role="group" aria-label="Views">{tabs.map((tab) => <button key={tab.id} className={tab.id === value ? 'on' : ''} aria-pressed={tab.id === value} onClick={() => onChange(tab.id)}>{tab.label}</button>)}</div>;
}
export function Modal({ title, children, footer, onClose }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={dialog} className="modal" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
  }}><header><h2 id={titleId}>{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><Icon name="close" /></button></header><div className="body">{children}</div>{footer && <footer>{footer}</footer>}</dialog>;
}
export function Hash({ value, big }: { value?: string | null; big?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!value) return <span className="muted">—</span>;
  return <button className={`hash hash-button${big ? ' big' : ''}`} title={`${value} · Copy fingerprint`} aria-label={`Copy fingerprint ${value}`} onClick={async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setFailed(false); }
    catch { setFailed(true); }
    clearTimeout(timer.current); timer.current = setTimeout(() => { setCopied(false); setFailed(false); }, 1800);
  }}><span>{value}</span><Icon name={copied ? 'check' : 'copy'} size={13} />{(copied || failed) && <span className="hash-feedback" role="status">{copied ? 'Copied' : 'Copy unavailable'}</span>}</button>;
}
export function Loading({ what = 'Loading', error, onRetry }: {
  what?: string; error?: string | null; onRetry?: () => void;
}) {
  if (!error) return <div className="empty loading-state" role="status"><span className="loading-indicator" aria-hidden="true" />{what}…</div>;
  return <div role="alert"><Banner tone="danger" title={`${what} failed`}><div>{error}</div>{onRetry && <button className="sm" style={{ marginTop: 12 }} onClick={onRetry}>Try again</button>}</Banner></div>;
}
export function HashDiff({ expected, actual }: { expected: string; actual: string }) {
  return <div className="stack" style={{ gap: 12 }}><div><div className="tiny muted">Anchored at seal time</div><div className="hash big">{expected}</div></div><div><div className="tiny muted">Recomputed from storage now</div><div className="hash big">{[...actual].map((char, index) => <span key={index} className={char !== expected[index] ? 'hash-changed' : undefined}>{char}</span>)}</div></div><div className="tiny muted">{[...actual].filter((c, i) => c !== expected[i]).length} of {expected.length} hex characters differ.</div></div>;
}
