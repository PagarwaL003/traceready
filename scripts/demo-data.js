/**
 * Synthetic demo data: firmware for an infusion pump (a Class II medical device).
 * Used by the unit tests and by scripts/seed-demo.js to populate a Jira project.
 *
 * Planted problems in release 2.1 (what the demo video shows):
 *   - R1 occlusion stop: its test T1 FAILED                    -> TEST_FAILED (blocking)
 *   - H2 occlusion risk: only mitigation R1 is not verified     -> RISK_MITIGATION_UNVERIFIED (blocking)
 *   - R4 bolus confirmation: no test at all                     -> REQ_NOT_VERIFIED (blocking)
 *   - H3 power-loss risk: no mitigating requirement             -> RISK_UNMITIGATED (blocking)
 *   - R3 hard limits: edited after its test passed (seed order) -> STALE_VERIFICATION (warning)
 *   - S5 logging refactor: no requirement                       -> UNTRACED_CHANGE (warning)
 */

export const DEMO_RELEASE = '2.1';

export const DEMO_ITEMS = [
  { ref: 'R1', role: 'requirement', summary: 'Pump shall stop infusion within 2 s of detecting a downstream occlusion', fixVersion: '2.1' },
  { ref: 'R2', role: 'requirement', summary: 'Pump shall sound an alarm of at least 65 dB(A) when battery is below 10%', fixVersion: '2.1' },
  { ref: 'R3', role: 'requirement', summary: 'Dose calculator shall reject doses above the drug-library hard limit', fixVersion: '2.1' },
  { ref: 'R4', role: 'requirement', summary: 'UI shall require two-step confirmation for every bolus dose', fixVersion: '2.1' },

  { ref: 'H1', role: 'risk', summary: 'Hazard: over-infusion caused by dose entry error', labels: ['severity-high'] },
  { ref: 'H2', role: 'risk', summary: 'Hazard: undetected occlusion delays critical therapy', labels: ['severity-high'] },
  { ref: 'H3', role: 'risk', summary: 'Hazard: unexpected power loss stops infusion without warning', labels: ['severity-high'] },

  { ref: 'S1', role: 'implementation', summary: 'Implement downstream pressure sensing and occlusion stop', fixVersion: '2.1', done: true },
  { ref: 'S2', role: 'implementation', summary: 'Low-battery alarm driver', fixVersion: '2.1', done: true },
  { ref: 'S3', role: 'implementation', summary: 'Drug-library hard-limit validation in dose calculator', fixVersion: '2.1', done: true },
  { ref: 'S4', role: 'implementation', summary: 'Bolus confirmation dialog', fixVersion: '2.1', done: true },
  { ref: 'S5', role: 'implementation', summary: 'Refactor event-logging module', fixVersion: '2.1', done: true },

  { ref: 'T1', role: 'test', summary: 'TC-101 Verify infusion stops < 2 s after simulated occlusion', done: true, labels: ['test-failed'] },
  { ref: 'T2', role: 'test', summary: 'TC-102 Verify low-battery alarm loudness at 1 m', done: true },
  { ref: 'T3', role: 'test', summary: 'TC-103 Verify hard-limit dose rejection for all library entries', done: true },
];

/** Undirected trace links between demo items. */
export const DEMO_LINKS = [
  ['R1', 'S1'], ['R1', 'T1'], ['R1', 'H2'],
  ['R2', 'S2'], ['R2', 'T2'],
  ['R3', 'S3'], ['R3', 'T3'], ['R3', 'H1'],
  ['R4', 'S4'], ['R4', 'H1'],
];

/** Items edited after their tests passed (seed script edits these last). */
export const DEMO_STALE = ['R3'];

const ROLE_LABEL = { requirement: 'requirement', risk: 'risk', test: 'test-case', implementation: null };

/** Labels the seed script should put on an item. */
export function labelsFor(item) {
  const labels = [...(item.labels || [])];
  const roleLabel = ROLE_LABEL[item.role];
  if (roleLabel) labels.unshift(roleLabel);
  return labels;
}

/**
 * Build engine-shaped (normalised) issues for tests, as if fetched from Jira.
 * Keys are PUMP-1.. in DEMO_ITEMS order.
 */
export function demoIssues({ project = 'PUMP', base = Date.parse('2026-12-01T09:00:00Z') } = {}) {
  const keyOf = Object.fromEntries(DEMO_ITEMS.map((it, i) => [it.ref, `${project}-${i + 1}`]));
  const iso = (offsetMin) => new Date(base + offsetMin * 60000).toISOString();
  return DEMO_ITEMS.map((item, i) => {
    const links = DEMO_LINKS.filter(([a, b]) => a === item.ref || b === item.ref).map(([a, b]) => ({
      key: keyOf[a === item.ref ? b : a],
      direction: a === item.ref ? 'outward' : 'inward',
      linkType: 'relates to',
    }));
    const stale = DEMO_STALE.includes(item.ref);
    return {
      key: keyOf[item.ref],
      summary: item.summary,
      type: 'Task',
      status: item.done ? 'Done' : 'To Do',
      statusCategory: item.done ? 'done' : 'new',
      labels: labelsFor(item),
      priority: 'Medium',
      fixVersions: item.fixVersion ? [item.fixVersion] : [],
      // Tests resolve at +60 min; stale requirements are edited at +120 min.
      updated: iso(stale ? 120 : i),
      resolved: item.done ? iso(60) : null,
      links,
    };
  });
}
