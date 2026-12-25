import type { Metadata } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';
import './home-redesign.css';
import './components.css';
import './result.css';
import './lab.css';

export const metadata: Metadata = {
  title: 'AI Slop Checker — website and content evaluation',
  description:
    'Evaluate websites, written content, documents and screenshots. Get evidence-backed findings and practical recommendations.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
