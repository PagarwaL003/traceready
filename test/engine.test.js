import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze, traceIssue, classify, testResult, normalizeIssue, compareKeys, RULES,
} from '../src/trace/engine.js';
import { renderMatrixStorage, formatTimestamp, STANDARD_REFERENCES } from '../src/trace/report.js';
import { demoIssues, DEMO_RELEASE } from '../scripts/demo-data.js';

const byRule = (gaps, rule) => gaps.filter((g) => g.rule === rule).map((g) => g.issueKey);

test('demo release 2.1 is NOT READY with exactly the planted gaps', () => {
  const r = analyze(demoIssues(), { fixVersion: DEMO_RELEASE });
  assert.equal(r.summary.readiness, 'NOT_READY');
  assert.equal(r.summary.requirements, 4);
  assert.equal(r.summary.risks, 3);
  assert.deepEqual(byRule(r.gaps, RULES.TEST_FAILED), ['PUMP-1']);
  assert.deepEqual(byRule(r.gaps, RULES.REQ_NOT_VERIFIED), ['PUMP-4']);
  assert.deepEqual(byRule(r.gaps, RULES.RISK_MITIGATION_UNVERIFIED), ['PUMP-6']);
  assert.deepEqual(byRule(r.gaps, RULES.RISK_UNMITIGATED), ['PUMP-7']);
  assert.deepEqual(byRule(r.gaps, RULES.STALE_VERIFICATION), ['PUMP-3']);
  assert.deepEqual(byRule(r.gaps, RULES.UNTRACED_CHANGE), ['PUMP-12']);
  assert.equal(r.summary.blocking, 4);
  assert.equal(r.summary.warnings, 2);
  // blocking gaps are listed first
  assert.equal(r.gaps[0].severity, 'blocking');
  assert.equal(r.gaps.at(-1).severity, 'warning');
});

test('fixing the planted gaps turns the release READY', () => {
  const issues = demoIssues();
  const get = (k) => issues.find((i) => i.key === k);
  // T1 re-run and passes
  get('PUMP-13').labels = ['test-case'];
  get('PUMP-13').resolved = '2026-12-02T09:00:00.000Z';
  // new test for R4
  issues.push({
    key: 'PUMP-16', summary: 'TC-104 Verify bolus two-step confirmation', type: 'Task', status: 'Done',
    statusCategory: 'done', labels: ['test-case'], priority: 'Medium', fixVersions: [],
    updated: '2026-12-02T09:00:00.000Z', resolved: '2026-12-02T09:00:00.000Z',
    links: [{ key: 'PUMP-4', direction: 'outward', linkType: 'tests' }],
  });
  // H3 mitigated by R2 (low-battery alarm)
  get('PUMP-7').links.push({ key: 'PUMP-2', direction: 'outward', linkType: 'relates to' });

  const r = analyze(issues, { fixVersion: DEMO_RELEASE });
  assert.equal(r.summary.blocking, 0, JSON.stringify(r.gaps, null, 2));
  assert.equal(r.summary.readiness, 'READY');
  assert.equal(r.summary.verifiedRequirements, 4);
  assert.equal(r.summary.mitigatedRisks, 3);
});

test('classification by label and by issue type', () => {
  assert.equal(classify({ type: 'Requirement', labels: [] }), 'requirement');
  assert.equal(classify({ type: 'Task', labels: ['Hazard'] }), 'risk');
  assert.equal(classify({ type: 'Test Case', labels: [] }), 'test');
  assert.equal(classify({ type: 'Story', labels: ['frontend'] }), 'implementation');
});

test('test results', () => {
  assert.equal(testResult({ statusCategory: 'done', labels: [] }), 'passed');
  assert.equal(testResult({ statusCategory: 'done', labels: ['test-failed'] }), 'failed');
  assert.equal(testResult({ statusCategory: 'indeterminate', labels: [] }), 'not-run');
});

test('tests linked but not run block the requirement', () => {
  const issues = [
    { key: 'A-1', type: 'Task', labels: ['requirement'], statusCategory: 'new', links: [{ key: 'A-2' }, { key: 'A-3' }] },
    { key: 'A-2', type: 'Task', labels: ['test-case'], statusCategory: 'indeterminate', links: [] },
    { key: 'A-3', type: 'Story', labels: [], statusCategory: 'done', links: [] },
  ];
  const r = analyze(issues);
  assert.deepEqual(byRule(r.gaps, RULES.TEST_NOT_RUN), ['A-1']);
});

test('one-sided links still connect both issues', () => {
  const issues = [
    { key: 'A-1', type: 'Task', labels: ['requirement'], links: [] },
    { key: 'A-2', type: 'Task', labels: ['test-case'], statusCategory: 'done', links: [{ key: 'A-1' }] },
    { key: 'A-3', type: 'Story', labels: [], links: [{ key: 'A-1' }] },
  ];
  const r = analyze(issues);
  assert.equal(r.summary.readiness, 'READY');
});

test('empty project is NOT READY with a helpful note', () => {
  const r = analyze([]);
  assert.equal(r.summary.readiness, 'NOT_READY');
  assert.match(r.summary.note, /No requirements/);
});

test('traceIssue from a risk walks to requirements and tests', () => {
  const t = traceIssue(demoIssues(), 'PUMP-5'); // H1
  assert.equal(t.issue.role, 'risk');
  assert.equal(t.issue.high, true);
  assert.deepEqual(t.requirements.map((r) => r.requirement.key), ['PUMP-3', 'PUMP-4']);
  assert.ok(t.gaps.some((g) => g.rule === RULES.REQ_NOT_VERIFIED && g.issueKey === 'PUMP-4'));
  assert.equal(traceIssue(demoIssues(), 'NOPE-1'), null);
});

test('normalizeIssue maps Jira REST v3 fields', () => {
  const n = normalizeIssue({
    key: 'P-1',
    fields: {
      summary: 'S', issuetype: { name: 'Story' }, status: { name: 'Done', statusCategory: { key: 'done' } },
      labels: ['x'], priority: { name: 'High' }, fixVersions: [{ name: '1.0' }],
      updated: '2026-12-01T10:00:00.000+0000', resolutiondate: null,
      issuelinks: [
        { type: { inward: 'is tested by', outward: 'tests' }, outwardIssue: { key: 'P-2' } },
        { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'P-3' } },
      ],
    },
  });
  assert.equal(n.statusCategory, 'done');
  assert.deepEqual(n.fixVersions, ['1.0']);
  assert.deepEqual(n.links.map((l) => [l.key, l.linkType]), [['P-2', 'tests'], ['P-3', 'is blocked by']]);
});

test('normalizeIssue falls back to statuscategorychangedate when the workflow sets no resolution', () => {
  const raw = (cat, extra = {}) => ({
    key: 'P-1',
    fields: { status: { name: 'X', statusCategory: { key: cat } }, statuscategorychangedate: '2026-12-13T18:21:10.414+0530', resolutiondate: null, ...extra },
  });
  assert.equal(normalizeIssue(raw('done')).resolved, '2026-12-13T18:21:10.414+0530');
  assert.equal(normalizeIssue(raw('new')).resolved, null);
  assert.equal(normalizeIssue(raw('done', { resolutiondate: '2026-12-01T00:00:00.000+0000' })).resolved, '2026-12-01T00:00:00.000+0000');
});

test('stale verification is detected from real Jira timestamps without a resolution', () => {
  const mk = (key, labels, cat, updated, scd, links) => normalizeIssue({
    key,
    fields: {
      summary: key, labels, updated, statuscategorychangedate: scd, resolutiondate: null,
      status: { name: cat === 'done' ? 'Done' : 'To Do', statusCategory: { key: cat } },
      issuelinks: links.map((k) => ({ type: { inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: k } })),
    },
  });
  const issues = [
    mk('PUMP-3', ['requirement'], 'new', '2026-12-13T18:21:13.069+0530', '2026-12-13T18:20:42.820+0530', ['PUMP-10', 'PUMP-15']),
    mk('PUMP-10', [], 'done', '2026-12-13T18:21:08.000+0530', '2026-12-13T18:21:08.000+0530', ['PUMP-3']),
    mk('PUMP-15', ['test-case'], 'done', '2026-12-13T18:21:10.413+0530', '2026-12-13T18:21:10.414+0530', ['PUMP-3']),
  ];
  assert.deepEqual(byRule(analyze(issues).gaps, RULES.STALE_VERIFICATION), ['PUMP-3']);
});

test('compareKeys sorts numerically', () => {
  assert.deepEqual(['P-10', 'P-2', 'A-1'].sort(compareKeys), ['A-1', 'P-2', 'P-10']);
});

test('Confluence report escapes HTML and links issues', () => {
  const r = analyze(demoIssues(), { fixVersion: DEMO_RELEASE });
  r.matrix[0].requirement.summary = '<script>x</script> & co';
  const html = renderMatrixStorage(r, { projectKey: 'PUMP', baseUrl: 'https://example.atlassian.net', generatedAt: '2026-12-13T00:00:00Z' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('https://example.atlassian.net/browse/PUMP-1'));
  assert.ok(html.includes('NOT READY'));
});

test('Confluence report ends with the rule-to-clause reference table', () => {
  const r = analyze(demoIssues(), { fixVersion: DEMO_RELEASE });
  const html = renderMatrixStorage(r, { projectKey: 'PUMP', generatedAt: '2026-12-13T00:00:00Z' });
  const about = html.indexOf('<h2>About this report</h2>');
  assert.ok(about > html.indexOf('<h2>Risk control traceability</h2>'));
  assert.ok(html.includes('IEC 62304 §7.3.3 Document traceability'));
  assert.ok(html.includes('ISO 14971:2019 §7.2'));
  assert.equal((html.slice(about).match(/<tr>/g) || []).length, STANDARD_REFERENCES.length + 1);
});

test('report timestamp is human-readable UTC, with a safe fallback', () => {
  assert.equal(formatTimestamp('2026-12-13T13:08:39.582Z'), '13 Dec 2026, 13:08 UTC');
  assert.equal(formatTimestamp('2026-12-13T18:21:10.413+0530'), '13 Dec 2026, 12:51 UTC');
  assert.equal(formatTimestamp('not a date'), 'not a date');
  assert.equal(formatTimestamp(undefined), '');
  const r = analyze(demoIssues(), { fixVersion: DEMO_RELEASE });
  const html = renderMatrixStorage(r, { projectKey: 'PUMP', generatedAt: '2026-12-13T00:05:00Z' });
  assert.ok(html.includes('Generated by TraceReady on 13 Dec 2026, 00:05 UTC.'));
  assert.ok(!html.includes('2026-12-13T00:05:00Z'));
});
