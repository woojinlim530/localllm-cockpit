import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { TelemetryStore, estimateCostUsd } from '../src/pricing.mjs';
import { DEFAULT_RULES, decideRoute } from '../src/router.mjs';
import { createCockpitServer } from '../src/server.mjs';

function startStubServer(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({
        server: srv,
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => srv.close(r)),
      });
    });
  });
}

test('privacy keywords force local routing even on massive prompts or cloud tags', () => {
  const telemetry = new TelemetryStore();
  const longWithSecret = 'Please refactor SECRET=prod_token_123 ' + 'code '.repeat(7000);
  const decision = decideRoute({
    body: {
      model: 'claude-sonnet-4:cloud',
      messages: [{ role: 'user', content: longWithSecret }],
    },
    rules: DEFAULT_RULES,
    telemetry,
  });
  assert.equal(decision.target, 'local');
  assert.equal(decision.reason, 'privacy_trigger');
});

test('complexity threshold and cloud keywords escalate large tasks when budget allows', () => {
  const telemetry = new TelemetryStore();
  const largePrompt = 'analyze module '.repeat(2600);
  const sizeDecision = decideRoute({
    body: { messages: [{ role: 'user', content: largePrompt }] },
    rules: { ...DEFAULT_RULES, maxLocalPromptTokens: 4000 },
    telemetry,
  });
  assert.equal(sizeDecision.target, 'cloud');
  assert.equal(sizeDecision.reason, 'complexity_threshold');

  const kwDecision = decideRoute({
    body: { messages: [{ role: 'user', content: 'Run an architecture-review on the billing layer' }] },
    rules: DEFAULT_RULES,
    telemetry,
  });
  assert.equal(kwDecision.target, 'cloud');
  assert.equal(kwDecision.reason, 'cloud_keyword');
});

test('daily USD cap overrides cloud escalation and locks to local $0 execution', () => {
  const telemetry = new TelemetryStore();
  // Spend $5.05 against a $5.00 daily cap
  const sonnetTokens = 250_000;
  telemetry.record({
    target: 'cloud',
    reason: 'explicit_cloud_alias',
    model: 'claude-sonnet-4',
    promptTokens: sonnetTokens,
    completionTokens: sonnetTokens,
    latencyMs: 500,
  });
  assert.ok(telemetry.getDailyCloudSpendUsd() >= 4.5);

  const decision = decideRoute({
    body: {
      model: 'claude-sonnet-4:cloud',
      messages: [{ role: 'user', content: 'Perform a deep-research audit' }],
    },
    rules: { ...DEFAULT_RULES, dailyCapUsd: 4.0 },
    telemetry,
  });
  assert.equal(decision.target, 'local');
  assert.equal(decision.reason, 'daily_cap_enforced');
});

test('HTTP proxy serves local $0 completions, tracks USD saved, and fails over when local is down', async () => {
  let localUp = true;
  const localStub = await startStubServer((req, res) => {
    if (!localUp) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Local GPU restarting' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'local-1',
        object: 'chat.completion',
        model: 'Qwen/Qwen4-35B-A3B',
        choices: [{ index: 0, message: { role: 'assistant', content: 'ok from local qwen4' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1200, completion_tokens: 400, total_tokens: 1600 },
      })
    );
  });

  const cloudStub = await startStubServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'cloud-1',
        object: 'chat.completion',
        model: 'claude-sonnet-4',
        choices: [{ index: 0, message: { role: 'assistant', content: 'ok from cloud fallback' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1200, completion_tokens: 400, total_tokens: 1600 },
      })
    );
  });

  const { server } = createCockpitServer({
    rules: {
      localBaseUrl: `${localStub.url}/v1`,
      cloudBaseUrl: `${cloudStub.url}/v1`,
      failoverToCloud: true,
    },
  });

  const cockpit = await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ url: `http://127.0.0.1:${addr.port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });

  try {
    // 1. Primary local route
    const r1 = await fetch(`${cockpit.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Write a unit test' }] }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-cockpit-route'), 'local');
    assert.equal(r1.headers.get('x-cockpit-fallback'), 'false');
    const saved = Number(r1.headers.get('x-cockpit-saved-usd'));
    const expectedSaved = estimateCostUsd('claude-sonnet-4', 1200, 400).totalUsd;
    assert.ok(saved > 0);
    assert.equal(saved, expectedSaved);

    // 2. Simulate local failure -> automatic cloud failover
    localUp = false;
    const r2 = await fetch(`${cockpit.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Fix bug' }] }),
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-cockpit-route'), 'cloud');
    assert.equal(r2.headers.get('x-cockpit-reason'), 'local_failover');
    assert.equal(r2.headers.get('x-cockpit-fallback'), 'true');

    // 3. Stats & Rules API endpoints
    const statsRes = await fetch(`${cockpit.url}/api/stats`);
    const statsJson = await statsRes.json();
    assert.equal(statsJson.stats.totalRequests, 2);
    assert.equal(statsJson.stats.localRequests, 1);
    assert.equal(statsJson.stats.cloudRequests, 1);
    assert.equal(statsJson.stats.fallbackRequests, 1);
    assert.equal(statsJson.stats.localHitPct, 50);

    const ruleRes = await fetch(`${cockpit.url}/api/rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyCapUsd: 12.5, maxLocalPromptTokens: 8192 }),
    });
    const ruleJson = await ruleRes.json();
    assert.equal(ruleJson.ok, true);
    assert.equal(ruleJson.rules.dailyCapUsd, 12.5);
    assert.equal(ruleJson.rules.maxLocalPromptTokens, 8192);
  } finally {
    await Promise.all([cockpit.close(), localStub.close(), cloudStub.close()]);
  }
});
