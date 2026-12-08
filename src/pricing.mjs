import fs from 'node:fs';
import path from 'node:path';

/**
 * Reference USD pricing per 1M input / output tokens for common cloud vs local models.
 */
export const MODEL_PRICING = {
  'claude-sonnet-4': { inputPer1M: 3.0, outputPer1M: 15.0, provider: 'anthropic' },
  'claude-opus-4': { inputPer1M: 15.0, outputPer1M: 75.0, provider: 'anthropic' },
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10.0, provider: 'openai' },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6, provider: 'openai' },
  'deepseek-chat': { inputPer1M: 0.27, outputPer1M: 1.1, provider: 'deepseek' },
  'local-free': { inputPer1M: 0.0, outputPer1M: 0.0, provider: 'local' },
};

/**
 * Resolve pricing entry by exact or prefix match, defaulting safely to local-free or sonnet baseline.
 */
export function resolveModelPricing(modelName = '') {
  const normalized = String(modelName).toLowerCase().trim();
  if (!normalized || normalized.includes('qwen') || normalized.includes('llama') || normalized.includes('local') || normalized.includes('mistral') || normalized.includes('deepseek-r1-distill')) {
    return MODEL_PRICING['local-free'];
  }
  for (const [key, rates] of Object.entries(MODEL_PRICING)) {
    if (normalized === key || normalized.startsWith(key) || normalized.includes(key)) {
      return rates;
    }
  }
  return { inputPer1M: 3.0, outputPer1M: 15.0, provider: 'cloud' };
}

/**
 * Deterministic token approximation (~4 chars/token) when usage metadata is absent.
 */
export function estimateTokens(text = '') {
  const s = String(text ?? '');
  if (!s.length) return 0;
  return Math.max(1, Math.ceil(s.length / 4));
}

export function estimateMessageTokens(messages = []) {
  if (!Array.isArray(messages)) return 0;
  let total = 0;
  for (const msg of messages) {
    total += 4;
    if (typeof msg?.content === 'string') {
      total += estimateTokens(msg.content);
    } else if (Array.isArray(msg?.content)) {
      for (const part of msg.content) {
        if (part?.text) total += estimateTokens(part.text);
      }
    }
  }
  return total;
}

/**
 * Calculate token costs in USD rounded to 6 decimal places.
 */
export function estimateCostUsd(modelName, promptTokens, completionTokens) {
  const rates = resolveModelPricing(modelName);
  const inputUsd = (Math.max(0, promptTokens) / 1_000_000) * rates.inputPer1M;
  const outputUsd = (Math.max(0, completionTokens) / 1_000_000) * rates.outputPer1M;
  return {
    inputUsd: Number(inputUsd.toFixed(6)),
    outputUsd: Number(outputUsd.toFixed(6)),
    totalUsd: Number((inputUsd + outputUsd).toFixed(6)),
  };
}

function utcDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/**
 * Tracks hybrid routing counts, cloud spend vs daily cap, USD saved locally, and latency.
 */
export class TelemetryStore {
  constructor({ persistPath = null, referenceCloudModel = 'claude-sonnet-4' } = {}) {
    this.persistPath = persistPath;
    this.referenceCloudModel = referenceCloudModel;
    this.state = {
      day: utcDayKey(),
      totalRequests: 0,
      localRequests: 0,
      cloudRequests: 0,
      fallbackRequests: 0,
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      totalLatencyMs: 0,
      cloudSpendUsd: 0,
      dailyCloudSpendUsd: 0,
      savedUsd: 0,
      recentRequests: [],
    };
    this.#loadFromDisk();
  }

  #ensureCurrentDay() {
    const today = utcDayKey();
    if (this.state.day !== today) {
      this.state.day = today;
      this.state.dailyCloudSpendUsd = 0;
    }
  }

  #loadFromDisk() {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.state = { ...this.state, ...parsed };
        this.#ensureCurrentDay();
      }
    } catch {
      // Ignore corrupt telemetry file and start clean
    }
  }

  #saveToDisk() {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      fs.writeFileSync(this.persistPath, JSON.stringify(this.state, null, 2), 'utf8');
    } catch {
      // Non-fatal persistence failure
    }
  }

  getDailyCloudSpendUsd() {
    this.#ensureCurrentDay();
    return Number(this.state.dailyCloudSpendUsd.toFixed(6));
  }

  record({
    target,
    reason,
    fallbackUsed = false,
    model,
    promptTokens = 0,
    completionTokens = 0,
    latencyMs = 0,
    referenceModel = this.referenceCloudModel,
  }) {
    this.#ensureCurrentDay();
    const actualUsd = target === 'local' ? 0 : estimateCostUsd(model, promptTokens, completionTokens).totalUsd;
    const counterfactualUsd = estimateCostUsd(referenceModel, promptTokens, completionTokens).totalUsd;
    const savedUsd = target === 'local' ? counterfactualUsd : 0;

    this.state.totalRequests += 1;
    if (target === 'local') {
      this.state.localRequests += 1;
    } else {
      this.state.cloudRequests += 1;
    }
    if (fallbackUsed) {
      this.state.fallbackRequests += 1;
    }

    this.state.totalPromptTokens += Math.max(0, promptTokens);
    this.state.totalCompletionTokens += Math.max(0, completionTokens);
    this.state.totalLatencyMs += Math.max(0, latencyMs);
    this.state.cloudSpendUsd = Number((this.state.cloudSpendUsd + actualUsd).toFixed(6));
    this.state.dailyCloudSpendUsd = Number((this.state.dailyCloudSpendUsd + actualUsd).toFixed(6));
    this.state.savedUsd = Number((this.state.savedUsd + savedUsd).toFixed(6));

    const entry = {
      timestamp: new Date().toISOString(),
      target,
      reason,
      fallbackUsed,
      model,
      promptTokens,
      completionTokens,
      latencyMs: Math.round(latencyMs),
      costUsd: actualUsd,
      savedUsd,
    };
    this.state.recentRequests.unshift(entry);
    if (this.state.recentRequests.length > 100) {
      this.state.recentRequests.length = 100;
    }

    this.#saveToDisk();
    return entry;
  }

  summary() {
    this.#ensureCurrentDay();
    const total = this.state.totalRequests;
    const localHitPct = total > 0 ? Number(((this.state.localRequests / total) * 100).toFixed(1)) : 0;
    const avgLatencyMs = total > 0 ? Math.round(this.state.totalLatencyMs / total) : 0;
    const avgTokensPerSec =
      this.state.totalLatencyMs > 0
        ? Number(((this.state.totalCompletionTokens / this.state.totalLatencyMs) * 1000).toFixed(1))
        : 0;

    return {
      day: this.state.day,
      totalRequests: total,
      localRequests: this.state.localRequests,
      cloudRequests: this.state.cloudRequests,
      fallbackRequests: this.state.fallbackRequests,
      localHitPct,
      totalPromptTokens: this.state.totalPromptTokens,
      totalCompletionTokens: this.state.totalCompletionTokens,
      cloudSpendUsd: Number(this.state.cloudSpendUsd.toFixed(4)),
      dailyCloudSpendUsd: Number(this.state.dailyCloudSpendUsd.toFixed(4)),
      savedUsd: Number(this.state.savedUsd.toFixed(4)),
      avgLatencyMs,
      avgTokensPerSec,
      recentRequests: this.state.recentRequests.slice(0, 20),
    };
  }
}
