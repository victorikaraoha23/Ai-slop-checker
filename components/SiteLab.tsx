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
interface ScanEvent {
  stage: string;
  message: string;
  created_at: string;
}
export interface SiteScanProgress {
  status: 'queued' | 'running' | 'completed' | 'failed';
  stage: string;
  discovered: number;
  scanned: number;
  failed: number;
  skipped: number;
  coverage: number;
  events: ScanEvent[];
  createdAt?: string;
}
interface SiteReportData {
  host: string;
  url?: string;
  checkedAt?: string;
  site: { builders: BuilderHit[]; verdict: string };
  design: { score: number; findings: SiteFinding[]; goodMarks: GoodMark[] };
  crawl?: CrawlSummary;
  text: { score: number; verdict: string; confidence: string } | null;
  aiAnalysis?: string | null;
  aiAnalysisStatus?: 'available' | 'not_configured' | 'timed_out' | 'provider_error' | 'invalid_response';
  plan?: Recommendation[];
}

const STAGES = [
  { id: 'queued', label: 'Queued' },
  { id: 'crawling', label: 'Crawling' },
  { id: 'analyzing', label: 'Analysis' },
  { id: 'reporting', label: 'Report' },
] as const;

function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    queued: 'Waiting for a worker',
    crawling: 'Discovering and auditing pages',
    rendering: 'Rendering JavaScript-driven content',
    analyzing: 'Analyzing page evidence',
    reporting: 'Preparing your report',
    retrying: 'Recovering the scan worker',
  };
  return labels[stage] ?? 'Preparing your audit';
}

export function SiteScanProgressPanel({ progress, saved }: { progress: SiteScanProgress | null; saved: boolean }) {
  const stage = progress?.stage ?? 'queued';
  const stageIndex = STAGES.findIndex((item) => item.id === stage);
  const events = progress?.events.slice(-5) ?? [];
  const started = progress?.createdAt ? new Date(progress.createdAt) : null;
  const startedLabel = started && !Number.isNaN(started.getTime())
    ? started.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <section className="scan-progress" aria-live="polite" aria-label="Website audit progress">
      <div className="progress-topline">
        <span className="progress-pulse" aria-hidden="true" />
        <span className="progress-kicker">LIVE WEBSITE AUDIT</span>
        <span className="progress-status">{progress?.status === 'queued' ? 'QUEUED' : 'IN PROGRESS'}</span>
      </div>
      <div className="progress-heading">
        <div>
          <p className="report-h">Current stage</p>
          <h2>{stageLabel(stage)}</h2>
          <p className="fine">
            {progress?.status === 'queued'
              ? 'Your audit is in the queue. We’ll begin as soon as a worker is available.'
              : 'We’re collecting evidence from the pages we can safely access. This can take several minutes.'}
          </p>
        </div>
      </div>
      <ol className="progress-steps" aria-label="Audit stages">
        {STAGES.map((item, index) => {
          const active = item.id === stage || (stage === 'retrying' && item.id === 'crawling');
          const complete = stageIndex > index;
          return (
            <li key={item.id} className={active ? 'active' : complete ? 'complete' : ''} aria-current={active ? 'step' : undefined}>
              <span className="step-dot" aria-hidden="true">{complete ? '✓' : index + 1}</span>
              <span>{item.label}</span>
            </li>
          );
        })}
      </ol>
      <div className="progress-metrics">
        <div><b>{progress?.discovered ?? '—'}</b><span>Discovered</span></div>
        <div><b>{progress?.scanned ?? '—'}</b><span>Scanned</span></div>
        <div><b>{progress ? progress.failed + progress.skipped : '—'}</b><span>Failed / skipped</span></div>
        <div><b>{progress && progress.discovered > 0 ? progress.coverage + '%' : '—'}</b><span>Crawl coverage</span></div>
      </div>
      {progress && progress.discovered > 0 ? (
        <div className="crawl-progress-track" role="progressbar" aria-label="Discovered-page crawl coverage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.coverage}>
          <span style={{ width: progress.coverage + '%' }} />
        </div>
      ) : null}
      {events.length ? (
        <div className="progress-activity">
          <h3 className="report-h">Recent activity</h3>
          <ol className="progress-events">
            {events.map((event, index) => (
              <li key={event.created_at + event.stage + index}>
                <span className="progress-marker" aria-hidden="true" />
                <span><b>{event.stage}</b>{event.message}</span>
                <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <p className="fine progress-saved">
        {saved ? 'Your scan ID is saved in this browser tab. You can resume tracking if you leave and return.' : startedLabel ? 'Audit accepted at ' + startedLabel + '.' : 'Progress updates are based on actual crawler events, not an estimated percentage.'}
      </p>
    </section>
  );
}

export function SiteLab({ onCheck, onResume, resumeAvailable, busy }: { onCheck: (url: string) => void; onResume: () => void; resumeAvailable: boolean; busy: boolean }) {
  const [url, setUrl] = useState('');
  return (
    <form className="panel audit-form" onSubmit={(e) => { e.preventDefault(); onCheck(url.trim()); }}>
      <label className="audit-label" htmlFor="website-url">Website URL</label>
      <div className="row audit-input-row">
        <label className="field">
          <span className="sr-only">Website URL to audit</span>
          <input id="website-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoComplete="url" placeholder="https://yourwebsite.com" spellCheck={false} required aria-describedby="audit-hint" />
        </label>
        <button className="go" type="submit" disabled={busy || resumeAvailable}>{busy ? 'Starting audit…' : 'Start audit'}</button>
      </div>
      <p className="audit-hint" id="audit-hint">Enter your homepage URL. We’ll discover same-site pages; extracted copy is sent to Vercel AI Gateway for an evidence-grounded review.</p>
      {resumeAvailable ? (
        <div className="resume-panel">
          <div><strong>A scan is already in progress</strong><p className="fine">Resume tracking the saved scan. Starting another scan will wait until this one is cleared.</p></div>
          <button className="quiet" type="button" onClick={onResume} disabled={busy}>Resume scan</button>
        </div>
      ) : null}
    </form>
  );
}

export function SiteReport({ report }: { report: SiteReportData }) {
  const findings = report.design.findings.slice(0, 8);
  const crawl = report.crawl;
  return (
    <div className="lab-out">
      <section className="site-summary" aria-label="Audit summary">
        <div className="site-summary-copy">
          <p className="report-h">AUDIT SUMMARY · {report.host}</p>
          <h2>{report.design.score <= 20 ? 'A relatively clean result.' : report.design.score <= 45 ? 'Some issues need attention.' : report.design.score <= 70 ? 'Several areas need work.' : 'Significant quality issues found.'}</h2>
          <p className="fine">This score reflects observable website issues found in the pages scanned. It is not an authorship verdict or a measure of search ranking.</p>
          {report.url ? <a className="report-site-link" href={report.url} target="_blank" rel="noreferrer">{report.url}</a> : null}
        </div>
        <div className="site-score">
          <Gauge score={report.design.score} />
          <span>Observable issues</span>
        </div>
      </section>

      {crawl ? (
        <section className="builder-card coverage-card" aria-label="Whole-site crawl coverage">
          <div className="coverage-heading">
            <div><h3 className="report-h">Crawl coverage</h3><p className="coverage-big">{crawl.scanned} <span>of {crawl.discovered} discovered pages</span></p></div>
            <b className="coverage-percent">{crawl.coverage}%</b>
          </div>
          <div className="crawl-progress-track" role="progressbar" aria-label="Crawl coverage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={crawl.coverage}>
            <span style={{ width: crawl.coverage + '%' }} />
          </div>
          <div className="coverage-stats">
            <span><b>{crawl.failed}</b> failed</span><span><b>{crawl.skipped}</b> skipped</span><span><b>{crawl.pages.length}</b> page records</span>
          </div>
          <p className="fine">
            {crawl.complete ? 'The discovered crawl queue was completed.' : 'The scan reached its page or time budget; undiscovered and unscanned pages were not audited.'}
            {' '}robots.txt: {crawl.robotsTxt}.
            {' '}{crawl.rendering
              ? crawl.rendering.enabled
                ? 'JavaScript rendering: ' + crawl.rendering.rendered + ' rendered, ' + crawl.rendering.failed + ' failed, ' + crawl.rendering.skipped + ' skipped.'
                : 'JavaScript execution is disabled for this MVP. This report uses server-delivered HTML; content injected only after page load may be missing.'
              : 'Rendering details were not recorded for this earlier scan.'}
          </p>
          <details className="crawl-pages">
            <summary>Page-by-page results ({crawl.pages.length})</summary>
            <ul className="builders">
              {crawl.pages.map((page) => (
                <li key={page.url}>
                  <b>{page.title || page.url}</b>
                  <em>{page.rendered ? 'rendered' : page.status}</em>
                  <span>{page.url}{page.error ? ' · ' + page.error : ''}{page.renderError ? ' · render: ' + page.renderError : ''}</span>
                </li>
              ))}
            </ul>
          </details>
          <p className="fine coverage-limit">Audit limits: up to {crawl.limits.maxPages} pages, depth {crawl.limits.maxDepth}, {crawl.limits.concurrency} concurrent requests. Results represent the pages discovered and scanned within these limits.</p>
        </section>
      ) : null}

      <section className="site-findings" aria-label="Priority findings">
        <div className="section-heading">
          <div><h3 className="report-h">What needs attention</h3><p className="report-lede">{findings.length ? 'The most important observable issues found in this audit.' : 'No scored issues were detected in the pages that were scanned.'}</p></div>
          <span className="finding-count">{report.design.findings.length} findings</span>
        </div>
        {findings.length ? (
          <ol className="ev">
            {findings.map((finding) => (
              <li key={finding.id}>
                <div className="finding-title-row">
                  <h4>{finding.title}</h4>
                  <span className="finding-points">{finding.points > 0 ? '+' + finding.points : 'INFO'}</span>
                </div>
                <p>{finding.note}</p>
                <p className="finding-prevalence">{finding.affectedPages} of {crawl?.scanned ?? 1} scanned pages affected</p>
                {finding.sampleUrls.length ? <details className="finding-samples"><summary>View evidence locations ({finding.sampleUrls.length})</summary><ul>{finding.sampleUrls.map((url) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details> : null}
              </li>
            ))}
          </ol>
        ) : <p className="fine">No design or content fingerprints were found in the available evidence.</p>}
      </section>

      {report.plan?.length ? <section className="site-plan"><ImprovementPlan plan={report.plan} /></section> : null}

      <section className="ai-analysis" aria-label="AI analysis">
        <h3 className="report-h">AI auditor’s interpretation</h3>
        {report.aiAnalysis ? (
          report.aiAnalysis.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)
        ) : (
          <p className="fine">
            {report.aiAnalysisStatus === 'not_configured'
              ? 'AI interpretation is not configured for this deployment. The evidence-based scan results above are still available.'
              : report.aiAnalysisStatus === 'timed_out'
                ? 'The AI provider took too long to respond. The website scan completed; its evidence-based findings are available above.'
                : report.aiAnalysisStatus === 'invalid_response'
                  ? 'The AI provider returned an unusable response. The website scan completed; its evidence-based findings are available above.'
                  : report.aiAnalysisStatus === 'provider_error'
                    ? 'AI interpretation is temporarily unavailable because the provider request failed. The website scan completed; its evidence-based findings are available above.'
                    : 'AI interpretation was not recorded for this report. The evidence-based findings are available above.'}
          </p>
        )}
      </section>

      <div className="site-secondary-grid">
        <section className="builder-card">
          <h3 className="report-h">Builder fingerprints</h3>
          <p className="builder-verdict">{report.site.verdict}</p>
          {report.site.builders.length ? (
            <ul className="builders">
              {report.site.builders.map((builder) => (
                <li key={builder.builder}><b>{builder.builder}</b><em>{builder.confidence}</em><span>{builder.evidence.join(' · ') || 'Header marker'}</span></li>
              ))}
            </ul>
          ) : <p className="fine">No known builder markers were detected. This is not proof that the site is custom-built.</p>}
        </section>
        <section className="builder-card text-signal-card">
          <h3 className="report-h">Experimental writing-style signals</h3>
          {report.text ? (
            <><p className="builder-verdict">{report.text.verdict}</p><p className="fine">{report.text.score}/100 · {report.text.confidence} confidence. These heuristic signals are not an AI detector and cannot establish authorship.</p></>
          ) : <p className="fine">Not enough on-page copy was available for this experimental review.</p>}
        </section>
      </div>
      {report.design.goodMarks.length ? <p className="fine good-marks">{report.design.goodMarks.length} positive quality signals were also detected.</p> : null}
    </div>
  );
}
