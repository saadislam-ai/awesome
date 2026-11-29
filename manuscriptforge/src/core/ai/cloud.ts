import { AiError, chatBody, ChatStreamReader, type AiProvider, type ChatOptions, type ChatRequest, type ChatResult } from './provider';

/**
 * Cloud AI, for publishers who choose it.
 *
 * Two kinds of provider: Anthropic (Claude), and any server that speaks the
 * OpenAI chat format. This file builds the request and reads the reply. It
 * never sees an API key: the request is handed to a transport, and in the
 * desktop app that transport is the Rust shell, which adds the key from the
 * operating system's keychain.
 */

export type CloudKind = 'anthropic' | 'openai';
export type CloudEffort = 'low' | 'medium' | 'high';

export interface CloudConfig {
  kind: CloudKind;
  /** For an OpenAI-compatible server: its address. Not used for Anthropic. */
  baseUrl: string;
  model: string;
  /** How hard Claude should think before answering. More effort is slower and costs more. */
  effort: CloudEffort;
}

export const DEFAULT_CLOUD: CloudConfig = { kind: 'anthropic', baseUrl: '', model: 'claude-opus-5-5', effort: 'medium' };

/** Claude models offered in the settings. Any other model name can be typed in. */
export const CLAUDE_MODELS: { id: string; label: string; note: string }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Recommended. Strong judgement for editing, analysis and new text.' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Faster and about half the price. Good for proofreading and line editing.' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest and cheapest. For simple proofreading.' },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', note: 'The most capable, at twice the price of Opus. Requests can take minutes.' },
];

/** The host a configuration sends text to, for telling the publisher plainly where a book would go. */
export function cloudHost(config: CloudConfig): string {
  if (config.kind === 'anthropic') return 'api.anthropic.com';
  try {
    return new URL(config.baseUrl).host || config.baseUrl;
  } catch {
    return config.baseUrl.trim();
  }
}

/** The keychain entry that holds the key for a configuration. One per provider and host. */
export function cloudAccount(config: CloudConfig): string {
  return config.kind === 'anthropic' ? 'anthropic' : `openai-${cloudHost(config).toLowerCase().replace(/[^a-z0-9.-]/g, '-').slice(0, 60)}`;
}

export function cloudLabel(config: CloudConfig): string {
  return CLAUDE_MODELS.find((m) => m.id === config.model)?.label ?? config.model;
}

const UNSUPPORTED = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'pattern']);

/**
 * Claude's schema-constrained output accepts a subset of JSON Schema:
 * no length or number limits. Those are taken out here. Nothing is lost by
 * it, because every reply is checked and clamped again after it arrives.
 */
export function claudeSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(claudeSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (UNSUPPORTED.has(key)) continue;
    // "properties" maps names to schemas: a property that happens to be called "minimum" is kept.
    out[key] = key === 'properties' && value && typeof value === 'object' ? Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([name, sub]) => [name, claudeSchema(sub)])) : claudeSchema(value);
  }
  return out;
}

/** The request body for the Anthropic Messages API. */
export function anthropicBody(request: ChatRequest, config: Pick<CloudConfig, 'model' | 'effort'>): Record<string, unknown> {
  const system = request.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const messages = request.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
  return {
    model: config.model,
    // Room for the model's own reasoning as well as the answer. Only what is used is paid for.
    max_tokens: Math.min(64000, Math.max(16000, (request.maxTokens ?? 2000) * 3 + 4000)),
    stream: true,
    ...(system ? { system } : {}),
    messages,
    // No temperature: current Claude models do not accept sampling settings.
    output_config: {
      effort: config.effort,
      ...(request.jsonSchema ? { format: { type: 'json_schema', schema: claudeSchema(request.jsonSchema) } } : {}),
    },
    // If a safety check declines a passage (crime fiction, say), the API may hand it to another Claude model instead of failing.
    fallbacks: 'default',
  };
}

interface AnthropicEvent {
  type?: string;
  message?: { usage?: { input_tokens?: number; output_tokens?: number } };
  delta?: { type?: string; text?: string; stop_reason?: string };
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { type?: string; message?: string };
}

/** Reads the server-sent events of an Anthropic Messages stream. */
export class ClaudeStreamReader {
  private buffer = '';
  text = '';
  promptTokens?: number;
  completionTokens?: number;
  stopReason?: string;
  done = false;

  constructor(private readonly onToken?: (text: string) => void) {}

  push(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line.startsWith('data:')) this.event(line.slice(5).trim());
    }
  }

  private event(data: string): void {
    let event: AnthropicEvent;
    try {
      event = JSON.parse(data) as AnthropicEvent;
    } catch {
      return;
    }
    if (event.type === 'error') {
      const kind = event.error?.type ?? '';
      const busy = kind === 'overloaded_error' || kind === 'rate_limit_error' || kind === 'api_error';
      throw new AiError(busy ? 'Claude is busy at the moment. Resume in a few minutes.' : `Claude reported a problem: ${event.error?.message ?? kind}`, false, busy);
    }
    if (event.type === 'message_start') this.promptTokens = event.message?.usage?.input_tokens;
    // Only the answer is collected. The model's reasoning arrives as other kinds of delta and is left out.
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
      this.text += event.delta.text;
      this.onToken?.(event.delta.text);
    }
    if (event.type === 'message_delta') {
      if (event.delta?.stop_reason) this.stopReason = event.delta.stop_reason;
      if (event.usage?.output_tokens !== undefined) this.completionTokens = event.usage.output_tokens;
    }
    if (event.type === 'message_stop') this.done = true;
  }

  result(): ChatResult {
    if (this.stopReason === 'refusal') {
      throw new AiError("Claude declined this request under its safety rules, so nothing was changed here. If the passage is ordinary fiction or non-fiction, try it with the local model.");
    }
    return { text: this.text, promptTokens: this.promptTokens, completionTokens: this.completionTokens, finishReason: this.stopReason === 'max_tokens' ? 'length' : 'stop' };
  }
}

/** Carries a request to the provider and feeds the reply back line by line. It, and only it, knows the key. */
export type CloudTransport = (
  payload: { kind: CloudKind; baseUrl: string; account: string; body: string },
  onData: (chunk: string) => void,
  signal?: AbortSignal,
) => Promise<void>;

/** Turns what went wrong on the way into words for the publisher. Pausing errors stop the queue until it is resumed. */
export function cloudError(code: string, host: string): AiError {
  if (code === 'cloud-no-key') return new AiError('No API key is saved for the cloud AI. Add one in Settings, or switch back to the local model.', false, true);
  if (code === 'cloud-unreachable') return new AiError(`${host} could not be reached. Check the internet connection, then resume.`, false, true);
  const status = /^cloud-status:(\d+):([\s\S]*)$/.exec(code);
  if (!status) return new AiError(code);
  const number = Number(status[1]);
  let detail = status[2];
  try {
    const parsed = JSON.parse(status[2]) as { error?: { message?: string } | string; message?: string };
    detail = (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) ?? parsed.message ?? detail;
  } catch {
    // Not JSON: shown as it came.
  }
  detail = detail.replace(/\s+/g, ' ').trim().slice(0, 240);
  if (number === 401 || number === 403) return new AiError(`${host} did not accept the API key. Check the key in Settings.`, false, true);
  if (number === 404) return new AiError(`${host} does not know this model or address. Check the model name in Settings. ${detail}`.trim(), false, true);
  if (number === 429) return new AiError(`${host} is limiting requests, or the account has reached its spending limit. Resume later. ${detail}`.trim(), false, true);
  if (number >= 500) return new AiError(`${host} is having trouble at the moment (error ${number}). Resume in a few minutes.`, false, true);
  if (number === 413 || /too long|context|too large/i.test(detail)) return new AiError('This passage is too long for the cloud model.');
  return new AiError(`${host} refused the request (error ${number}). ${detail}`.trim());
}

/** A cloud model behind the same interface as the local one, so every feature works with either. */
export class CloudProvider implements AiProvider {
  readonly kind = 'cloud' as const;
  readonly label: string;

  constructor(
    private readonly config: CloudConfig,
    private readonly transport: CloudTransport,
  ) {
    this.label = `${cloudLabel(config)} (cloud)`;
  }

  async chat(request: ChatRequest, options: ChatOptions = {}): Promise<ChatResult> {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const claude = this.config.kind === 'anthropic';
    const reader = claude ? new ClaudeStreamReader(options.onToken) : new ChatStreamReader(options.onToken);
    const body = claude ? anthropicBody(request, this.config) : chatBody(request, this.config.model, false);
    let streamProblem: unknown = null;
    const started = Date.now();
    try {
      await this.transport(
        { kind: this.config.kind, baseUrl: this.config.baseUrl, account: cloudAccount(this.config), body: JSON.stringify(body) },
        (chunk) => {
          try {
            reader.push(chunk);
          } catch (e) {
            streamProblem ??= e;
          }
        },
        options.signal,
      );
    } catch (e) {
      const message = typeof e === 'string' ? e : ((e as Error)?.message ?? String(e));
      if (message === 'cancelled' || options.signal?.aborted || (e as { name?: string })?.name === 'AbortError') throw new DOMException('Aborted', 'AbortError');
      if (e instanceof AiError) throw e;
      throw cloudError(message, cloudHost(this.config));
    }
    // The last pieces of the reply can arrive just after the call itself returns.
    for (let i = 0; i < 40 && !reader.done && !streamProblem; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    if (streamProblem) throw streamProblem;
    reader.push('\n');
    const result = reader.result();
    if (!result.text.trim()) throw new AiError('The cloud model returned an empty reply.', true);
    if (!result.tokensPerSecond && result.completionTokens) result.tokensPerSecond = result.completionTokens / Math.max((Date.now() - started) / 1000, 0.001);
    return result;
  }
}
