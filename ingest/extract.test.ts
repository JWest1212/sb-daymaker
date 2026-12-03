import { describe, it, expect } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { MAX_TEXT_CHARS,
  reduceToText, buildExtractUserMessage, extractTool,
  splitText, mergeExtractedEvents, extractEvents, MAX_OUTPUT_TOKENS, MAX_SPLIT_DEPTH,
  type ExtractedEvent, type MessagesClient,
} from './extract';

describe('reduceToText, strips chrome, keeps content', () => {
  it('removes nav/header/footer/script/style before extracting text', () => {
    const html = `<html><body>
      <header>Site Header Nav</header>
      <nav>Home About Contact</nav>
      <script>trackPageview();</script>
      <style>.x{color:red}</style>
      <main><h1>Live Music Night</h1><p>Friday, July 24 at 8pm. $10 at the door.</p></main>
      <footer>Copyright 2026</footer>
    </body></html>`;
    const text = reduceToText(html);
    expect(text).toContain('Live Music Night');
    expect(text).toContain('Friday, July 24 at 8pm');
    expect(text).not.toContain('Site Header Nav');
    expect(text).not.toContain('Home About Contact');
    expect(text).not.toContain('trackPageview');
    expect(text).not.toContain('Copyright 2026');
  });

  it('collapses whitespace and drops empty lines', () => {
    const html = '<body><p>Line one</p>\n\n\n<p>   Line two   </p></body>';
    const text = reduceToText(html);
    expect(text).toBe('Line one\nLine two');
  });

  it('caps output length so the AI payload stays small', () => {
    const html = `<body><p>${'x'.repeat(MAX_TEXT_CHARS + 5_000)}</p></body>`;
    const text = reduceToText(html);
    expect(text.length).toBe(MAX_TEXT_CHARS);
  });

  it('returns an empty string for a page with no visible text', () => {
    const html = '<body><script>foo()</script></body>';
    expect(reduceToText(html)).toBe('');
  });
});

describe('buildExtractUserMessage', () => {
  it('includes the source url and the reduced text', () => {
    const msg = buildExtractUserMessage('https://example.com/events', 'Trivia Night, Wednesdays');
    expect(msg).toContain('https://example.com/events');
    expect(msg).toContain('Trivia Night, Wednesdays');
  });
});

describe('extractTool schema', () => {
  type Schema = {
    additionalProperties: boolean;
    properties: { events: { items: { required: string[]; properties: { confidence: { enum: string[] } } } } };
  };
  const schema = extractTool.input_schema as unknown as Schema;
  it('forces title + confidence as the only required fields', () => {
    const props = schema.properties.events.items;
    expect(props.required).toEqual(['title', 'confidence']);
    expect(props.properties.confidence.enum).toEqual(['high', 'low']);
  });
  it('is strict with no additional properties, matching the enrich.ts precedent', () => {
    expect(extractTool.strict).toBe(true);
    expect(schema.additionalProperties).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Rebuild Wave 1 (R08): long pages are read in parts instead of losing events.
// ---------------------------------------------------------------------------

function fakeMessage(events: ExtractedEvent[], stop: 'tool_use' | 'max_tokens', inTok = 100, outTok = 50): Anthropic.Message {
  return {
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-haiku-4-5',
    stop_reason: stop, stop_sequence: null,
    content: [{ type: 'tool_use', id: 'tu_1', name: 'extract_events', input: { events } }],
    usage: { input_tokens: inTok, output_tokens: outTok },
  } as unknown as Anthropic.Message;
}

/** A fake client that reports the answer as cut off whenever the page text is
 *  longer than `limit` characters, and otherwise returns one event per line. */
function fakeClient(limit: number) {
  const bodies: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: MessagesClient = {
    messages: {
      create: async (body) => {
        bodies.push(body);
        const content = String(body.messages[0].content);
        const text = content.slice(content.indexOf('Page text:\n') + 'Page text:\n'.length);
        const events = text.split('\n').filter(Boolean).map((line) => ({ title: line, start_date: '2026-12-10', confidence: 'high' as const }));
        return fakeMessage(events, text.length > limit ? 'max_tokens' : 'tool_use');
      },
    },
  };
  return { client, bodies };
}

describe('splitText', () => {
  it('cuts at the line break nearest the middle', () => {
    expect(splitText('Event A\nEvent B\nEvent C\nEvent D')).toEqual(['Event A\nEvent B', 'Event C\nEvent D']);
  });
  it('falls back to a space, then the middle, never losing text', () => {
    const [a, b] = splitText('one two three four');
    expect(`${a} ${b}`).toBe('one two three four');
    const [c, d] = splitText('abcdefgh');
    expect(c + d).toBe('abcdefgh');
  });
});

describe('mergeExtractedEvents', () => {
  it('keeps one of any events sharing a title and start, ignoring case and punctuation', () => {
    const a: ExtractedEvent = { title: 'Jazz Night!', start_date: '2026-12-10', start_time: '20:00', confidence: 'high' };
    const b: ExtractedEvent = { title: 'jazz night', start_date: '2026-12-10', start_time: '20:00', confidence: 'low' };
    const c: ExtractedEvent = { title: 'Jazz Night', start_date: '2026-12-11', start_time: '20:00', confidence: 'high' };
    expect(mergeExtractedEvents([[a], [b, c]])).toEqual([a, c]);
  });
});

describe('extractEvents', () => {
  it('reads a short page in one call with the raised output cap', async () => {
    const { client, bodies } = fakeClient(1_000);
    const r = await extractEvents('https://example.com/cal', 'Show one\nShow two', client);
    expect(r.calls).toBe(1);
    expect(r.truncated).toBe(false);
    expect(r.events.map((e) => e.title)).toEqual(['Show one', 'Show two']);
    expect(r.events[0].url).toBe('https://example.com/cal');
    expect(bodies[0].max_tokens).toBe(MAX_OUTPUT_TOKENS);
    expect(bodies[0].model).toBe('claude-haiku-4-5');
  });

  it('splits a page whose answer was cut off and merges the parts', async () => {
    const lines = Array.from({ length: 8 }, (_, i) => `Show number ${i + 1}`);
    const { client } = fakeClient(80);
    const r = await extractEvents('https://example.com/cal', lines.join('\n'), client);
    expect(r.truncated).toBe(false);
    expect(r.events.map((e) => e.title)).toEqual(lines);
    expect(r.calls).toBeGreaterThan(1);
    // Usage is summed over every call, the discarded cut-off answer included.
    expect(r.usage.inputTokens).toBe(100 * r.calls);
    expect(r.usage.outputTokens).toBe(50 * r.calls);
  });

  it('stops halving at the depth bound and drops the last, half-written event', async () => {
    const lines = Array.from({ length: 64 }, (_, i) => `Show number ${i + 1}`);
    const { client } = fakeClient(1); // every answer is "cut off"
    const r = await extractEvents('https://example.com/cal', lines.join('\n'), client);
    expect(r.truncated).toBe(true);
    // One call per node of a full binary tree of depth MAX_SPLIT_DEPTH.
    expect(r.calls).toBe(2 ** (MAX_SPLIT_DEPTH + 1) - 1);
    // Each of the 2^depth leaves keeps all but its last event.
    expect(r.events.length).toBe(64 - 2 ** MAX_SPLIT_DEPTH);
  });
});
