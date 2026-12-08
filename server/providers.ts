import { GoogleGenAI, ThinkingLevel, Type, type Content, type FunctionDeclaration, type GenerateContentResponse } from '@google/genai';
import { PROVIDER_CATALOG, resolveProviderApiKey } from './db.ts';
import { redactSecrets } from './security.ts';
import { executeStudioTool, getAuthorizedTools, validatePublicHttpUrl, type ToolExecutionContext } from './tools.ts';
import type { Assistant, ProviderType, ReasoningLevel, ToolInvocationRecord } from '../src/types/studio.ts';

export interface ProviderMessageInput {
  role: 'user' | 'assistant';
  content: string;
  name?: string;
}

export interface GenerateAssistantTurnParams {
  assistant: Assistant;
  systemInstruction: string;
  history: ProviderMessageInput[];
  userMessage: string;
  taskId?: string | null;
  abortSignal?: AbortSignal;
  onTextDelta?: (chunk: string) => void;
  onToolEvent?: (record: ToolInvocationRecord) => void;
}

export interface GenerateAssistantTurnResult {
  text: string;
  modelUsed: string;
  providerUsed: string;
  toolInvocations: ToolInvocationRecord[];
  sources: Array<{ title: string; uri: string }>;
}

const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export function getConfiguredGeminiModel(): string {
  const configured = (process.env.GEMINI_MODEL || '').trim();
  if (configured && !DEPRECATED_GEMINI_MODELS.has(configured)) {
    return configured;
  }
  return 'gemini-4-hydrogen';
}

export function getConfiguredGeminiFallbackModel(): string {
  const configured = (process.env.GEMINI_FALLBACK_MODEL || '').trim();
  if (configured && !DEPRECATED_GEMINI_MODELS.has(configured)) {
    return configured;
  }
  return 'gemini-3.1-flash-lite';
}

export function getGeminiTimeoutMs(): number {
  const parsed = Number(process.env.GEMINI_TIMEOUT_MS || 60000);
  if (!Number.isFinite(parsed)) return 60000;
  return Math.min(Math.max(parsed, 5000), 180000);
}

export function sanitizeGeminiModel(model: string): string {
  const cleaned = (model || '').trim();
  if (!cleaned || DEPRECATED_GEMINI_MODELS.has(cleaned)) {
    return getConfiguredGeminiModel();
  }
  return cleaned;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withRequestTimeout(externalSignal?: AbortSignal, ms = 45000): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(ms);
  if (!externalSignal) return timeoutSignal;
  return AbortSignal.any([externalSignal, timeoutSignal]);
}

function withPromiseTimeout<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new Error('AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Request timeout after ${ms}ms`));
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export function formatProviderError(provider: ProviderType | string, err: unknown): string {
  const raw = redactSecrets(err instanceof Error ? err.message : String(err));
  const lower = raw.toLowerCase();

  if (lower.includes('timeout')) {
    return `Request timed out while waiting for ${provider}. You can retry this step.`;
  }
  if (lower.includes('expired')) {
    return `Credentials for ${provider} appear expired. Update or re-verify your API key in Settings.`;
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('401') ||
    lower.includes('unauthorized') ||
    lower.includes('incorrect api key') ||
    lower.includes('invalid x-api-key')
  ) {
    return `Authentication failed for ${provider}: Invalid or unauthorized API key. Please verify your provider configuration.`;
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return `Access denied by ${provider} (403). Check API key permissions or billing tier.`;
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return `Rate limit or quota exceeded on ${provider} (429). Wait briefly or check your plan quota.`;
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return `${provider} is experiencing temporary high demand (503). Please retry in a few seconds.`;
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return `Unsupported or unavailable model/endpoint on ${provider}: ${raw}`;
  }
  if (lower.includes('abort')) {
    return 'Generation stopped by user.';
  }
  if (
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('network')
  ) {
    return `Network failure reaching ${provider}. Verify internet connectivity and endpoint URL.`;
  }
  return `${provider} error: ${raw}`;
}

export async function testProviderConnection(params: {
  type: ProviderType;
  providerId: string;
  endpoint?: string;
  model?: string;
  overrideApiKey?: string;
}): Promise<{ ok: boolean; message: string; modelUsed: string }> {
  const descriptor = PROVIDER_CATALOG[params.type] || PROVIDER_CATALOG.custom;
  if (!descriptor.supportsApi || params.type === 'copilot') {
    return {
      ok: false,
      message:
        'Copilot does not provide an automated API or no-key app bridge here. Use the Manual Handoff option to copy prompts to Copilot and paste results back.',
      modelUsed: 'manual-handoff',
    };
  }

  const resolved = resolveProviderApiKey(params.providerId || params.type);
  const apiKey = params.type === 'gemini' ? resolved.apiKey : params.overrideApiKey?.trim() || resolved.apiKey;

  if (!apiKey) {
    if (params.type === 'gemini') {
      return {
        ok: false,
        message: 'Gemini API key is not present in the server environment (GEMINI_API_KEY). Configure it in server environment secrets.',
        modelUsed: sanitizeGeminiModel(params.model || getConfiguredGeminiModel()),
      };
    }
    return {
      ok: false,
      message: `No API key configured for ${params.type}. Each provider requires its own official API key (or use Manual Handoff).`,
      modelUsed: params.model || '',
    };
  }

  if (params.type === 'gemini') {
    const model = sanitizeGeminiModel(params.model || getConfiguredGeminiModel());
    const fallbackModel = getConfiguredGeminiFallbackModel();
    const candidates = fallbackModel !== model ? [model, fallbackModel] : [model];
    const ai = createGeminiClient(apiKey);
    let lastErr: unknown = null;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      try {
        const response = await withPromiseTimeout(
          ai.models.generateContent({
            model: candidate,
            contents: 'Respond with exactly: OK',
          }),
          Math.min(getGeminiTimeoutMs(), 25000)
        );
        return {
          ok: true,
          message: `Connected to Google Gemini (${candidate}). Response: ${(response.text || 'OK').trim().slice(0, 40)}`,
          modelUsed: candidate,
        };
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const transient = /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|overloaded|timed out|timeout/i.test(msg);
        if (!transient || i === candidates.length - 1) break;
      }
    }
    return { ok: false, message: formatProviderError('Gemini', lastErr), modelUsed: model };
  }

  if (params.type === 'anthropic') {
    const baseEndpoint = (params.endpoint || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const model = params.model || 'claude-sonnet-4-20250514';
    try {
      await validatePublicHttpUrl(baseEndpoint);
      const res = await fetch(`${baseEndpoint}/messages`, {
        method: 'POST',
        signal: withRequestTimeout(undefined, 20000),
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 16,
          messages: [{ role: 'user', content: 'Respond with OK' }],
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        return {
          ok: false,
          message: formatProviderError('Claude (Anthropic)', `${res.status} ${body.slice(0, 240)}`),
          modelUsed: model,
        };
      }
      return { ok: true, message: `Connected to Anthropic Claude (${model}).`, modelUsed: model };
    } catch (err) {
      return { ok: false, message: formatProviderError('Claude (Anthropic)', err), modelUsed: model };
    }
  }

  // OpenAI, Grok, Perplexity, or Custom OpenAI-compatible provider
  const defaultEndpoints: Partial<Record<ProviderType, string>> = {
    openai: 'https://api.openai.com/v1',
    grok: 'https://api.x.ai/v1',
    perplexity: 'https://api.perplexity.ai',
  };
  const baseEndpoint = (params.endpoint || defaultEndpoints[params.type] || '').replace(/\/+$/, '');
  if (!baseEndpoint) {
    return { ok: false, message: 'Endpoint URL is required for custom provider.', modelUsed: params.model || '' };
  }
  const model =
    params.model ||
    (params.type === 'grok'
      ? 'grok-3'
      : params.type === 'openai'
      ? 'gpt-4o'
      : params.type === 'perplexity'
      ? 'sonar-pro'
      : 'gpt-4o-mini');

  try {
    await validatePublicHttpUrl(baseEndpoint);
    const res = await fetch(`${baseEndpoint}/chat/completions`, {
      method: 'POST',
      signal: withRequestTimeout(undefined, 20000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Respond with OK' }],
        max_tokens: 16,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      return {
        ok: false,
        message: formatProviderError(params.type, `${res.status} ${body.slice(0, 240)}`),
        modelUsed: model,
      };
    }
    return {
      ok: true,
      message: `Connected to ${params.type.toUpperCase()} (${model}).`,
      modelUsed: model,
    };
  } catch (err) {
    return { ok: false, message: formatProviderError(params.type, err), modelUsed: model };
  }
}

export function buildLanguageGuidance(pref: Assistant['languagePreference']): string {
  if (pref === 'hindi') {
    return 'Language directive: Prefer natural Hindi (Devanagari or clean Hinglish when technical terms apply), unless the user explicitly writes in another language.';
  }
  if (pref === 'hinglish') {
    return 'Language directive: Respond in natural conversational Hinglish (Hindi + English technical terms as spoken by Indian developers) matching the user tone.';
  }
  if (pref === 'english') {
    return 'Language directive: Respond in clear, natural English.';
  }
  return 'Language directive: Always detect and match the user language naturally — if the user writes in English, reply in English; if in Hindi, reply in Hindi; if in Hinglish, reply in natural Hinglish.';
}

export function buildAssistantSystemPrompt(assistant: Assistant, extraContext?: string): string {
  const sections = [
    `You are ${assistant.name}, an AI team member inside JARVIS AI Team Studio.`,
    assistant.role ? `Assigned Role: ${assistant.role}` : '',
    assistant.personality ? `Personality: ${assistant.personality}` : '',
    assistant.communicationStyle ? `Communication Style: ${assistant.communicationStyle}` : '',
    assistant.systemPrompt ? `Custom Instructions:\n${assistant.systemPrompt}` : '',
    assistant.projectContext ? `Assistant Project Context:\n${assistant.projectContext}` : '',
    assistant.memoryEnabled && assistant.memorySummary
      ? `Saved Personal Memory:\n${assistant.memorySummary}`
      : '',
    buildLanguageGuidance(assistant.languagePreference),
    `Strict truthfulness & tool integrity rule:
- Only claim you inspected files, websites, or GitHub repositories if you actually invoked a tool in this session and received real results, or if the user attached the file contents directly.
- When citing web sources, list the real URLs returned by search/website tools and clearly distinguish verified facts from assumptions or suggestions.
- Never overwrite project files silently; use propose_file_change when proposing code changes.`,
    extraContext || '',
  ].filter(Boolean);

  return redactSecrets(sections.join('\n\n'));
}

function toGeminiSchemaType(t: string): Type {
  if (t === 'number') return Type.NUMBER;
  if (t === 'integer') return Type.INTEGER;
  if (t === 'boolean') return Type.BOOLEAN;
  if (t === 'array') return Type.ARRAY;
  if (t === 'object') return Type.OBJECT;
  return Type.STRING;
}

export async function generateAssistantTurn(
  params: GenerateAssistantTurnParams
): Promise<GenerateAssistantTurnResult> {
  const { assistant, systemInstruction, history, userMessage, taskId, abortSignal, onTextDelta, onToolEvent } = params;

  if (assistant.provider === 'copilot') {
    throw new Error(
      'Copilot supports Manual Handoff only. Copy your prompt to Copilot manually and paste its response back into the workspace.'
    );
  }

  const resolved = resolveProviderApiKey(assistant.providerId || assistant.provider);
  if (!resolved.apiKey) {
    throw new Error(
      assistant.provider === 'gemini'
        ? 'Gemini API key is missing on the server (GEMINI_API_KEY). Configure it in Settings > Secrets.'
        : `${assistant.provider.toUpperCase()} API key is not configured. Add an API key in Settings & API Configuration, or use Manual Handoff.`
    );
  }

  const safeSystem = redactSecrets(systemInstruction);
  const safeUserMessage = redactSecrets(userMessage);
  const safeHistory = history.map((h) => ({ ...h, content: redactSecrets(h.content) }));

  const toolCtx: ToolExecutionContext = {
    assistantId: assistant.id,
    assistantName: assistant.name,
    permissions: assistant.toolPermissions,
    taskId,
  };
  const authorizedTools = getAuthorizedTools(assistant.toolPermissions);
  const toolInvocations: ToolInvocationRecord[] = [];
  const sourcesMap = new Map<string, { title: string; uri: string }>();

  const addSources = (items?: Array<{ title: string; uri: string }>) => {
    if (!items) return;
    for (const s of items) {
      if (s.uri && !sourcesMap.has(s.uri)) {
        sourcesMap.set(s.uri, { title: s.title || s.uri, uri: s.uri });
      }
    }
  };

  if (assistant.provider === 'gemini') {
    const model = sanitizeGeminiModel(assistant.model);
    const ai = createGeminiClient(resolved.apiKey);

    const functionDeclarations: FunctionDeclaration[] = authorizedTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: {
        type: Type.OBJECT,
        properties: Object.fromEntries(
          Object.entries(tool.parameters.properties).map(([k, v]) => [
            k,
            { type: toGeminiSchemaType(v.type), description: v.description },
          ])
        ),
        required: tool.parameters.required,
      },
    }));

    const useGoogleSearch =
      assistant.toolPermissions.includes('internet_research') &&
      functionDeclarations.length === 0;
    const toolsList: Array<Record<string, unknown>> = [];
    if (useGoogleSearch) toolsList.push({ googleSearch: {} });
    if (functionDeclarations.length > 0) toolsList.push({ functionDeclarations });

    const contents: Content[] = [
      ...safeHistory.map((m) => ({
        role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: m.name && m.role === 'assistant' ? `[${m.name}]: ${m.content}` : m.content }],
      })),
      { role: 'user' as const, parts: [{ text: safeUserMessage }] },
    ];

    const mapReasoningToThinking = (level?: ReasoningLevel): ThinkingLevel => {
      if (level === 'LOW') return ThinkingLevel.LOW;
      if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
      if (level === 'XHIGH') return ThinkingLevel.XHIGH;
      return ThinkingLevel.HIGH;
    };
    const buildModelConfig = (tryModel: string): Record<string, unknown> => {
      const cfg: Record<string, unknown> = { systemInstruction: safeSystem };
      if (toolsList.length > 0) cfg.tools = toolsList;
      if (tryModel.startsWith('gemini-4')) {
        cfg.thinkingConfig = { thinkingLevel: mapReasoningToThinking(assistant.reasoningLevel) };
      }
      return cfg;
    };

    let finalText = '';
    let activeModel = model;
    const timeoutMs = getGeminiTimeoutMs();
    const fallbackModel = getConfiguredGeminiFallbackModel();
    const isTransientLimitOr503 = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      return (
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('resource_exhausted')
      );
    };

    for (let round = 0; round < 4; round++) {
      if (abortSignal?.aborted) throw new Error('AbortError');
      const candidateModels =
        fallbackModel && fallbackModel !== activeModel
          ? [activeModel, activeModel, fallbackModel]
          : [activeModel, activeModel];

      if (toolsList.length === 0) {
        let streamSuccess = false;
        let lastErr: unknown = null;

        for (let attempt = 0; attempt < candidateModels.length; attempt++) {
          const tryModel = candidateModels[attempt];
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, attempt * 1100));
          }
          try {
            let attemptText = '';
            const stream = await withPromiseTimeout(
              ai.models.generateContentStream({
                model: tryModel,
                contents,
                config: buildModelConfig(tryModel),
              }),
              timeoutMs,
              abortSignal
            );
            for await (const chunk of stream) {
              if (abortSignal?.aborted) throw new Error('AbortError');
              const c = chunk as GenerateContentResponse;
              const delta = c.text || '';
              if (delta) {
                attemptText += delta;
                finalText += delta;
                onTextDelta?.(delta);
              }
              const gChunks = c.candidates?.[0]?.groundingMetadata?.groundingChunks;
              if (Array.isArray(gChunks)) {
                for (const gc of gChunks) {
                  if (gc.web?.uri) addSources([{ title: gc.web.title || gc.web.uri, uri: gc.web.uri }]);
                }
              }
            }
            activeModel = tryModel;
            streamSuccess = true;
            if (!attemptText && !finalText) finalText = '';
            break;
          } catch (err) {
            lastErr = err;
            if (finalText || !isTransientLimitOr503(err) || abortSignal?.aborted) {
              throw err;
            }
          }
        }
        if (!streamSuccess && lastErr) throw lastErr;
        break;
      }

      let response: GenerateContentResponse | null = null;
      let lastToolErr: unknown = null;

      for (let attempt = 0; attempt < candidateModels.length; attempt++) {
        const tryModel = candidateModels[attempt];
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, attempt * 1100));
        }
        try {
          response = await withPromiseTimeout(
            ai.models.generateContent({
              model: tryModel,
              contents,
              config: buildModelConfig(tryModel),
            }),
            timeoutMs,
            abortSignal
          );
          activeModel = tryModel;
          break;
        } catch (err) {
          lastToolErr = err;
          if (!isTransientLimitOr503(err) || abortSignal?.aborted) {
            throw err;
          }
        }
      }
      if (!response) throw lastToolErr || new Error('Gemini tool call failed.');
      const gChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(gChunks)) {
        const webSources: Array<{ title: string; uri: string }> = [];
        for (const gc of gChunks) {
          if (gc.web?.uri) webSources.push({ title: gc.web.title || gc.web.uri, uri: gc.web.uri });
        }
        if (webSources.length > 0) {
          addSources(webSources);
          const searchRec: ToolInvocationRecord = {
            tool: 'internet_research',
            input: 'Google Search grounding',
            success: true,
            summary: `Grounded with ${webSources.length} web source(s).`,
            sources: webSources,
            timestamp: new Date().toISOString(),
          };
          toolInvocations.push(searchRec);
          onToolEvent?.(searchRec);
        }
      }

      const fnCalls = response.functionCalls;
      if (!fnCalls || fnCalls.length === 0) {
        finalText = response.text || '';
        if (finalText) onTextDelta?.(finalText);
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) contents.push(modelContent);

      const responseParts: Array<Record<string, unknown>> = [];
      for (const call of fnCalls) {
        const execResult = await executeStudioTool(
          call.name || '',
          (call.args as Record<string, unknown>) || {},
          toolCtx
        );
        toolInvocations.push(execResult.record);
        addSources(execResult.record.sources);
        onToolEvent?.(execResult.record);
        responseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: execResult.output,
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts as Content['parts'] });
    }

    return {
      text: redactSecrets(finalText.trim()),
      modelUsed: activeModel,
      providerUsed: 'gemini',
      toolInvocations,
      sources: Array.from(sourcesMap.values()),
    };
  }

  // Anthropic Claude Messages API
  if (assistant.provider === 'anthropic') {
    const endpoint = (resolved.row?.endpoint || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    await validatePublicHttpUrl(endpoint);
    const model = assistant.model || resolved.row?.default_model || 'claude-sonnet-4-20250514';
    const anthropicMessages = [
      ...safeHistory.map((m) => ({
        role: m.role,
        content: m.name && m.role === 'assistant' ? `[${m.name}]: ${m.content}` : m.content,
      })),
      { role: 'user' as const, content: safeUserMessage },
    ];

    const res = await fetch(`${endpoint}/messages`, {
      method: 'POST',
      signal: withRequestTimeout(abortSignal),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': resolved.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: safeSystem,
        messages: anthropicMessages,
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(`${res.status} ${errText.slice(0, 300)}`);
    }

    let finalText = '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const json = JSON.parse(dataStr) as {
            type?: string;
            delta?: { type?: string; text?: string };
          };
          if (json.type === 'content_block_delta' && json.delta?.text) {
            finalText += json.delta.text;
            onTextDelta?.(json.delta.text);
          }
        } catch {
          // ignore partial SSE frame
        }
      }
    }

    return {
      text: redactSecrets(finalText.trim()),
      modelUsed: model,
      providerUsed: 'anthropic',
      toolInvocations,
      sources: [],
    };
  }

  // OpenAI, Grok, Perplexity, or Custom OpenAI-compatible API
  const defaultEndpoints: Partial<Record<ProviderType, string>> = {
    openai: 'https://api.openai.com/v1',
    grok: 'https://api.x.ai/v1',
    perplexity: 'https://api.perplexity.ai',
  };
  const endpoint = (resolved.row?.endpoint || defaultEndpoints[assistant.provider] || '').replace(/\/+$/, '');
  if (!endpoint) {
    throw new Error(`No API endpoint configured for provider ${assistant.providerId}.`);
  }
  await validatePublicHttpUrl(endpoint);
  const model = assistant.model || resolved.row?.default_model || 'grok-3';

  const openAiMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: safeSystem },
    ...safeHistory.map((m) => ({
      role: m.role,
      content: m.name && m.role === 'assistant' ? `[${m.name}]: ${m.content}` : m.content,
    })),
    { role: 'user', content: safeUserMessage },
  ];

  // Perplexity sonar API does not support OpenAI function tools; use pure completions for perplexity
  const supportsTools = assistant.provider !== 'perplexity';
  const openAiTools = supportsTools
    ? authorizedTools.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      }))
    : [];

  let finalText = '';
  for (let round = 0; round < 4; round++) {
    if (abortSignal?.aborted) throw new Error('AbortError');

    const useStream = openAiTools.length === 0 || round === 3;
    const payload: Record<string, unknown> = {
      model,
      messages: openAiMessages,
      stream: useStream,
    };
    if (openAiTools.length > 0 && !useStream) {
      payload.tools = openAiTools;
      payload.tool_choice = 'auto';
    }

    const res = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      signal: withRequestTimeout(abortSignal),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resolved.apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`${res.status} ${errText.slice(0, 300)}`);
    }

    if (useStream && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (dataStr === '[DONE]') continue;
          try {
            const json = JSON.parse(dataStr) as {
              choices?: Array<{ delta?: { content?: string } }>;
              citations?: string[];
            };
            const delta = json.choices?.[0]?.delta?.content || '';
            if (delta) {
              finalText += delta;
              onTextDelta?.(delta);
            }
            if (Array.isArray(json.citations)) {
              addSources(json.citations.map((u) => ({ title: u, uri: u })));
            }
          } catch {
            // ignore partial SSE JSON
          }
        }
      }
      break;
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role: string;
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
      citations?: string[];
    };
    if (Array.isArray(data.citations)) {
      addSources(data.citations.map((u) => ({ title: u, uri: u })));
    }

    const msg = data.choices?.[0]?.message;
    if (!msg) break;

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      finalText = msg.content || '';
      if (finalText) onTextDelta?.(finalText);
      break;
    }

    openAiMessages.push({
      role: 'assistant',
      content: msg.content || null,
      tool_calls: msg.tool_calls,
    });

    for (const tc of msg.tool_calls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || '{}');
      } catch {
        parsedArgs = {};
      }
      const execResult = await executeStudioTool(tc.function.name, parsedArgs, toolCtx);
      toolInvocations.push(execResult.record);
      addSources(execResult.record.sources);
      onToolEvent?.(execResult.record);

      openAiMessages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(execResult.output),
      });
    }
  }

  return {
    text: redactSecrets(finalText.trim()),
    modelUsed: model,
    providerUsed: assistant.provider,
    toolInvocations,
    sources: Array.from(sourcesMap.values()),
  };
}
