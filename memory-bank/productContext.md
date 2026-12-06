# Product Context

## Problem

Website owners need practical, evidence-backed feedback about the quality, structure, discoverability, and clarity of their websites. AI-generated site patterns can be one observable signal, but no single design or writing pattern proves AI authorship.

## User experience

1. Users can submit a website URL, text, a document, or a screenshot.
2. Website scans discover and inspect a bounded set of same-host pages, respecting robots.txt and execution limits.
3. The report presents findings, evidence, affected-page prevalence, coverage, and prioritized recommendations.
4. Text and document modes analyze writing-style signals with an experimental heuristic ensemble.
5. Screenshot mode analyzes visual signals client-side.
6. Optional AI explanation can clarify supplied evidence but must not invent findings.

## Product principles

- Evidence before verdicts: show what was observed and where.
- Explain uncertainty: scores are heuristic indexes, not probabilities or proof of AI authorship.
- Coverage transparency: disclose scanned, failed, skipped, and undiscovered scope where available.
- Actionability: recommendations should map to specific findings and practical fixes.
- Safe by design: bound user input, outbound requests, crawl work, provider responses, and retention.
- Preserve a playful forensic-lab identity without making unsupported accusations.

## Current limitations

The website scanner currently provides an initial set of HTML and content checks. Comprehensive AEO, structured-data validation, accessibility, Core Web Vitals, security-header analysis, pricing intelligence, conversion analysis, competitor analysis, and automated remediation are not complete capabilities. Refer to `README.md` and `docs/architecture.md` for current scope and operating limits.
