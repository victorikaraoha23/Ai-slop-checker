'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#F7F6F2', color: '#161614', fontFamily: 'Arial, sans-serif' }}>
        <main role="alert" style={{ width: 'min(100%, 560px)', border: '1px solid #DCD9D0', background: '#ECEAE4', padding: 32 }}>
          <p style={{ color: '#DF1377', fontSize: 12, fontWeight: 700, letterSpacing: '.12em' }}>AI / SLOP CHECKER</p>
          <h1 style={{ fontSize: 34, lineHeight: 1.1 }}>The audit engine needs a restart.</h1>
          <p style={{ lineHeight: 1.6, color: '#5A5854' }}>An unexpected application error occurred. Try loading the application again.</p>
          <button type="button" onClick={() => reset()} style={{ border: 0, padding: '12px 18px', background: '#DF1377', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}>Reload application</button>
        </main>
      </body>
    </html>
  );
}
