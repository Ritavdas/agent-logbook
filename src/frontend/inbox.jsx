import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const card = xcss({
  padding: 'space.150',
  borderColor: 'color.border.warning',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius',
  backgroundColor: 'color.background.warning.subtler',
});
const grow = xcss({ flexGrow: 1 });

const KIND = {
  decision: { label: 'Decision', appearance: 'inprogress' },
  progress: { label: 'Progress', appearance: 'default' },
  blocker: { label: 'Blocker', appearance: 'removed' },
  question: { label: 'Question', appearance: 'moved' },
  handoff: { label: 'Handoff', appearance: 'success' },
  note: { label: 'Human note', appearance: 'new' },
};

function when(ms) {
  const mins = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return new Date(ms).toLocaleDateString();
}

function Question({ entry, onAnswer, busy }) {
  const [draft, setDraft] = useState('');
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.075" alignBlock="center" shouldWrap>
          <Link href={`/browse/${entry.issueKey}`}>{entry.issueKey}</Link>
          <Text color="color.text.subtle">{entry.issueSummary}</Text>
          <Text size="small" color="color.text.subtlest">
            {entry.agentName} · waiting {when(entry.createdAt)}
          </Text>
        </Inline>
        <Text>
          <Strong>{entry.title}</Strong>
        </Text>
        {entry.body ? <Text>{entry.body}</Text> : null}
        {entry.options?.length ? (
          <Inline space="space.100" shouldWrap>
            {entry.options.map((opt) => (
              <Button key={opt} isDisabled={busy} onClick={() => onAnswer(entry.id, opt)}>
                {opt}
              </Button>
            ))}
          </Inline>
        ) : null}
        <Inline space="space.100" alignBlock="center">
          <Box xcss={grow}>
            <Textfield placeholder="Or type an answer" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </Box>
          <Button appearance="primary" isDisabled={busy || !draft.trim()} onClick={() => onAnswer(entry.id, draft.trim())}>
            Answer
          </Button>
        </Inline>
      </Stack>
    </Box>
  );
}

const head = {
  cells: [
    { key: 'when', content: 'When', width: 12 },
    { key: 'issue', content: 'Issue', width: 22 },
    { key: 'kind', content: 'Type', width: 12 },
    { key: 'what', content: 'What happened', width: 40 },
    { key: 'who', content: 'By', width: 14 },
  ],
};

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await invoke('inbox:load');
    if (res.ok) {
      setData(res.data);
      setError(null);
    } else setError(res.error);
  };

  useEffect(() => {
    load();
  }, []);

  const answer = async (id, text) => {
    setBusy(true);
    const res = await invoke('inbox:answer', { id, answer: text });
    await load();
    if (!res.ok) setError(res.error);
    setBusy(false);
  };

  if (error && !data) {
    return (
      <SectionMessage appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!data) return <Spinner label="Loading agent inbox" />;

  const rows = data.recent.map((e) => ({
    key: String(e.id),
    cells: [
      { key: 'when', content: when(e.createdAt) },
      { key: 'issue', content: <Link href={`/browse/${e.issueKey}`}>{e.issueKey}</Link> },
      {
        key: 'kind',
        content: (
          <Inline space="space.050">
            <Lozenge appearance={KIND[e.kind]?.appearance}>{KIND[e.kind]?.label || e.kind}</Lozenge>
            {e.status === 'flagged' ? <Lozenge appearance="removed">Flagged</Lozenge> : null}
          </Inline>
        ),
      },
      { key: 'what', content: e.title },
      { key: 'who', content: e.authorType === 'human' ? 'Human' : e.agentName },
    ],
  }));

  return (
    <Stack space="space.300">
      {error ? (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Heading size="medium">Waiting on humans</Heading>
          <Badge appearance={data.open.length ? 'important' : 'default'}>{data.open.length}</Badge>
        </Inline>
        <Button appearance="subtle" isDisabled={busy} onClick={load}>
          Refresh
        </Button>
      </Inline>
      {data.open.length ? (
        <Stack space="space.150">
          {data.open
            .slice()
            .reverse()
            .map((q) => (
              <Question key={q.id} entry={q} busy={busy} onAnswer={answer} />
            ))}
        </Stack>
      ) : (
        <EmptyState header="No agent is waiting on you" description="When a coding agent asks a question in this project, it shows up here." />
      )}

      <Heading size="medium">Recent agent activity in {data.projectName || data.projectKey}</Heading>
      <DynamicTable head={head} rows={rows} rowsPerPage={15} emptyView="No agent activity yet." />
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
