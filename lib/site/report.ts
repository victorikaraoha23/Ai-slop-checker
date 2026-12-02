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
 * Deduplicate repeated detector IDs across pages. Repetition increases the
 * prevalence shown to the user, not the score: a site-wide issue is not
 * counted as 30 separate defects merely because it appears on 30 pages.
 */
export function aggregatePageAudits(audits: PageAudit[]): {
  findings: AggregatedFinding[];
  goodMarks: AggregatedGoodMark[];
} {
  const findings = new Map<string, AggregatedFinding>();
  const goodMarks = new Map<string, AggregatedGoodMark>();

  for (const audit of audits) {
    for (const finding of audit.findings) {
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

    for (const mark of audit.goodMarks) {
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
