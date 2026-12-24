'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { TextLab } from '@/components/TextLab';
import { DocLab } from '@/components/DocLab';
import { SiteLab, SiteReport, SiteScanProgressPanel, type SiteScanProgress } from '@/components/SiteLab';
import { ShotUploader } from '@/components/ShotUploader';
import { ResultView } from '@/components/ResultView';
import { analyzeImageFile } from '@/lib/image';
import { drawBlobField, drawScoreBadge } from '@/lib/canvas';
import { renderReceiptPng, type ReceiptData } from '@/lib/receipt';
import { recommendations } from '@/lib/recommend';
import { verdictFor } from '@/lib/analyze';
import type { CheckResult } from '@/lib/types';
import type { Recommendation } from '@/lib/recommend';

type Tab = 'site' | 'text' | 'doc' | 'shot';
type Theme = 'light' | 'dark';
type UiResult = CheckResult & { fix: string; plan: Recommendation[]; aiAnalysisStatus?: string };
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'site', label: 'Site URL' },
  { id: 'text', label: 'AI Text' },
  { id: 'doc', label: 'Document' },
  { id: 'shot', label: 'Screenshot' },
];
const CAP = 'A closer look at the structure, content and visual signals found across your website.';
const SITE_SCAN_STORAGE_KEY = 'slopcheck:active-site-scan';
const SITE_SCAN_POLL_WINDOW_MS = 15 * 60 * 1000;

async function readApiEnvelope(response: Response): Promise<Record<string, unknown>> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error('The scan service returned an unexpected response. Please try again.');
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('The scan service returned an unreadable response. Please retry.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The scan service returned an invalid response. Please retry.');
  }
  return payload as Record<string, unknown>;
}

function apiMessage(payload: Record<string, unknown>, fallback: string): string {
  return typeof payload.error === 'string' && payload.error.trim() ? payload.error : fallback;
}

export default function HomePage() {
  const [tab, setTab] = useState<Tab>('site');
  const [theme, setTheme] = useState<Theme>('light');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [log, setLog] = useState<{ label: string; hit: boolean }[]>([]);
  const [result, setResult] = useState<UiResult | null>(null);
  const [siteReport, setSiteReport] = useState<Parameters<typeof SiteReport>[0]['report'] | null>(null);
  const [activeScanId, setActiveScanId] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<SiteScanProgress | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [showOrig, setShowOrig] = useState(false);
  const [critic, setCritic] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvasRef.current) return drawBlobField(canvasRef.current);
  }, []);
  useEffect(() => {
    // Defer the preference update until after the effect has completed. This
    // avoids a synchronous cascading render while still restoring the saved
    // theme immediately after the page mounts.
    const timer = window.setTimeout(() => {
      const savedTheme = window.localStorage.getItem('slopcheck:theme');
      if (savedTheme === 'light' || savedTheme === 'dark') {
        setTheme(savedTheme);
      } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        setTheme('dark');
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('slopcheck:theme', theme);
  }, [theme]);

  useEffect(() => {
    try {
      const savedScanId = window.sessionStorage.getItem(SITE_SCAN_STORAGE_KEY);
      if (savedScanId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(savedScanId)) {
        window.setTimeout(() => setActiveScanId(savedScanId), 0);
      } else if (savedScanId) {
        window.sessionStorage.removeItem(SITE_SCAN_STORAGE_KEY);
      }
    } catch {
      // Session storage can be disabled; current-page scan tracking still works.
    }
  }, []);
  useEffect(() => {
    const el = document.getElementById('scoreArt') as HTMLCanvasElement | null;
    if (result && el) drawScoreBadge(el, result.score);
  }, [result]);
  function trace(label: string, hit: boolean) {
    setLog((p) => [...p.slice(-5), { label, hit }]);
  }
  function clear() {
    setResult(null); setSiteReport(null); setCritic(null);
    setLog([]); setError(''); setShowOrig(false); setScanProgress(null);
  }
  function saveActiveScan(scanId: string | null) {
    setActiveScanId(scanId);
    try {
      if (scanId) window.sessionStorage.setItem(SITE_SCAN_STORAGE_KEY, scanId);
      else window.sessionStorage.removeItem(SITE_SCAN_STORAGE_KEY);
    } catch {
      // Keep the in-memory scan handle even when session storage is unavailable.
    }
  }
  async function waitForSiteScan(scanId: string) {
    let lastProgress = '';
    let delayMs = 2500;
    const deadline = Date.now() + SITE_SCAN_POLL_WINDOW_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
      let statusResponse: Response;
      try {
        statusResponse = await fetch('/api/site/' + encodeURIComponent(scanId), { cache: 'no-store' });
      } catch {
        delayMs = Math.min(delayMs * 2, 15000);
        continue;
      }
      if (statusResponse.status === 429 || statusResponse.status >= 500) {
        const retryAfter = Number(statusResponse.headers.get('retry-after'));
        delayMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 30000)
          : Math.min(delayMs * 2, 15000);
        continue;
      }
      if (statusResponse.status === 404) {
        saveActiveScan(null);
        throw new Error('This saved scan is no longer available. Start a new scan.');
      }
      const statusData = await readApiEnvelope(statusResponse);
      if (!statusResponse.ok || statusData.ok !== true) {
        throw new Error(apiMessage(statusData, 'Could not retrieve scan progress.'));
      }
      const rawState = statusData.data;
      if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
        throw new Error('The scan service returned incomplete progress data. Retry tracking or resume the scan.');
      }
      const state = rawState as Record<string, unknown>;
      const liveCounts = state.progress && typeof state.progress === 'object' ? state.progress as Record<string, unknown> : {};
      setScanProgress({
        status: state.status === 'queued' || state.status === 'running' || state.status === 'completed' || state.status === 'failed' ? state.status : 'running',
        stage: typeof state.stage === 'string' ? state.stage : typeof state.status === 'string' ? state.status : 'running',
        discovered: Number(liveCounts.discovered ?? 0),
        scanned: Number(liveCounts.scanned ?? 0),
        failed: Number(liveCounts.failed ?? 0),
        skipped: Number(liveCounts.skipped ?? 0),
        coverage: Number(liveCounts.coverage ?? 0),
        events: Array.isArray(state.events) ? [...state.events].reverse().filter((event: { stage?: unknown; message?: unknown; created_at?: unknown }) =>
          typeof event.stage === 'string' && typeof event.message === 'string' && typeof event.created_at === 'string'
        ) : [],
        createdAt: typeof state.createdAt === 'string' ? state.createdAt : undefined,
      });
      if (state.status === 'completed' && state.report && typeof state.report === 'object') return state.report as NonNullable<Parameters<typeof SiteReport>[0]['report']>;
      if (state.status === 'completed') {
        saveActiveScan(null);
        throw new Error('The scan finished but its report was unavailable. Start a fresh scan.');
      }
      if (state.status === 'failed') {
        saveActiveScan(null);
        throw new Error(typeof state.error === 'string' && state.error ? state.error : 'The website scan failed. Please try again.');
      }
      const progress = liveCounts;
      const currentStage = typeof state.stage === 'string' ? state.stage : 'queued';
      const progressLabel = currentStage === 'crawling'
        ? 'crawling ' + (progress.scanned ?? 0) + '/' + Math.max(Number(progress.discovered ?? 0), 1) + ' pages'
        : currentStage === 'rendering' ? 'rendering JavaScript page content'
        : currentStage === 'analyzing' ? 'analyzing page evidence'
        : currentStage === 'reporting' ? 'building final report'
        : currentStage === 'retrying' ? 'retrying scan worker'
        : 'scan ' + currentStage;
      if (progressLabel !== lastProgress) {
        trace(progressLabel, false);
        lastProgress = progressLabel;
      }
      delayMs = 2500;
    }
    throw new Error('This scan is still processing. Its ID is saved in this tab; choose “Resume scan” to keep tracking it without creating another scan.');
  }
  function showSiteReport(rep: NonNullable<Parameters<typeof SiteReport>[0]['report']>) {
    rep.site.builders.forEach((b: { builder: string }) => trace(b.builder.toLowerCase(), true));
    rep.design.findings.slice(0, 4).forEach((f: { title: string }) => trace(f.title.toLowerCase().slice(0, 32), true));
    trace('observable issues ' + rep.design.score + '/100', rep.design.score >= 35);
    setSiteReport(rep);
    if (rep.url) setPreview('https://image.thum.io/get/width/1200/crop/900/noanimate/' + encodeURIComponent(rep.url));
    setTimeout(() => document.getElementById('sitereport')?.scrollIntoView({ behavior: 'smooth' }), 60);
  }
  async function checkSite(url: string) {
    if (!url) { setError('Paste a URL first.'); return; }
    clear(); setBusy(true);
    setScanProgress({ status: 'queued', stage: 'queued', discovered: 0, scanned: 0, failed: 0, skipped: 0, coverage: 0, events: [] });
    trace('fetching page', false);
    try {
      const r = await fetch('/api/site', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const d = await readApiEnvelope(r);
      if (!r.ok || d.ok !== true) throw new Error(apiMessage(d, 'The scan could not be started. Please try again.'));
      const responseData = d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data as Record<string, unknown> : {};
      let rep = responseData.report && typeof responseData.report === 'object' ? responseData.report as NonNullable<Parameters<typeof SiteReport>[0]['report']> : null;
      const scanId = responseData.scanId;
      if (!rep && typeof scanId === 'string') {
        saveActiveScan(scanId);
        trace('scan queued', false);
        rep = await waitForSiteScan(scanId);
      }
      if (!rep) throw new Error('The scan returned no report.');
      saveActiveScan(null);
      showSiteReport(rep);
      setBusy(false);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Scan failed.');
    }
  }
  async function resumeSiteScan() {
    if (!activeScanId) return;
    clear(); setBusy(true);
    trace('resuming saved scan', false);
    try {
      const rep = await waitForSiteScan(activeScanId);
      saveActiveScan(null);
      showSiteReport(rep);
      setBusy(false);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Could not resume scan.');
    }
  }
  async function onShot(file: File) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('PNG, JPG or WebP only.'); return; }
    if (file.size > 12 * 1024 * 1024) { setError('Over 12 MB.'); return; }
    clear(); setBusy(true);
    const obj = URL.createObjectURL(file);
    setPreview(obj); setShowOrig(true);
    trace('reading pixels locally', false);
    try {
      const rep = await analyzeImageFile(file);
      let aiAnalysis: string | null = null;
      let aiAnalysisStatus: string | undefined;
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          bitmap.close();
          throw new Error('Image compression is unavailable.');
        }
        try {
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        } finally {
          bitmap.close();
        }
        const toJpeg = (quality: number) => new Promise<Blob>((resolve, reject) => canvas.toBlob(
          (blob) => blob ? resolve(blob) : reject(new Error('Could not prepare screenshot.')),
          'image/jpeg',
          quality,
        ));
        let compressed = await toJpeg(0.82);
        if (compressed.size > 3_800_000) {
          const smaller = document.createElement('canvas');
          const reducedScale = Math.min(1, 1280 / Math.max(canvas.width, canvas.height));
          smaller.width = Math.max(1, Math.round(canvas.width * reducedScale));
          smaller.height = Math.max(1, Math.round(canvas.height * reducedScale));
          const smallerContext = smaller.getContext('2d');
          if (!smallerContext) throw new Error('Image compression is unavailable.');
          smallerContext.drawImage(canvas, 0, 0, smaller.width, smaller.height);
          compressed = await new Promise<Blob>((resolve, reject) => smaller.toBlob(
            (blob) => blob ? resolve(blob) : reject(new Error('Could not prepare screenshot.')),
            'image/jpeg',
            0.68,
          ));
        }
        if (compressed.size > 4 * 1024 * 1024) throw new Error('Screenshot is too large to send for AI review.');
        const form = new FormData();
        form.append('file', compressed, 'screenshot.jpg');
        const response = await fetch('/api/image', { method: 'POST', body: form });
        const payload = await response.json();
        if (response.ok && payload?.ok && typeof payload.data?.aiAnalysisStatus === 'string') {
          aiAnalysisStatus = payload.data.aiAnalysisStatus;
          aiAnalysis = typeof payload.data.aiAnalysis === 'string' ? payload.data.aiAnalysis : null;
        } else {
          aiAnalysisStatus = 'provider_error';
        }
      } catch {
        // Local visual heuristics remain useful when the AI provider is unavailable.
        aiAnalysisStatus = 'provider_error';
      }
      rep.findings.slice(0, 6).forEach((f) => trace(f.title.toLowerCase().slice(0, 32), true));
      trace('observable issues ' + rep.score + '/100', rep.score >= 35);
      setResult({ host: file.name.replace(/\.[^.]+$/, '') || 'screenshot', findings: rep.findings, goodMarks: rep.goodMarks, score: rep.score, verdict: rep.verdict, screenshotUrl: obj, pageTitle: null, checkedAt: new Date().toISOString(), fix: rep.fix, plan: recommendations(rep.findings), aiAnalysis, aiAnalysisStatus });
      setBusy(false);
    } catch (e) { setBusy(false); setError(e instanceof Error ? e.message : 'Could not read image.'); }
  }

  function flash(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }
  // Legacy clipboard fallback for when the async Clipboard API is blocked
  // (page not focused, permission denied, insecure context).
  function legacyCopy(text: string): boolean {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  // Build the receipt data from whichever result is on screen.
  function buildReceipt(): ReceiptData | null {
    if (result) {
      return {
        host: result.host, score: result.score, verdict: result.verdict, kind: 'image',
        checkedAt: result.checkedAt,
        lines: result.findings.map((f) => ({ title: f.title, points: f.points })),
      };
    }
    if (siteReport) {
      const builderLines = siteReport.site.builders.map((b) => ({ title: `${b.builder} builder marker`, points: 0 }));
      const findingLines = siteReport.design.findings.map((f) => ({ title: f.title + (f.affectedPages > 1 ? ' (' + f.affectedPages + '/' + (siteReport.crawl?.scanned ?? 1) + ' pages)' : ''), points: f.points }));
      return {
        host: siteReport.host, score: siteReport.design.score,
        verdict: verdictFor(siteReport.design.score), kind: 'site',
        checkedAt: siteReport.checkedAt ?? new Date().toISOString(),
        lines: [...builderLines, ...findingLines],
      };
    }
    return null;
  }
  function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  async function shareSummary(score: number, verdict: string, host: string) {
    const data: ReceiptData = { score, verdict: { score, label: verdict, summary: verdict }, host, kind: 'text', checkedAt: new Date().toISOString(), lines: [] };
    await shareReceipt(data);
  }
  async function share() {
    const data = buildReceipt();
    await shareReceipt(data);
  }
  async function shareReceipt(data: ReceiptData | null) {
    if (!data) { flash('Run a scan first, then share the receipt.'); return; }
    const t = `Observable issue score ${data.score}/100 on ${data.host} — slopcheck.`;
    const text = `${t} ${window.location.href}`;
    let png: Blob | null = null;
    try {
      png = await renderReceiptPng(data);
    } catch {
      png = null;
    }
    const filename = `slop-receipt-${data.host.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;

    // 1) Native share with the PNG file attached (mobile / supporting browsers).
    if (png && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([png], filename, { type: 'image/png' })] })) {
      try {
        await navigator.share({ files: [new File([png], filename, { type: 'image/png' })], title: 'slopcheck', text: t });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return;
        // else fall through to download/clipboard
      }
    }

    // 2) Copy the PNG image to the clipboard when possible.
    if (png && navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem !== 'undefined') {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        flash('Slop receipt copied as an image. Paste it anywhere.');
        return;
      } catch { /* fall through */ }
    }

    // 3) Download the PNG (always works) + try to copy the text link too.
    if (png) {
      downloadBlob(png, filename);
      flash('Slop receipt downloaded as a PNG.');
      return;
    }

    // 4) No canvas available — fall back to copying the text summary.
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); flash('Copied to clipboard. Go confess publicly.'); return; } catch { /* fall through */ }
    }
    if (legacyCopy(text)) flash('Copied to clipboard. Go confess publicly.');
    else flash('Could not share automatically — screenshot it instead.');
  }
  return (
    <div className="wrap">
      <header className="top">
        <span className="mark">AI <span className="slash">/</span> Slop Checker <span className="live"><i />AUDIT ENGINE</span></span>
        <div className="top-actions"><span className="tag">A forensic lab for machine-made content</span><button className="theme-toggle" type="button" onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')} aria-label="Toggle color theme" aria-pressed={theme === 'dark'}>{theme === 'light' ? 'Dark mode' : 'Light mode'}</button></div>
      </header>
      <div className="ticker" aria-hidden="true">
        <span>WEBSITE QUALITY · SEARCH VISIBILITY · CONTENT CLARITY · DESIGN SIGNALS · TECHNICAL STRUCTURE ·&nbsp;</span>
      </div>
      <main>
        <section className="hero">
          <div className="intro">
            <span className="kicker">Website audit / 01</span>
            <h1>Find what’s holding your <span className="hot">website back.</span></h1>
            <p className="lede">Get a clearer picture of your website’s SEO, AI visibility, content quality, design signals and technical structure — with practical recommendations you can act on.</p>
            <div className="seg" role="tablist" aria-label="What are you checking">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id}
                  onClick={() => { setTab(t.id); clear(); setPreview(null); }}>{t.label}</button>
              ))}
            </div>
            {tab === 'site' ? <SiteLab onCheck={(u) => void checkSite(u)} onResume={() => void resumeSiteScan()} resumeAvailable={Boolean(activeScanId)} busy={busy} /> : null}
            {tab === 'text' ? <TextLab onShare={(score, verdict, host) => void shareSummary(score, verdict, host)} /> : null}
            {tab === 'doc' ? <DocLab onShare={(score, verdict, host) => void shareSummary(score, verdict, host)} /> : null}
            {tab === 'shot' ? <ShotUploader onFile={(f) => void onShot(f)} /> : null}
            <p className="err" role="alert">{error}</p>
          </div>
          <figure className="scope">
            <div className="specimen">
              <div className="specimen-bar">
                <span>SPECIMEN · {busy ? 'SCANNING' : preview ? 'CAPTURED' : 'ARMED'}</span>
                <span className="dots"><i /><i /><i /></span>
              </div>
              <div className="screen">
                <canvas ref={canvasRef} style={{ opacity: showOrig && preview ? 0 : 1 }} />
                {preview ? <Image src={preview} alt="" fill unoptimized sizes="(max-width: 900px) 100vw, 50vw" style={{ opacity: showOrig ? 1 : 0 }} /> : null}
              </div>
              <figcaption className="cap">
                <p>{CAP}</p>
                {preview ? <button className="peek" type="button" onClick={() => setShowOrig((v) => !v)}>{showOrig ? 'Show instrument' : 'Show original'}</button> : null}
              </figcaption>
            </div>
            <ol className="log">
              {log.length === 0 ? <li><span className="log-empty">awaiting specimen…</span><b>···</b></li> : null}
              {log.map((l, i) => <li key={i} className={l.hit ? 'hit' : ''}><span>{l.label}</span><b>{l.hit ? 'HIT' : '···'}</b></li>)}
            </ol>
          </figure>
        </section>
        {busy ? <SiteScanProgressPanel progress={scanProgress} saved={Boolean(activeScanId)} /> : null}
        <section className="stats" aria-label="Lab capabilities">
          <div className="stat"><b>8</b><span>text analysis engines</span></div>
          <div className="stat"><b>25</b><span>design checks</span></div>
          <div className="stat"><b>7</b><span>builder signatures</span></div>
          <div className="stat"><b>30</b><span>day scan retention</span></div>
        </section>
        {siteReport ? (
          <section className="result" id="sitereport">
            <div className="verdict-col">
              <SiteReport report={siteReport} />
              <div className="acts">
                <button className="go" type="button" onClick={() => void share()}>Share your shame</button>
                <button className="quiet" type="button" onClick={() => { clear(); setPreview(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Try another</button>
              </div>
            </div>
            <div className="receipt-col">
              <div className="receipt">
                <div className="rc-head"><span>Slop receipt</span><span>{siteReport.host}</span></div>
                <ol className="items">
                  {siteReport.site.builders.map((b) => <li key={b.builder}><span>{b.builder} marker ({b.confidence})</span><span>INFO</span></li>)}
                  {siteReport.design.findings.map((f) => <li key={f.id}><span>{f.title}</span><span>{f.points > 0 ? `+${f.points}` : 'INFO'}</span></li>)}
                </ol>
                <div className="total"><span>Observable issue score</span><span>{siteReport.design.score}/100</span></div>
              </div>
              <p className="fine">Builder fingerprints use markers verified on live deployments. Style signals alone are never used as builder evidence. Text methods ported from SlopTotal research (MIT).</p>
            </div>
          </section>
        ) : null}
        {result ? <ResultView result={result} critic={critic} busy={false} onShare={() => void share()} onReset={() => { clear(); setPreview(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} /> : null}
      </main>
      <div className="toast-wrap" aria-live="polite" aria-atomic="true">
        {toast ? <div className="toast" role="status">{toast}</div> : null}
      </div>
      <footer>
        <span>slop/check — a forensic lab for machine-made content.</span>
        <span>Site URLs, reports and page findings are stored for up to 30 days; fetched HTML is not retained. Text, document and screenshot inputs are not saved.</span>
      </footer>
    </div>
  );
}
