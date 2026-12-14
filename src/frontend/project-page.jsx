import React, { useEffect, useState, useCallback, useRef } from 'react';
import ForgeReconciler, {
  Box, Stack, Inline, Heading, Text, Strong, Lozenge, Badge, Button, Select, Textfield, Label,
  SectionMessage, Spinner, ProgressBar, DynamicTable, Tabs, TabList, Tab, TabPanel, Link,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const ALL = '__all__';
const RESULT_LOZENGE = { passed: 'success', failed: 'removed', 'not-run': 'inprogress' };
const VERDICT_LOZENGE = { ok: 'success', warning: 'moved', gap: 'removed' };

const keys = (items) => (items.length ? items.map((i) => i.key).join(', ') : '—');

function Metric({ label, value, total }) {
  const ratio = total ? value / total : 0;
  return (
    <Stack space="space.050">
      <Text>{label}: <Strong>{`${value} / ${total}`}</Strong></Text>
      <ProgressBar value={ratio} appearance={ratio === 1 ? 'success' : 'default'} />
    </Stack>
  );
}

function GapsTable({ gaps, empty }) {
  if (empty) return <SectionMessage appearance="information"><Text>Nothing to check yet: no requirements or risks in scope.</Text></SectionMessage>;
  if (!gaps.length) return <SectionMessage appearance="success"><Text>No traceability gaps. Nice work.</Text></SectionMessage>;
  return (
    <DynamicTable
      head={{ cells: [
        { key: 'sev', content: 'Severity' },
        { key: 'issue', content: 'Issue' },
        { key: 'finding', content: 'Finding' },
        { key: 'fix', content: 'Recommended fix' },
      ] }}
      rows={gaps.map((g, i) => ({
        key: `${g.rule}-${g.issueKey}-${i}`,
        cells: [
          { key: 'sev', content: <Lozenge appearance={g.severity === 'blocking' ? 'removed' : 'moved'}>{g.severity}</Lozenge> },
          { key: 'issue', content: <Link href={`/browse/${g.issueKey}`}>{g.issueKey}</Link> },
          { key: 'finding', content: g.message },
          { key: 'fix', content: g.fix },
        ],
      }))}
    />
  );
}

function MatrixTable({ matrix }) {
  return (
    <DynamicTable
      head={{ cells: [
        { key: 'req', content: 'Requirement' },
        { key: 'impl', content: 'Implementation' },
        { key: 'tests', content: 'Verification' },
        { key: 'risks', content: 'Risks controlled' },
        { key: 'status', content: 'Status' },
      ] }}
      rows={matrix.map((r) => ({
        key: r.requirement.key,
        cells: [
          { key: 'req', content: <Text><Link href={`/browse/${r.requirement.key}`}>{r.requirement.key}</Link> {r.requirement.summary}</Text> },
          { key: 'impl', content: keys(r.implementation) },
          { key: 'tests', content: r.tests.length ? (
            <Inline space="space.050" shouldWrap>
              {r.tests.map((t) => <Lozenge key={t.key} appearance={RESULT_LOZENGE[t.result]}>{`${t.key} ${t.result}`}</Lozenge>)}
            </Inline>
          ) : '—' },
          { key: 'risks', content: keys(r.risks) },
          { key: 'status', content: <Lozenge appearance={VERDICT_LOZENGE[r.verdict]}>{r.verdict}</Lozenge> },
        ],
      }))}
    />
  );
}

function RisksTable({ risks }) {
  return (
    <DynamicTable
      head={{ cells: [
        { key: 'risk', content: 'Risk / hazard' },
        { key: 'sev', content: 'Severity' },
        { key: 'mit', content: 'Mitigating requirements' },
        { key: 'status', content: 'Status' },
      ] }}
      rows={risks.map((r) => ({
        key: r.key,
        cells: [
          { key: 'risk', content: <Text><Link href={`/browse/${r.key}`}>{r.key}</Link> {r.summary}</Text> },
          { key: 'sev', content: r.high ? <Lozenge appearance="removed">high</Lozenge> : <Lozenge>normal</Lozenge> },
          { key: 'mit', content: keys(r.mitigations) },
          { key: 'status', content: <Lozenge appearance={VERDICT_LOZENGE[r.verdict]}>{r.verdict}</Lozenge> },
        ],
      }))}
    />
  );
}

function PublishPanel({ fixVersion }) {
  const [spaceKey, setSpaceKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const publish = async () => {
    setBusy(true);
    setResult(null);
    setResult(await invoke('publish', { fixVersion, spaceKey: spaceKey.trim() }));
    setBusy(false);
  };

  return (
    <Stack space="space.100">
      <Label labelFor="space-key">Confluence space key</Label>
      <Inline space="space.100" alignBlock="end">
        <Textfield id="space-key" name="space-key" placeholder="e.g. QA" value={spaceKey}
          onChange={(e) => setSpaceKey(e.target.value)} />
        <Button appearance="primary" isDisabled={!spaceKey.trim() || busy} onClick={publish}>
          {busy ? 'Publishing…' : 'Publish audit evidence'}
        </Button>
      </Inline>
      {result && result.error && <SectionMessage appearance="error"><Text>{result.error}</Text></SectionMessage>}
      {result && result.page && (
        <SectionMessage appearance="success">
          <Text>
            {result.page.created ? 'Created' : `Updated (version ${result.page.version})`}{' '}
            {result.page.url ? <Link href={result.page.url} openNewTab>{result.page.title}</Link> : result.page.title}
          </Text>
        </SectionMessage>
      )}
    </Stack>
  );
}

const App = () => {
  const [versions, setVersions] = useState(null);
  const [fixVersion, setFixVersion] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  useEffect(() => {
    invoke('getVersions').then((v) => {
      const list = Array.isArray(v) ? v : [];
      const firstUnreleased = list.find((x) => !x.released);
      // Pick the release before publishing the list, so the first check already uses it.
      setFixVersion(firstUnreleased ? firstUnreleased.name : null);
      setVersions(list);
    });
  }, []);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    const result = await invoke('getReadiness', { fixVersion });
    if (request !== latest.current) return; // a newer check has started; ignore this stale answer
    setData(result);
    setLoading(false);
  }, [fixVersion]);

  useEffect(() => {
    if (versions !== null) load();
  }, [versions, fixVersion, load]);

  const options = [{ label: 'All issues', value: ALL }].concat(
    (versions || []).map((v) => ({ label: v.released ? `${v.name} (released)` : v.name, value: v.name })),
  );
  const selected = options.find((o) => o.value === (fixVersion || ALL));

  if (versions === null) return <Spinner label="Loading releases" />;

  return (
    <Stack space="space.200">
      <Inline space="space.200" alignBlock="end" spread="space-between">
        <Box xcss={{ width: '280px' }}>
          <Label labelFor="release">Release</Label>
          <Select inputId="release" options={options} value={selected}
            onChange={(o) => setFixVersion(o.value === ALL ? null : o.value)} />
        </Box>
        <Button onClick={load} isDisabled={loading}>Re-check</Button>
      </Inline>

      {loading && <Spinner label="Tracing issues" />}
      {!loading && data && data.error && (
        <SectionMessage appearance="error"><Text>{data.error}</Text></SectionMessage>
      )}
      {!loading && data && !data.error && (
        <Stack space="space.200">
          <Inline space="space.150" alignBlock="center">
            <Heading as="h2">{data.summary.readiness === 'READY' ? 'Ready to ship' : 'Not ready to ship'}</Heading>
            <Lozenge appearance={data.summary.readiness === 'READY' ? 'success' : 'removed'} isBold>
              {data.summary.readiness === 'READY' ? 'READY' : 'NOT READY'}
            </Lozenge>
            <Badge appearance={data.summary.score === 100 ? 'added' : 'default'}>{`${data.summary.score}%`}</Badge>
          </Inline>
          <Text>
            {`${data.summary.blocking} blocking gap(s), ${data.summary.warnings} warning(s) · release ${data.scope.fixVersion || 'all issues'} · checked ${new Date(data.generatedAt).toLocaleString()}`}
          </Text>
          {data.summary.note && <SectionMessage appearance="information"><Text>{data.summary.note}</Text></SectionMessage>}
          {data.truncatedNote && <SectionMessage appearance="warning"><Text>{data.truncatedNote}</Text></SectionMessage>}

          <Inline space="space.400" shouldWrap>
            <Box xcss={{ width: '220px' }}><Metric label="Implemented" value={data.summary.implementedRequirements} total={data.summary.requirements} /></Box>
            <Box xcss={{ width: '220px' }}><Metric label="Verified" value={data.summary.verifiedRequirements} total={data.summary.requirements} /></Box>
            <Box xcss={{ width: '220px' }}><Metric label="Risks controlled" value={data.summary.mitigatedRisks} total={data.summary.risks} /></Box>
          </Inline>

          <Tabs id="traceready-tabs">
            <TabList>
              <Tab>{`Gaps (${data.gaps.length})`}</Tab>
              <Tab>{`Requirements (${data.matrix.length})`}</Tab>
              <Tab>{`Risks (${data.risks.length})`}</Tab>
              <Tab>Audit evidence</Tab>
            </TabList>
            <TabPanel><Box padding="space.100"><GapsTable gaps={data.gaps} empty={data.summary.requirements + data.summary.risks === 0} /></Box></TabPanel>
            <TabPanel><Box padding="space.100"><MatrixTable matrix={data.matrix} /></Box></TabPanel>
            <TabPanel><Box padding="space.100"><RisksTable risks={data.risks} /></Box></TabPanel>
            <TabPanel><Box padding="space.100"><PublishPanel fixVersion={data.scope.fixVersion} /></Box></TabPanel>
          </Tabs>
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
