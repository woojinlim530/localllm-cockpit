import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createCockpitServer } from '../src/server.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startDemoCockpit() {
  const { server } = createCockpitServer({ demoMode: true });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('GET / returns Mission Control UI HTML with Arena and MCP sections', async () => {
  const cockpit = await startDemoCockpit();
  try {
    const res = await fetch(`${cockpit.url}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    const html = await res.text();
    assert.match(html, /LocalLLM Cockpit/);
    assert.match(html, /Side-by-Side Benchmark Arena/);
    assert.match(html, /MCP Server/);
  } finally {
    await cockpit.close();
  }
});

test('POST /api/benchmark compares local $0 vs cloud latency, speed, cost delta and Markdown table', async () => {
  const cockpit = await startDemoCockpit();
  try {
    const res = await fetch(`${cockpit.url}/api/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Write a dependency-free Python binary search.' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.local.ok, true);
    assert.equal(data.cloud.ok, true);
    assert.equal(data.local.costUsd, 0);
    assert.ok(data.cloud.costUsd > 0);
    assert.ok(data.savedUsd > 0);
    assert.match(data.markdownTable, /\| Target \| Model \| Latency/);
  } finally {
    await cockpit.close();
  }
});

test('POST /mcp handles initialize, tools/list (4 tools), and tools/call for all 4 tools', async () => {
  const cockpit = await startDemoCockpit();
  try {
    const rpc = async (method, params = {}, id = 1) => {
      const r = await fetch(`${cockpit.url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
      assert.equal(r.status, 200);
      return r.json();
    };

    const init = await rpc('initialize', {}, 1);
    assert.equal(init.result.serverInfo.name, 'localllm-cockpit-mcp');

    const list = await rpc('tools/list', {}, 2);
    assert.equal(list.result.tools.length, 4);
    assert.deepEqual(
      list.result.tools.map((t) => t.name),
      [
        'cockpit_route_preview',
        'cockpit_savings_report',
        'cockpit_benchmark_prompt',
        'cockpit_colab_burst_plan',
      ]
    );

    const preview = await rpc(
      'tools/call',
      { name: 'cockpit_route_preview', arguments: { prompt: 'Debug my .env database password' } },
      3
    );
    const previewData = JSON.parse(preview.result.content[0].text);
    assert.equal(previewData.target, 'local');
    assert.equal(previewData.reason, 'privacy_trigger');

    const bench = await rpc(
      'tools/call',
      { name: 'cockpit_benchmark_prompt', arguments: { prompt: 'Implement quick sort in JS' } },
      4
    );
    const benchData = JSON.parse(bench.result.content[0].text);
    assert.ok(benchData.savedUsd > 0);
    assert.match(benchData.markdownTable, /Local \(\$0\)/);

    const report = await rpc('tools/call', { name: 'cockpit_savings_report', arguments: {} }, 5);
    const reportData = JSON.parse(report.result.content[0].text);
    assert.equal(reportData.totalRequests, 2);

    const burst = await rpc(
      'tools/call',
      { name: 'cockpit_colab_burst_plan', arguments: { gpu: 'T4', taskLabel: 'bench' } },
      6
    );
    const burstData = JSON.parse(burst.result.content[0].text);
    assert.equal(burstData.verifiedT4SpeedTokS, 7.41);
    assert.match(burstData.commands.stopImmediately, /colab_llm\.py stop/);
  } finally {
    await cockpit.close();
  }
});

test('node src/mcp.mjs stdio transport handles initialize and tools/list cleanly', () => {
  const input = [
    JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'initialize', params: {} }),
    JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} }),
  ].join('\n') + '\n';

  const res = spawnSync(process.execPath, [path.join(ROOT_DIR, 'src', 'mcp.mjs'), '--demo'], {
    input,
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(res.status, 0);
  const lines = res.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].id, 10);
  assert.equal(lines[0].result.serverInfo.name, 'localllm-cockpit-mcp');
  assert.equal(lines[1].id, 11);
  assert.equal(lines[1].result.tools.length, 4);
});
