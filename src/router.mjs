import { estimateCostUsd, estimateMessageTokens, estimateTokens } from './pricing.mjs';

export const DEFAULT_RULES = {
  localBaseUrl: 'http://127.0.0.1:8080/v1',
  localModel: 'Qwen/Qwen4-35B-A3B',
  cloudBaseUrl: 'https://api.openai.com/v1',
  cloudModel: 'claude-sonnet-4',
  referenceCloudModel: 'claude-sonnet-4',
  cloudApiKeyEnv: 'COCKPIT_CLOUD_API_KEY',
  maxLocalPromptTokens: 6000,
  dailyCapUsd: 5.0,
  failoverToCloud: true,
  localTimeoutMs: 12000,
  cloudTimeoutMs: 30000,
  privacyKeywords: ['SECRET', 'PRIVATE_KEY', 'CONFIDENTIAL', '.env', 'id_rsa', 'ssn', 'password'],
  cloudKeywords: ['deep-research', 'architecture-review', 'entire-monorepo'],
};

function extractPromptText(messages = []) {
  if (!Array.isArray(messages)) return '';
  const chunks = [];
  for (const msg of messages) {
    if (typeof msg?.content === 'string') {
      chunks.push(msg.content);
    } else if (Array.isArray(msg?.content)) {
      for (const part of msg.content) {
        if (part?.text) chunks.push(String(part.text));
      }
    }
  }
  return chunks.join('\n');
}

/**
 * Decide whether a chat completion goes to the local $0 GPU/Mac endpoint or cloud API.
 * Privacy rules and daily USD cap always take priority over complexity escalation.
 */
export function decideRoute({ body = {}, rules = DEFAULT_RULES, telemetry = null }) {
  const merged = { ...DEFAULT_RULES, ...rules };
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const promptText = extractPromptText(messages);
  const promptLower = promptText.toLowerCase();
  const promptTokens = estimateMessageTokens(messages);
  const requestedModel = String(body.model || '').trim();
  const dailySpend = telemetry ? telemetry.getDailyCloudSpendUsd() : 0;

  // 1. Privacy keywords ALWAYS force local execution ($0, zero external egress)
  for (const kw of merged.privacyKeywords || []) {
    if (kw && promptLower.includes(String(kw).toLowerCase())) {
      return {
        target: 'local',
        model: merged.localModel,
        reason: 'privacy_trigger',
        matchedRule: kw,
        promptTokens,
      };
    }
  }

  // 2. Hard daily USD cap prevents accidental cloud overage
  if (Number(merged.dailyCapUsd) >= 0 && dailySpend >= Number(merged.dailyCapUsd)) {
    return {
      target: 'local',
      model: merged.localModel,
      reason: 'daily_cap_enforced',
      dailySpendUsd: dailySpend,
      promptTokens,
    };
  }

  // 3. Explicit alias overrides (:local or :cloud)
  if (requestedModel.endsWith(':local')) {
    return {
      target: 'local',
      model: requestedModel.slice(0, -6) || merged.localModel,
      reason: 'explicit_local_alias',
      promptTokens,
    };
  }
  if (requestedModel.endsWith(':cloud')) {
    return {
      target: 'cloud',
      model: requestedModel.slice(0, -6) || merged.cloudModel,
      reason: 'explicit_cloud_alias',
      promptTokens,
    };
  }

  // 4. Explicit cloud keywords (e.g., whole-repo architecture audit)
  for (const kw of merged.cloudKeywords || []) {
    if (kw && promptLower.includes(String(kw).toLowerCase())) {
      return {
        target: 'cloud',
        model: merged.cloudModel,
        reason: 'cloud_keyword',
        matchedRule: kw,
        promptTokens,
      };
    }
  }

  // 5. Escalate huge multi-file contexts past local threshold to cloud
  if (promptTokens > Number(merged.maxLocalPromptTokens)) {
    return {
      target: 'cloud',
      model: merged.cloudModel,
      reason: 'complexity_threshold',
      promptTokens,
    };
  }

  return {
    target: 'local',
    model: merged.localModel,
    reason: 'local_default',
    promptTokens,
  };
}

async function callEndpoint({ baseUrl, apiKey, payload, timeoutMs, fetchImpl }) {
  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetchImpl(`${cleanBase}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { error: { message: text.slice(0, 300) || `HTTP ${res.status}` } };
    }
    return { ok: res.ok, status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

function buildDemoCompletion({ target, model, body, reason }) {
  const lastMsg = Array.isArray(body?.messages) && body.messages.length ? String(body.messages[body.messages.length - 1]?.content || '') : '';
  const replyText =
    target === 'local'
      ? `[LocalLLM Cockpit Demo · ${model} · $0.00] Handled locally (${reason}). Prompt preview: "${lastMsg.slice(0, 80)}"`
      : `[LocalLLM Cockpit Demo · Cloud ${model}] Escalated via ${reason} for deep context. Prompt preview: "${lastMsg.slice(0, 80)}"`;
  const promptTokens = estimateMessageTokens(body?.messages || []);
  const completionTokens = estimateTokens(replyText);

  return {
    id: `chatcmpl-cockpit-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: replyText },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}

/**
 * Execute completion against local or cloud upstream, with automatic local->cloud failover.
 */
export async function forwardChatCompletion({
  body = {},
  routeDecision,
  rules = DEFAULT_RULES,
  telemetry = null,
  fetchImpl = globalThis.fetch,
  demoMode = false,
}) {
  const merged = { ...DEFAULT_RULES, ...rules };
  const start = performance.now();

  let activeTarget = routeDecision.target;
  let activeModel = routeDecision.model;
  let activeReason = routeDecision.reason;
  let fallbackUsed = false;
  let responseStatus = 200;
  let responseJson;

  if (demoMode) {
    responseJson = buildDemoCompletion({ target: activeTarget, model: activeModel, body, reason: activeReason });
  } else {
    const cloudKey = merged.cloudApiKey || process.env[merged.cloudApiKeyEnv] || '';
    const primaryUrl = activeTarget === 'local' ? merged.localBaseUrl : merged.cloudBaseUrl;
    const primaryKey = activeTarget === 'local' ? '' : cloudKey;
    const primaryTimeout = activeTarget === 'local' ? merged.localTimeoutMs : merged.cloudTimeoutMs;

    let primaryError = null;
    let primaryResult = null;
    try {
      primaryResult = await callEndpoint({
        baseUrl: primaryUrl,
        apiKey: primaryKey,
        payload: { ...body, model: activeModel },
        timeoutMs: primaryTimeout,
        fetchImpl,
      });
    } catch (err) {
      primaryError = err;
    }

    const canFailover =
      activeTarget === 'local' &&
      merged.failoverToCloud &&
      activeReason !== 'privacy_trigger' &&
      (!telemetry || telemetry.getDailyCloudSpendUsd() < Number(merged.dailyCapUsd));

    if ((primaryError || !primaryResult?.ok || primaryResult.status >= 500) && canFailover) {
      fallbackUsed = true;
      activeTarget = 'cloud';
      activeModel = merged.cloudModel;
      activeReason = 'local_failover';

      try {
        const fbResult = await callEndpoint({
          baseUrl: merged.cloudBaseUrl,
          apiKey: cloudKey,
          payload: { ...body, model: activeModel },
          timeoutMs: merged.cloudTimeoutMs,
          fetchImpl,
        });
        responseStatus = fbResult.status;
        responseJson = fbResult.json;
      } catch (fbErr) {
        responseStatus = 502;
        responseJson = {
          error: {
            message: `Both local and cloud failovers failed: ${fbErr?.message || primaryError?.message || 'upstream error'}`,
            type: 'cockpit_upstream_error',
          },
        };
      }
    } else if (primaryError) {
      responseStatus = 502;
      responseJson = {
        error: {
          message: `Local upstream unavailable (${primaryError.message}) and failover is disabled or blocked.`,
          type: 'cockpit_local_unavailable',
        },
      };
    } else {
      responseStatus = primaryResult.status;
      responseJson = primaryResult.json;
    }
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const promptTokens = responseJson?.usage?.prompt_tokens ?? routeDecision.promptTokens ?? 0;
  const completionText = responseJson?.choices?.[0]?.message?.content ?? '';
  const completionTokens = responseJson?.usage?.completion_tokens ?? estimateTokens(completionText);

  let record = { costUsd: 0, savedUsd: 0 };
  if (responseStatus >= 200 && responseStatus < 300 && telemetry) {
    record = telemetry.record({
      target: activeTarget,
      reason: activeReason,
      fallbackUsed,
      model: activeModel,
      promptTokens,
      completionTokens,
      latencyMs,
      referenceModel: merged.referenceCloudModel,
    });
  }

  return {
    status: responseStatus,
    payload: responseJson,
    routeInfo: {
      target: activeTarget,
      model: activeModel,
      reason: activeReason,
      fallbackUsed,
      latencyMs,
      costUsd: record.costUsd,
      savedUsd: record.savedUsd,
    },
  };
}

/**
 * Run the same prompt against both local ($0) and cloud models and return side-by-side metrics + Markdown table.
 */
export async function runBenchmarkPair({
  prompt = 'Write a concise TypeScript debounce helper with types.',
  rules = DEFAULT_RULES,
  telemetry = null,
  fetchImpl = globalThis.fetch,
  demoMode = false,
} = {}) {
  const merged = { ...DEFAULT_RULES, ...rules };
  const body = { messages: [{ role: 'user', content: String(prompt) }] };
  const promptTokens = estimateMessageTokens(body.messages);

  const localRes = await forwardChatCompletion({
    body,
    routeDecision: {
      target: 'local',
      model: merged.localModel,
      reason: 'benchmark_local',
      promptTokens,
    },
    rules: merged,
    telemetry,
    fetchImpl,
    demoMode,
  });

  const cloudRes = await forwardChatCompletion({
    body,
    routeDecision: {
      target: 'cloud',
      model: merged.cloudModel,
      reason: 'benchmark_cloud',
      promptTokens,
    },
    rules: merged,
    telemetry,
    fetchImpl,
    demoMode,
  });

  const toEntry = (res, isLocal) => {
    const usage = res.payload?.usage || {};
    const compTok = Number(usage.completion_tokens ?? 0);
    const prTok = Number(usage.prompt_tokens ?? promptTokens);
    const ms = Math.max(1, Number(res.routeInfo?.latencyMs || 1));
    const tokPerSec = Number(((compTok / ms) * 1000).toFixed(1));
    const costUsd = isLocal
      ? 0
      : estimateCostUsd(res.routeInfo?.model || merged.cloudModel, prTok, compTok).totalUsd;
    const text = res.payload?.choices?.[0]?.message?.content || '';
    return {
      ok: res.status >= 200 && res.status < 300,
      model: res.routeInfo?.model,
      latencyMs: ms,
      promptTokens: prTok,
      completionTokens: compTok,
      tokPerSec,
      costUsd,
      preview: text.slice(0, 280),
    };
  };

  const local = toEntry(localRes, true);
  const cloud = toEntry(cloudRes, false);
  const savedUsd = Number(Math.max(0, cloud.costUsd - local.costUsd).toFixed(6));

  const markdownTable = [
    '| Target | Model | Latency (ms) | Tokens | Speed (tok/s) | Cost (USD) |',
    '| :--- | :--- | ---: | ---: | ---: | ---: |',
    `| Local ($0) | \`${local.model}\` | ${local.latencyMs} | ${local.completionTokens} | ${local.tokPerSec} | $0.000000 |`,
    `| Cloud | \`${cloud.model}\` | ${cloud.latencyMs} | ${cloud.completionTokens} | ${cloud.tokPerSec} | $${cloud.costUsd.toFixed(6)} |`,
    '',
    `**Net Savings on Local Route:** \`$${savedUsd.toFixed(6)}\` per call`,
  ].join('\n');

  return { prompt, local, cloud, savedUsd, markdownTable };
}
