import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Text, Strong, Lozenge, Link, SectionMessage, Spinner, Button,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const ROLE = { requirement: 'Requirement', risk: 'Risk / hazard', test: 'Test case', implementation: 'Implementation' };
const RESULT_LOZENGE = { passed: 'success', failed: 'removed', 'not-run': 'inprogress' };
const VERDICT_LOZENGE = { ok: 'success', warning: 'moved', gap: 'removed' };

const IssueLinks = ({ items }) =>
  items.length ? (
    <Inline space="space.075" shouldWrap>
      {items.map((i) => <Link key={i.key} href={`/browse/${i.key}`}>{i.key}</Link>)}
    </Inline>
  ) : <Text>none</Text>;

function RequirementChain({ row }) {
  return (
    <Stack space="space.050">
      {/* Key + verdict on one line, summary below: the panel is narrow and long summaries squeezed the lozenge. */}
      <Inline space="space.100" alignBlock="center">
        <Link href={`/browse/${row.requirement.key}`}>{row.requirement.key}</Link>
        <Lozenge appearance={VERDICT_LOZENGE[row.verdict]}>{row.verdict}</Lozenge>
      </Inline>
      <Text>{row.requirement.summary}</Text>
      <Inline space="space.100" alignBlock="center" shouldWrap><Strong>Controls risks:</Strong><IssueLinks items={row.risks} /></Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap><Strong>Implemented by:</Strong><IssueLinks items={row.implementation} /></Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Strong>Verified by:</Strong>
        {row.tests.length
          ? row.tests.map((t) => <Lozenge key={t.key} appearance={RESULT_LOZENGE[t.result]}>{`${t.key} ${t.result}`}</Lozenge>)
          : <Text>none</Text>}
      </Inline>
    </Stack>
  );
}

const App = () => {
  const [data, setData] = useState(null);
  const load = () => {
    setData(null);
    invoke('getIssueTrace').then(setData);
  };
  useEffect(load, []);

  if (!data) return <Spinner label="Tracing" />;
  if (data.error) return <SectionMessage appearance="error"><Text>{data.error}</Text></SectionMessage>;

  const blocking = data.gaps.filter((g) => g.severity === 'blocking');
  const warnings = data.gaps.filter((g) => g.severity === 'warning');

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge isBold>{ROLE[data.issue.role]}</Lozenge>
          {data.issue.result && <Lozenge appearance={RESULT_LOZENGE[data.issue.result]}>{data.issue.result}</Lozenge>}
          {data.issue.high && <Lozenge appearance="removed">high severity</Lozenge>}
        </Inline>
        <Button appearance="subtle" onClick={load}>Refresh</Button>
      </Inline>

      {data.requirements.length === 0 && data.issue.role !== 'requirement' && (
        <Text>This issue is not linked to any requirement.</Text>
      )}
      {data.requirements.map((row) => <RequirementChain key={row.requirement.key} row={row} />)}

      {blocking.length > 0 && (
        <SectionMessage appearance="error" title={`${blocking.length} blocking gap(s)`}>
          {blocking.map((g, i) => <Text key={i}>{`${g.message} ${g.fix}`}</Text>)}
        </SectionMessage>
      )}
      {warnings.length > 0 && (
        <SectionMessage appearance="warning" title={`${warnings.length} warning(s)`}>
          {warnings.map((g, i) => <Text key={i}>{`${g.message} ${g.fix}`}</Text>)}
        </SectionMessage>
      )}
      {data.gaps.length === 0 && (
        <SectionMessage appearance="success"><Text>Fully traced.</Text></SectionMessage>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
