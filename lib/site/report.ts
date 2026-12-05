import type { Finding, GoodMark } from '@/lib/types';

export interface PageAudit {
  url: string;
  findings: Finding[];
  goodMarks: GoodMark[];
}

export interface AggregatedFinding extends Finding {
  affectedPages: number;
  sampleUrls: string[];
}

export interface AggregatedGoodMark extends GoodMark {
  affectedPages: number;
}

/**
 * Aggregate findings by detector across distinct pages.
 *
 * A detector may emit more than one evidence item for the same page. That
 * must not inflate affectedPages: prevalence is a count of distinct pages,
 * not a count of raw detector records.
 */
export function aggregatePageAudits(audits: PageAudit[]): {
  findings: AggregatedFinding[];
  goodMarks: AggregatedGoodMark[];
} {
  const findings = new Map<string, AggregatedFinding>();
  const goodMarks = new Map<string, AggregatedGoodMark>();

  for (const audit of audits) {
    const pageFindingIds = new Set<string>();
    for (const finding of audit.findings) {
      if (pageFindingIds.has(finding.id)) continue;
      pageFindingIds.add(finding.id);

      const current = findings.get(finding.id);
      if (!current) {
        findings.set(finding.id, {
          ...finding,
          affectedPages: 1,
          sampleUrls: [audit.url],
        });
        continue;
      }

      current.affectedPages += 1;
      if (current.sampleUrls.length < 3 && !current.sampleUrls.includes(audit.url)) {
        current.sampleUrls.push(audit.url);
      }
      if (finding.points > current.points) {
        current.points = finding.points;
        current.note = finding.note;
        current.roast = finding.roast;
      }
      const evidence = new Set(current.evidence.map((item) => item.label));
      for (const item of finding.evidence) {
        if (!evidence.has(item.label) && current.evidence.length < 3) {
          current.evidence.push(item);
          evidence.add(item.label);
        }
      }
    }

    const pageGoodMarkTitles = new Set<string>();
    for (const mark of audit.goodMarks) {
      if (pageGoodMarkTitles.has(mark.title)) continue;
      pageGoodMarkTitles.add(mark.title);
      const current = goodMarks.get(mark.title);
      if (current) current.affectedPages += 1;
      else goodMarks.set(mark.title, { ...mark, affectedPages: 1 });
    }
  }

  return {
    findings: [...findings.values()].sort((a, b) =>
      b.points - a.points || b.affectedPages - a.affectedPages || a.title.localeCompare(b.title)),
    goodMarks: [...goodMarks.values()].sort((a, b) =>
      b.affectedPages - a.affectedPages || a.title.localeCompare(b.title)),
  };
}
