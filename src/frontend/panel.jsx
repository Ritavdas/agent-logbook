import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Code,
  EmptyState,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  Textfield,
  User,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const card = xcss({
  padding: 'space.150',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius',
});
const questionCard = xcss({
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

function Byline({ entry }) {
  return (
    <Inline space="space.075" alignBlock="center">
      <Lozenge appearance={KIND[entry.kind]?.appearance || 'default'}>{KIND[entry.kind]?.label || entry.kind}</Lozenge>
      {entry.authorType === 'human' && entry.accountId ? (
        <User accountId={entry.accountId} />
      ) : (
        <Text size="small">{entry.agentName || 'AI agent'}</Text>
      )}
      <Text size="small" color="color.text.subtlest">
        {when(entry.createdAt)} · #{entry.id}
      </Text>
    </Inline>
  );
}

function OpenQuestion({ entry, onAnswer, busy }) {
  const [draft, setDraft] = useState('');
  return (
    <Box xcss={questionCard}>
      <Stack space="space.100">
        <Byline entry={entry} />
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

function TimelineEntry({ entry, onReview, busy }) {
  const [flagging, setFlagging] = useState(false);
  const [reason, setReason] = useState('');
  const reviewable = ['decision', 'progress', 'blocker'].includes(entry.kind);
  return (
    <Box xcss={card}>
      <Stack space="space.075">
        <Inline spread="space-between" alignBlock="center">
          <Byline entry={entry} />
          {entry.status === 'approved' ? <Lozenge appearance="success">Looks good</Lozenge> : null}
          {entry.status === 'flagged' ? <Lozenge appearance="removed">Flagged</Lozenge> : null}
          {entry.kind === 'question' && entry.status === 'answered' ? <Lozenge appearance="success">Answered</Lozenge> : null}
        </Inline>
        <Text>
          <Strong>{entry.title}</Strong>
        </Text>
        {entry.body ? <Text>{entry.body}</Text> : null}
        {entry.files?.length ? (
          <Inline space="space.050" shouldWrap>
            {entry.files.map((f) => (
              <Code key={f}>{f}</Code>
            ))}
          </Inline>
        ) : null}
        {entry.kind === 'question' && entry.answer ? (
          <Inline space="space.075" alignBlock="center">
            <Text>
              <Strong>Answer:</Strong> {entry.answer}
            </Text>
            {entry.answeredBy ? <User accountId={entry.answeredBy} /> : null}
          </Inline>
        ) : null}
        {entry.status === 'flagged' && entry.answer ? (
          <SectionMessage appearance="warning">
            <Text>{entry.answer}</Text>
          </SectionMessage>
        ) : null}
        {reviewable && !flagging ? (
          <Inline space="space.100" shouldWrap>
            {entry.status !== 'approved' ? (
              <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => onReview(entry.id, 'approve')}>
                Looks good
              </Button>
            ) : null}
            {entry.status !== 'flagged' ? (
              <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => setFlagging(true)}>
                Flag for the agent
              </Button>
            ) : null}
            {entry.status !== 'logged' ? (
              <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => onReview(entry.id, 'clear')}>
                Clear review
              </Button>
            ) : null}
          </Inline>
        ) : null}
        {flagging ? (
          <Inline space="space.100" alignBlock="center">
            <Box xcss={grow}>
              <Textfield placeholder="What should the agent reconsider?" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Box>
            <Button
              appearance="warning"
              isDisabled={busy}
              onClick={async () => {
                await onReview(entry.id, 'flag', reason.trim());
                setFlagging(false);
                setReason('');
              }}
            >
              Flag
            </Button>
            <Button appearance="subtle" onClick={() => setFlagging(false)}>
              Cancel
            </Button>
          </Inline>
        ) : null}
      </Stack>
    </Box>
  );
}

function App() {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const load = async () => {
    const res = await invoke('panel:load');
    if (res.ok) {
      setEntries(res.data);
      setError(null);
    } else setError(res.error);
  };

  useEffect(() => {
    load();
  }, []);

  const run = async (key, payload) => {
    setBusy(true);
    const res = await invoke(key, payload);
    await load();
    if (!res.ok) setError(res.error);
    setBusy(false);
    return res.ok;
  };

  if (error && !entries) {
    return (
      <SectionMessage appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!entries) return <Spinner label="Loading logbook" />;

  const open = entries.filter((e) => e.kind === 'question' && e.status === 'open');
  const notes = entries.filter((e) => e.kind === 'note');
  const timeline = entries.filter((e) => !(e.kind === 'question' && e.status === 'open') && e.kind !== 'note');
  const decisions = entries.filter((e) => e.kind === 'decision').length;
  const flagged = entries.filter((e) => e.status === 'flagged').length;
  const agents = [...new Set(entries.filter((e) => e.authorType === 'agent').map((e) => e.agentName))];

  return (
    <Stack space="space.200">
      {error ? (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Inline space="space.050" alignBlock="center">
          <Badge appearance={open.length ? 'important' : 'default'}>{open.length}</Badge>
          <Text>waiting on you</Text>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Badge>{decisions}</Badge>
          <Text>decisions</Text>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Badge appearance={flagged ? 'removed' : 'default'}>{flagged}</Badge>
          <Text>flagged</Text>
        </Inline>
        {agents.length ? <Text color="color.text.subtle">Agents: {agents.join(', ')}</Text> : null}
        <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={load}>
          Refresh
        </Button>
      </Inline>

      {open.length ? (
        <Stack space="space.100">
          <Heading size="small">Waiting on you</Heading>
          {open.map((q) => (
            <OpenQuestion key={q.id} entry={q} busy={busy} onAnswer={(id, answer) => run('panel:answer', { id, answer })} />
          ))}
        </Stack>
      ) : null}

      <Stack space="space.100">
        <Heading size="small">Notes for agents</Heading>
        {notes.map((n) => (
          <Box key={n.id} xcss={card}>
            <Stack space="space.050">
              <Byline entry={n} />
              <Text>{n.body || n.title}</Text>
            </Stack>
          </Box>
        ))}
        <TextArea
          placeholder="Tell every agent that works on this issue something, e.g. 'Keep the old API working until v3 ships.'"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Inline>
          <Button
            isDisabled={busy || !note.trim()}
            onClick={async () => {
              if (await run('panel:note', { note: note.trim() })) setNote('');
            }}
          >
            Add note
          </Button>
        </Inline>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Agent timeline</Heading>
        {timeline.length ? (
          timeline.map((e) => (
            <TimelineEntry
              key={e.id}
              entry={e}
              busy={busy}
              onReview={(id, verdict, reason) => run('panel:review', { id, verdict, reason })}
            />
          ))
        ) : (
          <EmptyState
            header="No agent activity yet"
            description="Connect your coding agent to the Agent Logbook MCP server. Its decisions, blockers and questions will show up here."
          />
        )}
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
