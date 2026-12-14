/**
 * TraceReady rules engine.
 *
 * Pure and deterministic: no network, no Forge imports. It turns a list of
 * normalised Jira issues into a traceability matrix, a list of gaps and a
 * release-readiness verdict. The AI layer (Rovo) only *explains* these results;
 * it never decides readiness.
 */

export const DEFAULT_CONFIG = {
  roles: {
    requirement: { types: ['requirement'], labels: ['requirement'] },
    risk: { types: ['risk', 'hazard'], labels: ['risk', 'hazard'] },
    test: { types: ['test', 'test case'], labels: ['test-case', 'verification'] },
  },
  failedTestLabels: ['test-failed'],
  highSeverityLabels: ['severity-high', 'severity-critical'],
  highSeverityPriorities: ['highest', 'high'],
};

export const RULES = {
  REQ_NOT_IMPLEMENTED: 'REQ_NOT_IMPLEMENTED',
  REQ_NOT_VERIFIED: 'REQ_NOT_VERIFIED',
  TEST_FAILED: 'TEST_FAILED',
  TEST_NOT_RUN: 'TEST_NOT_RUN',
  STALE_VERIFICATION: 'STALE_VERIFICATION',
  RISK_UNMITIGATED: 'RISK_UNMITIGATED',
  RISK_MITIGATION_UNVERIFIED: 'RISK_MITIGATION_UNVERIFIED',
  UNTRACED_CHANGE: 'UNTRACED_CHANGE',
};

const lower = (s) => (s == null ? '' : String(s).toLowerCase());

/** Convert a raw Jira REST issue (v3 search result) into the engine's shape. */
export function normalizeIssue(raw) {
  const f = raw.fields || {};
  const links = (f.issuelinks || [])
    .map((l) => {
      const other = l.outwardIssue || l.inwardIssue;
      if (!other) return null;
      return {
        key: other.key,
        direction: l.outwardIssue ? 'outward' : 'inward',
        linkType: l.type ? (l.outwardIssue ? l.type.outward : l.type.inward) : 'relates to',
      };
    })
    .filter(Boolean);

  const statusCategory = f.status && f.status.statusCategory ? f.status.statusCategory.key : '';
  return {
    key: raw.key,
    summary: f.summary || '',
    type: f.issuetype ? f.issuetype.name : '',
    status: f.status ? f.status.name : '',
    statusCategory,
    labels: f.labels || [],
    priority: f.priority ? f.priority.name : '',
    fixVersions: (f.fixVersions || []).map((v) => v.name),
    updated: f.updated || null,
    // Many workflows never set a resolution. Then "entered Done" is the best evidence of when it finished.
    resolved: f.resolutiondate || (statusCategory === 'done' ? f.statuscategorychangedate || null : null),
    links,
  };
}

/** Decide which traceability role an issue plays. */
export function classify(issue, config = DEFAULT_CONFIG) {
  const type = lower(issue.type);
  const labels = (issue.labels || []).map(lower);
  for (const role of ['requirement', 'risk', 'test']) {
    const rule = config.roles[role];
    if (rule.types.includes(type)) return role;
    if (rule.labels.some((l) => labels.includes(l))) return role;
  }
  return 'implementation';
}

/** passed | failed | not-run */
export function testResult(issue, config = DEFAULT_CONFIG) {
  const labels = (issue.labels || []).map(lower);
  if (config.failedTestLabels.some((l) => labels.includes(l))) return 'failed';
  if (issue.statusCategory === 'done') return 'passed';
  return 'not-run';
}

export function isHighSeverity(issue, config = DEFAULT_CONFIG) {
  const labels = (issue.labels || []).map(lower);
  if (config.highSeverityLabels.some((l) => labels.includes(l))) return true;
  return config.highSeverityPriorities.includes(lower(issue.priority));
}

/**
 * Build an undirected graph. Jira returns a link on both ends, but if only one
 * end is in our data set we still record the edge from the known side.
 */
export function buildGraph(issues, config = DEFAULT_CONFIG) {
  const nodes = new Map();
  for (const issue of issues) {
    nodes.set(issue.key, { ...issue, role: classify(issue, config), neighbors: new Set() });
  }
  for (const node of nodes.values()) {
    for (const link of node.links || []) {
      if (link.key === node.key) continue;
      node.neighbors.add(link.key);
      const other = nodes.get(link.key);
      if (other) other.neighbors.add(node.key);
    }
  }
  return nodes;
}

function neighborsByRole(node, nodes, role) {
  const out = [];
  for (const key of node.neighbors) {
    const n = nodes.get(key);
    if (n && n.role === role) out.push(n);
  }
  return out.sort((a, b) => compareKeys(a.key, b.key));
}

/** Sort PROJ-2 before PROJ-10. */
export function compareKeys(a, b) {
  const [pa, na] = splitKey(a);
  const [pb, nb] = splitKey(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return na - nb;
}
function splitKey(k) {
  const i = String(k).lastIndexOf('-');
  return i < 0 ? [k, 0] : [k.slice(0, i), Number(k.slice(i + 1)) || 0];
}

const brief = (n) => ({ key: n.key, summary: n.summary, status: n.status });
const inVersion = (n, fixVersion) => !fixVersion || (n.fixVersions || []).includes(fixVersion);
const time = (iso) => (iso ? Date.parse(iso) : NaN);

/** Evaluate one requirement; returns its matrix row and its gaps. */
function evaluateRequirement(req, nodes, config) {
  const impl = neighborsByRole(req, nodes, 'implementation');
  const tests = neighborsByRole(req, nodes, 'test').map((t) => ({
    ...brief(t),
    result: testResult(t, config),
    resolved: t.resolved,
  }));
  const risks = neighborsByRole(req, nodes, 'risk').map(brief);
  const gaps = [];
  const gap = (rule, severity, message, fix) =>
    gaps.push({ rule, severity, issueKey: req.key, summary: req.summary, message, fix });

  if (impl.length === 0) {
    gap(RULES.REQ_NOT_IMPLEMENTED, 'blocking', `${req.key} has no linked implementation work.`,
      'Link the story, task or bug that implements this requirement.');
  }

  const passed = tests.filter((t) => t.result === 'passed');
  const failed = tests.filter((t) => t.result === 'failed');
  if (tests.length === 0) {
    gap(RULES.REQ_NOT_VERIFIED, 'blocking', `${req.key} has no linked verification test.`,
      'Create a test case and link it to this requirement.');
  } else if (failed.length > 0) {
    gap(RULES.TEST_FAILED, 'blocking',
      `${req.key} has failing verification: ${failed.map((t) => t.key).join(', ')}.`,
      'Fix the defect, re-run the test and remove the test-failed label.');
  } else if (passed.length === 0) {
    gap(RULES.TEST_NOT_RUN, 'blocking',
      `${req.key} has tests that have not passed yet: ${tests.map((t) => t.key).join(', ')}.`,
      'Execute the linked tests and move them to Done when they pass.');
  }

  if (passed.length > 0 && failed.length === 0) {
    const passTimes = passed.map((t) => time(t.resolved)).filter((n) => !Number.isNaN(n));
    const lastPass = passTimes.length ? Math.max(...passTimes) : NaN;
    const reqUpdated = time(req.updated);
    if (!Number.isNaN(lastPass) && !Number.isNaN(reqUpdated) && reqUpdated > lastPass) {
      gap(RULES.STALE_VERIFICATION, 'warning',
        `${req.key} was changed after its last passing test.`,
        'Review the change and re-run the linked tests to re-verify.');
    }
  }

  const verified = tests.length > 0 && failed.length === 0 && passed.length > 0;
  return {
    row: {
      requirement: brief(req),
      implementation: impl.map(brief),
      tests: tests.map(({ resolved, ...t }) => t),
      risks,
      implemented: impl.length > 0,
      verified,
      verdict: gaps.some((g) => g.severity === 'blocking') ? 'gap' : gaps.length ? 'warning' : 'ok',
    },
    gaps,
  };
}

/**
 * Analyse a project (optionally scoped to one fixVersion).
 * @param {Array} issues normalised issues
 * @param {{fixVersion?: string, config?: object}} opts
 */
export function analyze(issues, opts = {}) {
  const config = opts.config || DEFAULT_CONFIG;
  const fixVersion = opts.fixVersion || null;
  const nodes = buildGraph(issues, config);
  const all = [...nodes.values()].sort((a, b) => compareKeys(a.key, b.key));

  const requirements = all.filter((n) => n.role === 'requirement' && inVersion(n, fixVersion));
  const implementation = all.filter((n) => n.role === 'implementation' && inVersion(n, fixVersion));
  const tests = all.filter((n) => n.role === 'test');
  const reqKeysInScope = new Set(requirements.map((r) => r.key));
  // Risks are project-wide; with a release filter keep the ones that touch the
  // release or are not mitigated by anything (they block every release).
  const risks = all.filter((n) => {
    if (n.role !== 'risk') return false;
    if (!fixVersion) return true;
    const reqs = neighborsByRole(n, nodes, 'requirement');
    return reqs.length === 0 || reqs.some((r) => reqKeysInScope.has(r.key)) || inVersion(n, fixVersion);
  });

  const matrix = [];
  const gaps = [];
  const verifiedReqs = new Set();
  for (const req of requirements) {
    const { row, gaps: g } = evaluateRequirement(req, nodes, config);
    matrix.push(row);
    gaps.push(...g);
    if (row.implemented && row.verified) verifiedReqs.add(req.key);
  }

  const riskRows = [];
  for (const risk of risks) {
    const high = isHighSeverity(risk, config);
    const mitigations = neighborsByRole(risk, nodes, 'requirement');
    const severity = high ? 'blocking' : 'warning';
    let verdict = 'ok';
    if (mitigations.length === 0) {
      verdict = 'gap';
      gaps.push({
        rule: RULES.RISK_UNMITIGATED, severity, issueKey: risk.key, summary: risk.summary,
        message: `${high ? 'High-severity risk' : 'Risk'} ${risk.key} has no mitigating requirement.`,
        fix: 'Write a requirement that controls this risk and link it.',
      });
    } else {
      // A mitigation counts only if it is fully verified. Requirements outside the
      // release scope are evaluated on the fly so the check is still meaningful.
      const anyVerified = mitigations.some((m) => {
        if (verifiedReqs.has(m.key)) return true;
        const { row } = evaluateRequirement(m, nodes, config);
        return row.implemented && row.verified;
      });
      if (!anyVerified) {
        verdict = 'gap';
        gaps.push({
          rule: RULES.RISK_MITIGATION_UNVERIFIED, severity, issueKey: risk.key, summary: risk.summary,
          message: `${high ? 'High-severity risk' : 'Risk'} ${risk.key} has no verified mitigation (${mitigations.map((m) => m.key).join(', ')}).`,
          fix: 'Implement and verify at least one mitigating requirement.',
        });
      }
    }
    riskRows.push({ ...brief(risk), high, mitigations: mitigations.map(brief), verdict });
  }

  for (const item of implementation) {
    if (neighborsByRole(item, nodes, 'requirement').length === 0) {
      gaps.push({
        rule: RULES.UNTRACED_CHANGE, severity: 'warning', issueKey: item.key, summary: item.summary,
        message: `${item.key} is in scope but traces to no requirement.`,
        fix: 'Link it to the requirement it implements, or confirm it needs none.',
      });
    }
  }

  const blocking = gaps.filter((g) => g.severity === 'blocking').length;
  const warnings = gaps.length - blocking;
  const okReqs = matrix.filter((r) => r.verdict !== 'gap').length;
  const okRisks = riskRows.filter((r) => r.verdict === 'ok').length;
  const denom = matrix.length + riskRows.length;

  gaps.sort((a, b) =>
    (a.severity === b.severity ? 0 : a.severity === 'blocking' ? -1 : 1) || compareKeys(a.issueKey, b.issueKey));

  return {
    scope: { fixVersion },
    summary: {
      readiness: blocking === 0 && matrix.length > 0 ? 'READY' : 'NOT_READY',
      score: denom === 0 ? 0 : Math.round(((okReqs + okRisks) / denom) * 100),
      requirements: matrix.length,
      implementedRequirements: matrix.filter((r) => r.implemented).length,
      verifiedRequirements: matrix.filter((r) => r.verified).length,
      risks: riskRows.length,
      mitigatedRisks: okRisks,
      tests: tests.length,
      implementationItems: implementation.length,
      blocking,
      warnings,
      note: matrix.length === 0
        ? 'No requirements found in scope. Label issues "requirement" (or use a Requirement issue type).'
        : undefined,
    },
    matrix,
    risks: riskRows,
    gaps,
  };
}

/** Trace one issue up and down the chain. */
export function traceIssue(issues, issueKey, opts = {}) {
  const config = opts.config || DEFAULT_CONFIG;
  const nodes = buildGraph(issues, config);
  const node = nodes.get(issueKey);
  if (!node) return null;

  const result = { issue: { ...brief(node), role: node.role }, gaps: [] };
  const reqs = node.role === 'requirement' ? [node] : neighborsByRole(node, nodes, 'requirement');
  result.requirements = reqs.map((r) => {
    const { row, gaps } = evaluateRequirement(r, nodes, config);
    result.gaps.push(...gaps);
    return row;
  });
  if (node.role === 'test') result.issue.result = testResult(node, config);
  if (node.role === 'risk') result.issue.high = isHighSeverity(node, config);
  if (node.role === 'implementation' && reqs.length === 0) {
    result.gaps.push({
      rule: RULES.UNTRACED_CHANGE, severity: 'warning', issueKey: node.key, summary: node.summary,
      message: `${node.key} traces to no requirement.`,
      fix: 'Link it to the requirement it implements, or confirm it needs none.',
    });
  }
  if (node.role === 'risk' && reqs.length === 0) {
    const high = isHighSeverity(node, config);
    result.gaps.push({
      rule: RULES.RISK_UNMITIGATED, severity: high ? 'blocking' : 'warning', issueKey: node.key,
      summary: node.summary, message: `Risk ${node.key} has no mitigating requirement.`,
      fix: 'Write a requirement that controls this risk and link it.',
    });
  }
  return result;
}
