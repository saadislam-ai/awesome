import { describe, expect, it } from 'vitest';
import { anthropicBody, claudeSchema, ClaudeStreamReader, cloudAccount, cloudError, cloudHost, CloudProvider, DEFAULT_CLOUD, type CloudConfig, type CloudTransport } from '../../src/core/ai/cloud';
import { AiError, type AiProvider } from '../../src/core/ai/provider';
import { JobRunner, type WorkItem, type WorkSource } from '../../src/data/runner';

const sse = (events: object[]) => events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const STREAM = sse([
  { type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 420, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'The typo is "teh".' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '<p id="1">The lamp ' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'was lit.</p>' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 57 } },
  { type: 'message_stop' },
]);

describe('a request to Claude', () => {
  it('follows the Messages API: system apart, no sampling settings, effort stated, room to think', () => {
    const body = anthropicBody(
      { messages: [{ role: 'system', content: 'You are a proofreader.' }, { role: 'user', content: '<p id="1">Teh lamp was lit.</p>' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'again' }], temperature: 0.1, maxTokens: 600 },
      { model: 'claude-opus-5-5', effort: 'medium' },
    );
    expect(body).toEqual({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      stream: true,
      system: 'You are a proofreader.',
      messages: [{ role: 'user', content: '<p id="1">Teh lamp was lit.</p>' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'again' }],
      output_config: { effort: 'medium' },
      fallbacks: 'default',
    });
    // Current Claude models reject sampling settings and a thinking switch: neither is ever sent.
    expect(JSON.stringify(body)).not.toMatch(/temperature|top_p|thinking|budget_tokens/);
    expect(DEFAULT_CLOUD).toMatchObject({ kind: 'anthropic', model: 'claude-opus-5-5' });
    expect(anthropicBody({ messages: [{ role: 'user', content: 'x' }], maxTokens: 30000 }, { model: 'claude-opus-5-5', effort: 'high' }).max_tokens).toBe(64000);
  });

  it('asks for JSON with a schema Claude accepts, leaving out the limits it does not', () => {
    const schema = {
      type: 'object', additionalProperties: false, required: ['score', 'items', 'minimum'],
      properties: {
        score: { type: 'integer', minimum: 1, maximum: 100 },
        minimum: { type: 'string', maxLength: 40 },
        items: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', enum: ['a', 'b'] } } } },
      },
    };
    expect(claudeSchema(schema)).toEqual({
      type: 'object', additionalProperties: false, required: ['score', 'items', 'minimum'],
      properties: {
        score: { type: 'integer' },
        minimum: { type: 'string' },
        items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', enum: ['a', 'b'] } } } },
      },
    });
    const body = anthropicBody({ messages: [{ role: 'user', content: 'x' }], jsonSchema: schema }, { model: 'claude-sonnet-5-5', effort: 'low' });
    expect(body.output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema: claudeSchema(schema) } });
  });

  it('reads the answer from the stream and leaves the reasoning out', () => {
    const tokens: string[] = [];
    const reader = new ClaudeStreamReader((t) => tokens.push(t));
    // Delivered in awkward pieces, as a network does.
    for (let i = 0; i < STREAM.length; i += 37) reader.push(STREAM.slice(i, i + 37));
    expect(reader.done).toBe(true);
    expect(reader.result()).toEqual({ text: '<p id="1">The lamp was lit.</p>', promptTokens: 420, completionTokens: 57, finishReason: 'stop' });
    expect(tokens).toEqual(['<p id="1">The lamp ', 'was lit.</p>']);

    const cut = new ClaudeStreamReader();
    cut.push(sse([{ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half a' } }, { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 9 } }]));
    expect(cut.result().finishReason).toBe('length');
  });

  it('says so when Claude declines or is busy', () => {
    const declined = new ClaudeStreamReader();
    declined.push(sse([{ type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: { output_tokens: 0 } }, { type: 'message_stop' }]));
    expect(() => declined.result()).toThrow('declined this request');
    const busy = new ClaudeStreamReader();
    let problem: unknown;
    try {
      busy.push(sse([{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]));
    } catch (e) {
      problem = e;
    }
    // "Busy" stops the queue until it is resumed, instead of failing passage after passage.
    expect(problem).toMatchObject({ message: 'Claude is busy at the moment. Resume in a few minutes.', engineDown: true });
  });
});

describe('the cloud provider', () => {
  const claude: CloudConfig = { kind: 'anthropic', baseUrl: '', model: 'claude-opus-5-5', effort: 'medium' };
  const other: CloudConfig = { kind: 'openai', baseUrl: 'https://api.example.com/v1', model: 'big-model', effort: 'medium' };

  it('hands the request to the transport without ever holding a key', async () => {
    const sent: Parameters<CloudTransport>[0][] = [];
    const transport: CloudTransport = async (payload, onData) => {
      sent.push(payload);
      onData(STREAM);
    };
    const provider = new CloudProvider(claude, transport);
    expect(provider).toMatchObject({ kind: 'cloud', label: 'Claude Opus 5.5 (cloud)' });
    const result = await provider.chat({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.text).toBe('<p id="1">The lamp was lit.</p>');
    expect(sent[0]).toMatchObject({ kind: 'anthropic', account: 'anthropic' });
    expect(Object.keys(sent[0]).sort()).toEqual(['account', 'baseUrl', 'body', 'kind']);
    expect(JSON.parse(sent[0].body).model).toBe('claude-opus-5-5');

    // An OpenAI-compatible service gets the usual chat format, and its own keychain entry.
    const chat: CloudTransport = async (payload, onData) => {
      sent.push(payload);
      onData('data: {"choices":[{"delta":{"content":"Fine."}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\ndata: [DONE]\n\n');
    };
    expect((await new CloudProvider(other, chat).chat({ messages: [{ role: 'user', content: 'x' }] })).text).toBe('Fine.');
    expect(sent[1]).toMatchObject({ kind: 'openai', baseUrl: 'https://api.example.com/v1', account: 'openai-api.example.com' });
    expect(JSON.parse(sent[1].body)).toMatchObject({ model: 'big-model', stream: true });
    expect(cloudHost(other)).toBe('api.example.com');
    expect(cloudAccount({ ...other, baseUrl: 'https://Other.Example.org:8443/v1' })).toBe('openai-other.example.org-8443');
  });

  it('explains what went wrong, and pauses the queue for problems that will not fix themselves', async () => {
    const failing = (code: string) => new CloudProvider(claude, async () => Promise.reject(code));
    const problem = async (code: string) => failing(code).chat({ messages: [{ role: 'user', content: 'x' }] }).then(() => null, (e: AiError) => e);
    expect(await problem('cloud-no-key')).toMatchObject({ message: 'No API key is saved for the cloud AI. Add one in Settings, or switch back to the local model.', engineDown: true });
    expect(await problem('cloud-status:401:{"error":{"message":"invalid x-api-key"}}')).toMatchObject({ message: 'api.anthropic.com did not accept the API key. Check the key in Settings.', engineDown: true });
    expect((await problem('cloud-status:429:{"error":{"message":"rate limited"}}'))!.message).toContain('is limiting requests');
    expect(await problem('cloud-status:529:overloaded')).toMatchObject({ engineDown: true });
    expect(await problem('cloud-unreachable')).toMatchObject({ message: 'api.anthropic.com could not be reached. Check the internet connection, then resume.', engineDown: true });
    // A request the provider rejects for its content fails that one passage only.
    expect(await problem('cloud-status:400:{"error":{"message":"messages: text content blocks must be non-empty"}}')).toMatchObject({ engineDown: false });
    expect(cloudError('cloud-status:400:{"error":{"message":"prompt is too long"}}', 'x').message).toBe('This passage is too long for the cloud model.');

    const stopped = new CloudProvider(claude, async () => Promise.reject('cancelled'));
    await expect(stopped.chat({ messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ name: 'AbortError' });
    const silent = new CloudProvider(claude, async () => undefined);
    await expect(silent.chat({ messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow('empty reply');
  });
});

describe('the queue and the cloud lock', () => {
  it('puts a job on hold, without running any of it, when its book may not go to the cloud', async () => {
    const jobs: (WorkItem & { bookId: string; error?: string | null; ran: number })[] = [
      { id: 'job_locked', status: 'queued', createdAt: '1', bookId: 'locked', ran: 0 },
      { id: 'job_open', status: 'queued', createdAt: '2', bookId: 'open', ran: 0 },
    ];
    const source: WorkSource = {
      owns: () => true,
      nextRunnable: async () => jobs.find((j) => j.status === 'running' || j.status === 'queued') ?? null,
      setStatus: async (id, status, error) => void Object.assign(jobs.find((j) => j.id === id)!, { status, error }),
      runNextTask: async (job) => {
        const mine = jobs.find((j) => j.id === job.id)!;
        return ++mine.ran < 2;
      },
    };
    const cloud = { kind: 'cloud', label: 'cloud', chat: async () => ({ text: '' }) } as AiProvider;
    const runner = new JobRunner(source, (job) => ((job as { bookId?: string }).bookId === 'locked' ? { blocked: 'This book is locked against cloud AI.' } : cloud));
    runner.kick();
    await runner.idle();
    expect(jobs[0]).toMatchObject({ status: 'paused', error: 'This book is locked against cloud AI.', ran: 0 });
    expect(jobs[1]).toMatchObject({ status: 'done', ran: 2 });
  });
});
