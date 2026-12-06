import { Link } from 'react-router-dom';

export function BrandMark({ size = 30 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false">
    <rect width="36" height="36" rx="9" fill="currentColor" />
    <path d="M10 25V11h4l8 14h4V11h-4v14L14 11h-4" stroke="var(--brand-mark-ink, #fff)" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>;
}
export default function Brand({ compact = false }: { compact?: boolean }) {
  return <Link to="/" className="product-brand" aria-label="NyayaVault home"><BrandMark size={compact ? 28 : 34} /><span>NyayaVault<span className="brand-period">.</span></span></Link>;
}
