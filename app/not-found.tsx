import Link from 'next/link';

export default function NotFound() {
  return (
    <main style={{ minHeight: '70vh', display: 'grid', placeItems: 'center', padding: '32px 20px', color: 'var(--color-text)' }}>
      <section style={{ width: 'min(100%, 560px)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', padding: 'clamp(24px, 5vw, 40px)' }}>
        <p style={{ color: 'var(--color-primary)', fontSize: 12, fontWeight: 700, letterSpacing: '.12em' }}>404 / SPECIMEN NOT FOUND</p>
        <h1 style={{ fontSize: 'clamp(28px, 5vw, 42px)', lineHeight: 1.1 }}>This page is outside the lab.</h1>
        <p style={{ color: 'var(--color-text-muted)', lineHeight: 1.6 }}>The address may be incorrect, or the page may have moved.</p>
        <Link href="/" style={{ display: 'inline-block', marginTop: 12, padding: '12px 18px', background: 'var(--color-primary)', color: 'var(--color-on-primary)', fontWeight: 700, textDecoration: 'none' }}>Return to the audit engine</Link>
      </section>
    </main>
  );
}
