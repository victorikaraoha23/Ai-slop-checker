import { analyzeText } from '../lib/text/ensemble';
import { detectBuilders, siteVerdict } from '../lib/site/fingerprints';
import { analyzeHtml, scoreFindings } from '../lib/analyze';
import { quickScore } from '../lib/text/ensemble';

const STOCK_PHRASE_SAMPLE = `Delve into the future of seamless productivity. Our cutting-edge, all-in-one platform empowers teams to unlock next-level results. Furthermore, it is important to note that leveraging robust innovation has never been easier. In conclusion, this game-changer will supercharge your workflow like never before. Additionally, the seamless interface elevates every interaction. Moreover, our revolutionary approach streamlines success. Lastly, unlock your potential today.`;

const NARRATIVE_SAMPLE = `I missed the bus on Tuesday because the rain had other plans. The driver waved as he passed, or maybe he was just adjusting the mirror — hard to tell through a fogged window. I walked instead, past the bakery that always smells better than it tastes, and arrived late with wet socks and a decent excuse. Nobody believed me, which felt fair.`;

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`  FAIL - ${name} ${extra}`); }
}

const DENSE_STOCK_PHRASE_SAMPLE = `In today's fast-paced digital landscape, leveraging cutting-edge innovation is crucial. Our all-in-one solution empowers visionaries to unlock seamless success. Delve into a realm where robust synergy meets next-level transformation. Furthermore, our game-changer supercharges outcomes. Moreover, streamline your journey with unparalleled excellence. Additionally, unleash the power of tomorrow, today. In conclusion, this revolutionary testament to progress will elevate your trajectory like never before. It is important to note that our pivotal platform delivers a tapestry of robust capabilities.`;

console.log('text ensemble');
const sample = analyzeText(STOCK_PHRASE_SAMPLE);
check('text score is finite and bounded', Number.isFinite(sample.score) && sample.score >= 0 && sample.score <= 100, `got ${sample.score}`);
const dense = analyzeText(DENSE_STOCK_PHRASE_SAMPLE);
check('dense phrase sample produces phrase-density signal', dense.engines.find((e) => e.code === 'SP')!.score > 0.5);
check('8 descriptive engines ran', sample.enginesTotal === 8, `got ${sample.enginesTotal}`);
check('stock phrase engine reports its own signal', sample.engines.find((e) => e.code === 'SP')!.score > 0);
check('paragraph diagnostics built', sample.paragraphs.length >= 1);
const narrative = analyzeText(NARRATIVE_SAMPLE);
check('narrative sample score is finite and bounded', Number.isFinite(narrative.score) && narrative.score >= 0 && narrative.score <= 100, `got ${narrative.score}`);

const q = quickScore(STOCK_PHRASE_SAMPLE);
check('quick score uses non-attributive heuristic labels', ['low-signal', 'mixed-signal', 'high-signal'].includes(q.label), `got ${q.label}`);
check('text verdict does not claim human or AI authorship', !/human-written|AI-generated|slop detected/i.test(sample.verdict));
check('uncalibrated text analysis remains low confidence', sample.confidence === 'low');
check('language is not guessed from a four-word English heuristic', sample.language === 'undetermined');
const tiny = analyzeText('The cat sat on the mat.');
check('insufficient text abstains to a neutral score', tiny.score === 50 && tiny.confidence === 'low', `got ${tiny.score}`);

console.log('site fingerprints');
const lovable = detectBuilders('<script src="https://cdn.gpteng.co/gptengineer.js"></script><img src="/lovable-uploads/x.png">', {});
check('lovable confirmed', lovable.some((h) => h.builder === 'Lovable' && h.confidence === 'confirmed'));
const v0 = detectBuilders('<meta name="generator" content="v0.app">', {});
check('v0 confirmed', v0.some((h) => h.builder === 'v0'));
const bolt = detectBuilders('<html></html>', { 'x-powered-by': 'Bolt.new' });
check('bolt via header', bolt.some((h) => h.builder === 'Bolt'));
const clean = detectBuilders('<html><body><h1>hand made</h1></body></html>', {});
check('clean page, no hits', clean.length === 0);
check('absence of builder markers does not claim hand-built', /does not establish/i.test(siteVerdict([])));

console.log('design heuristics');
const { findings } = analyzeHtml('<html><head><title>My Cool App</title></head><body class="flex bg-gradient-to-r from-violet-500 to-blue-500 rounded-2xl"><h1 class="font-bold">Unlock seamless synergy</h1></body></html>');
check('design findings found', findings.length > 0);
check('design score in range', scoreFindings(findings) >= 0 && scoreFindings(findings) <= 100);
const spacedHidden = analyzeHtml('<html><head><title>Example page title</title></head><body><h1 style="display: none">Hidden heading</h1></body></html>');
check('CSS hidden declarations with spaces are respected', spacedHidden.findings.some((finding) => finding.id === 'seo-h1'));
const metadata = analyzeHtml('<html><head><title>Example product and service page</title><meta name="description" content="A sufficiently descriptive page summary that explains the service and the main value for its intended visitors."><link rel="canonical" href="https://example.com/"><meta name="viewport" content="width=device-width, initial-scale=1"><script type="application/ld+json">{}</script></head><body><h1>Example product</h1><img src="/hero.jpg"></body></html>');
check('SEO and accessibility gaps are surfaced as evidence', ['ux-image-alt'].every((id) => metadata.findings.some((finding) => finding.id === id)));
check('SEO and AEO hygiene checks do not inflate the issue score', scoreFindings(metadata.findings) === 0);


console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
