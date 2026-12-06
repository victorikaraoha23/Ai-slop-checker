type RobotsRule = { allow: boolean; pattern: string; order: number };
type RobotsGroup = { agents: string[]; rules: RobotsRule[] };

/** Bounded wildcard matcher; avoids regex backtracking on untrusted robots.txt rules. */
function robotsWildcardMatch(pattern: string, value: string, endAnchored: boolean): boolean {
  let patternIndex = 0;
  let valueIndex = 0;
  let lastStar = -1;
  let lastStarValueIndex = -1;

  while (valueIndex < value.length) {
    if (patternIndex === pattern.length && !endAnchored) return true;
    if (patternIndex < pattern.length && pattern[patternIndex] === value[valueIndex]) {
      patternIndex++;
      valueIndex++;
    } else if (patternIndex < pattern.length && pattern[patternIndex] === '*') {
      lastStar = patternIndex++;
      lastStarValueIndex = valueIndex;
    } else if (lastStar !== -1) {
      patternIndex = lastStar + 1;
      valueIndex = ++lastStarValueIndex;
    } else {
      return false;
    }
  }

  while (patternIndex < pattern.length && pattern[patternIndex] === '*') patternIndex++;
  return patternIndex === pattern.length;
}

export function allowedByRobots(robots: string, pathname: string): boolean {
  const groups: RobotsGroup[] = [];
  let group: RobotsGroup | null = null;
  let sawRule = false;
  let order = 0;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === 'user-agent') {
      if (!group || sawRule) {
        group = { agents: [], rules: [] };
        groups.push(group);
        sawRule = false;
      }
      group.agents.push(value.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && group && value) {
      if (group.rules.length < 1000 && value.length <= 2048) group.rules.push({ allow: key === 'allow', pattern: value, order: order++ });
      sawRule = true;
    }
  }

  const specific = groups.filter(g => g.agents.some(agent => agent !== '*' && 'slopcheck'.includes(agent)));
  const selected = specific.length
    ? specific.filter(g => g.agents.some(agent => agent !== '*' && 'slopcheck'.includes(agent)))
    : groups.filter(g => g.agents.includes('*'));
  const rules = selected.flatMap(g => g.rules);
  const matching = rules.filter(rule => {
    const endAnchored = rule.pattern.endsWith('$');
    const rawPattern = endAnchored ? rule.pattern.slice(0, -1) : rule.pattern;
    if (rawPattern.length > 2048 || pathname.length > 8192) return false;
    return robotsWildcardMatch(rawPattern, pathname, endAnchored);
  });
  matching.sort((a, b) => b.pattern.replace(/[\*$]/g, '').length - a.pattern.replace(/[\*$]/g, '').length ||
    Number(b.allow) - Number(a.allow) || a.order - b.order);
  return matching.length === 0 || matching[0].allow;
}


/** Normalize URL.hostname values so bracketed IPv6 literals compare consistently. */
export function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

export function isAllowedBrowserRequest(rawUrl: string, method: string, host: string, robotsTxt: string): boolean {
  let target: URL;
  try { target = new URL(rawUrl); } catch { return false; }
  if (['data:', 'blob:', 'about:'].includes(target.protocol)) return true;
  const standardPort = !target.port || target.port === (target.protocol === 'https:' ? '443' : '80');
  return !target.username && !target.password &&
    normalizeHostname(target.hostname) === normalizeHostname(host) &&
    standardPort && (method === 'GET' || method === 'HEAD') &&
    (target.protocol === 'http:' || target.protocol === 'https:') &&
    allowedByRobots(robotsTxt, target.pathname + target.search);
}
