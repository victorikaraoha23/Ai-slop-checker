'use client';

import { useEffect } from 'react';

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Application route error', error);
  }, [error]);

  return (
    <main role="alert" style={{ minHeight: '70vh', display: 'grid', placeItems: 'center', padding: '32px 20px', color: 'var(--color-text)' }}>
      <section style={{ width: 'min(100%, 560px)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', padding: 'clamp(24px, 5vw, 40px)' }}>
        <p style={{ color: 'var(--color-primary)', fontSize: 12, fontWeight: 700, letterSpacing: '.12em' }}>AUDIT ENGINE / RECOVERY</p>
        <h1 style={{ fontSize: 'clamp(28px, 5vw, 42px)', lineHeight: 1.1, margin: '12px 0' }}>Something interrupted the audit.</h1>
        <p style={{ color: 'var(--color-text-muted)', lineHeight: 1.6 }}>The page encountered an unexpected error. Your saved scan can still be resumed if it is available in this tab.</p>
        {error.digest ? <p style={{ color: 'var(--color-text-muted)', fontSize: 12 }}>Reference: {error.digest}</p> : null}
        <button type="button" onClick={() => reset()} style={{ marginTop: 12, border: 0, padding: '12px 18px', background: 'var(--color-primary)', color: 'var(--color-on-primary)', fontWeight: 700, cursor: 'pointer' }}>Try again</button>
      </section>
    </main>
  );
}
