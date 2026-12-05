'use client';
import { useState } from 'react';
import { Gauge, ImprovementPlan } from './Forensics';
import type { Recommendation } from '@/lib/recommend';
import type { Finding, GoodMark } from '@/lib/types';

interface BuilderHit { builder: string; confidence: string; evidence: string[]; }
interface SiteFinding extends Finding {
  affectedPages: number;
  sampleUrls: string[];
}
interface CrawlPage {
  url: string;
  depth: number;
  status: 'scanned' | 'failed' | 'skipped';
  title?: string;
  error?: string;
  rendered?: boolean;
  renderError?: string;
}
interface CrawlSummary {
  discovered: number;
  scanned: number;
  failed: number;
  skipped: number;
  coverage: number;
  complete: boolean;
  robotsTxt: 'found' | 'missing' | 'unavailable';
  limits: { maxPages: number; maxDepth: number; concurrency: number };
  rendering?: { enabled: boolean; attempted: number; rendered: number; failed: number; skipped: number };
  pages: CrawlPage[];
}
interface SiteReport {
  host: string;
  url?: string;
  checkedAt?: string;
  site: { builders: BuilderHit[]; verdict: string };
  design: { score: number; findings: SiteFinding[]; goodMarks: GoodMark[] };
  crawl?: CrawlSummary;
  text: { score: number; verdict: string; confidence: string } | null;
  aiAnalysis?: string | null;
  plan?: Recommendation[];
}

export function SiteLab({ onCheck, onResume, resumeAvailable, busy }: { onCheck: (url: string) => void; onResume: () => void; resumeAvailable: boolean; busy: boolean }) {
  const [url, setUrl] = useState('');
  return (
    <form className="panel audit-form" onSubmit={(e) => { e.preventDefault(); onCheck(url.trim()); }}>
      <label className="audit-label" htmlFor="website-url">Website URL</label>
      <div className="row audit-input-row">
        <label className="field">
          <span className="sr-only">Website URL to audit</span>
          <input id="website-url" type="text" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoComplete="url" placeholder="https://yourwebsite.com" spellCheck={false} required aria-describedby="audit-hint" />
        </label>
        <button className="go" type="submit" disabled={busy || resumeAvailable}>{busy ? 'Starting audit…' : 'Start audit'}</button>
      </div>
      <p className="audit-hint" id="audit-hint">Enter your homepage URL. We’ll discover and assess pages on the same website.</p>
      {resumeAvailable ? (
        <div className="resume-panel">
          <div><strong>A scan is already in progress</strong><p className="fine">Resume tracking the saved scan. Starting another scan will wait until this one is cleared.</p></div>
          <button className="quiet" type="button" onClick={onResume} disabled={busy}>Resume scan</button>
        </div>
      ) : null}
    </form>
  );
}

export function SiteReport({ report }: { report: SiteReport }) {
  return (
    <div className="lab-out">
      <div className="builder-card">
        <h3 className="report-h">Builder fingerprints</h3>
        <p className="builder-verdict">{report.site.verdict}</p>
        {report.site.builders.length ? (
          <ul className="builders">
            {report.site.builders.map((b) => (
              <li key={b.builder}>
                <b>{b.builder}</b><em>{b.confidence}</em>
                <span>{b.evidence.join(' · ') || 'header marker'}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {report.crawl ? (
        <section className="builder-card" aria-label="Whole-site crawl coverage">
          <h3 className="report-h">Whole-site coverage</h3>
          <p className="builder-verdict">
            {report.crawl.scanned} of {report.crawl.discovered} discovered pages scanned · {report.crawl.coverage}% coverage
          </p>
          <p className="fine">
            {report.crawl.failed} failed · {report.crawl.skipped} skipped · robots.txt {report.crawl.robotsTxt}.
            {' '}{report.crawl.rendering
              ? report.crawl.rendering.enabled
                ? 'JavaScript rendering: ' + report.crawl.rendering.rendered + ' ' +
                  (report.crawl.rendering.rendered === 1 ? 'page' : 'pages') + ' rendered' +
                  (report.crawl.rendering.failed ? ' · ' + report.crawl.rendering.failed + ' render attempts failed' : '') + '.'
                : 'Isolated browser renderer is not configured; this scan used static HTML only.'
              : 'JavaScript rendering details were not recorded for this earlier scan.'}
            {' '}{report.crawl.complete
              ? 'The discovered crawl queue was completed.'
              : 'The scan stopped at its page or time budget; remaining pages were not audited.'}
          </p>
          <ul className="builders">
            {report.crawl.pages.map((page) => (
              <li key={page.url}>
                <b>{page.title || new URL(page.url).pathname || '/'}</b>
                <em>{page.rendered ? 'rendered' : page.status}</em>
                <span>{page.url}{page.error ? ' · ' + page.error : ''}{page.renderError ? ' · render: ' + page.renderError : ''}</span>
              </li>
            ))}
          </ul>
          <p className="fine">Rendering is limited to JavaScript-shell pages and blocks third-party network requests; external embeds and API-driven content may therefore remain unavailable.</p>
        </section>
      ) : null}
      <div className="lab-verdict">
        <Gauge score={report.design.score} />
        <div>
          <h2 className="verdict-sm">Observable issues: {report.design.score}/100</h2>
          {report.text ? (
            <p className="fine">Experimental writing-style signals: {report.text.verdict} ({report.text.score}/100, {report.text.confidence} confidence)</p>
          ) : <p className="fine">Not enough on-page copy for the experimental writing-style review.</p>}
        </div>
      </div>
      {report.aiAnalysis ? (
        <section className="ai-analysis" aria-label="AI analysis">
          <h3 className="report-h">AI analysis</h3>
          {report.aiAnalysis.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </section>
      ) : null}
      {report.design.findings.length ? (
        <ol className="ev">{report.design.findings.slice(0, 8).map((f) => (
          <li key={f.id}>
            <h4>{f.title} {f.points > 0 ? '+' + f.points : '· INFO'} · {f.affectedPages}/{report.crawl?.scanned ?? 1} pages</h4>
            <p>{f.note}</p>
            {f.sampleUrls.length ? <p className="fine">Examples: {f.sampleUrls.join(' · ')}</p> : null}
          </li>
        ))}</ol>
      ) : <p className="fine">No design fingerprints. Suspiciously tasteful.</p>}
      {report.plan ? <ImprovementPlan plan={report.plan} /> : null}
    </div>
  );
}
