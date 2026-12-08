/**
 * LocalLLM Cockpit — Dark-Mode Mission Control Dashboard (GET /).
 */
export function renderDashboardHtml({ demoMode = false } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LocalLLM Cockpit — Hybrid Qwen4/Ollama Router &amp; MCP Telemetry</title>
  <style>
    :root {
      --bg: #070b14;
      --panel: #0f172a;
      --panel-2: #111c33;
      --border: #1e293b;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --green: #10b981;
      --green-soft: rgba(16, 185, 129, 0.14);
      --blue: #38bdf8;
      --amber: #f59e0b;
      --purple: #a78bfa;
      --red: #f87171;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      background: radial-gradient(circle at top right, #0f1e3a 0%, var(--bg) 52%);
      color: var(--text);
      min-height: 100vh;
      line-height: 1.45;
    }
    .shell { max-width: 1240px; margin: 0 auto; padding: 14px 20px 24px; }
    header {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding-bottom: 12px; border-bottom: 1px solid var(--border); margin-bottom: 14px; flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .dot { width: 10px; height: 10px; border-radius: 999px; background: var(--green); box-shadow: 0 0 10px var(--green); }
    .brand h1 { font-size: 1.15rem; font-weight: 800; letter-spacing: -0.02em; }
    .pill {
      font-size: 0.72rem; font-weight: 700; padding: 3px 9px; border-radius: 999px;
      background: var(--green-soft); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.35);
    }
    .pill.blue { background: rgba(56,189,248,0.12); color: #7dd3fc; border-color: rgba(56,189,248,0.3); }
    .header-links { display: flex; gap: 10px; align-items: center; font-size: 0.78rem; }
    .header-links a { color: var(--blue); text-decoration: none; font-weight: 600; }
    .kpis {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px;
    }
    .kpi {
      background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;
    }
    .kpi label { display: block; font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
    .kpi strong { font-size: 1.45rem; font-weight: 800; font-variant-numeric: tabular-nums; }
    .kpi small { display: block; font-size: 0.74rem; color: var(--muted); margin-top: 2px; }
    .cap-track { height: 6px; background: #1e293b; border-radius: 999px; overflow: hidden; margin-top: 6px; }
    .cap-fill { height: 100%; width: 0%; background: linear-gradient(90deg, var(--green), var(--amber)); transition: width .25s; }
    .grid-2 { display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 14px; margin-bottom: 14px; }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 14px;
      display: flex; flex-direction: column; gap: 10px; min-width: 0;
    }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .card h2 { font-size: 0.94rem; font-weight: 750; color: #f8fafc; }
    .btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
    button {
      cursor: pointer; border-radius: 8px; border: 1px solid var(--border); background: var(--panel-2);
      color: var(--text); font-size: 0.76rem; font-weight: 650; padding: 6px 10px; transition: .15s;
    }
    button:hover { border-color: var(--blue); }
    button.primary { background: var(--green); color: #042f2e; border-color: var(--green); }
    button.primary:hover { filter: brightness(1.06); }
    button.active { background: rgba(56,189,248,0.16); border-color: var(--blue); color: #bae6fd; }
    textarea, input, select {
      width: 100%; background: #090f1d; color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 8px 10px; font-size: 0.8rem; font-family: inherit;
    }
    textarea { min-height: 62px; resize: vertical; }
    .output-box {
      background: #080d19; border: 1px solid var(--border); border-radius: 8px; padding: 9px 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.74rem;
      color: #cbd5e1; white-space: pre-wrap; max-height: 120px; overflow-y: auto;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.76rem; }
    th, td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: left; }
    th { color: var(--muted); font-weight: 700; font-size: 0.7rem; text-transform: uppercase; }
    .badge-local { color: #34d399; font-weight: 700; }
    .badge-cloud { color: #a78bfa; font-weight: 700; }
    .rules-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .field label { display: block; font-size: 0.7rem; color: var(--muted); margin-bottom: 3px; }
    @media (max-width: 960px) {
      .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .grid-2 { grid-template-columns: 1fr; }
      .rules-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header>
      <div class="brand">
        <span class="dot"></span>
        <h1>LocalLLM Cockpit</h1>
        <span class="pill">${demoMode ? 'DEMO SANDBOX' : 'LIVE PROXY'}</span>
        <span class="pill blue">MCP + OpenAI /v1</span>
      </div>
      <div class="header-links">
        <span>Endpoint: <code>http://127.0.0.1:4100/v1</code></span>
        <a href="https://localaihardware.dev/models/qwen4-35b-a3b" target="_blank" rel="noopener">Hardware Planner →</a>
      </div>
    </header>

    <section class="kpis">
      <div class="kpi">
        <label>Estimated USD Saved</label>
        <strong id="kpiSaved" style="color:var(--green)">$0.0000</strong>
        <small id="kpiTotalReq">0 total routed calls</small>
      </div>
      <div class="kpi">
        <label>Local $0 Hit Rate</label>
        <strong id="kpiLocalPct" style="color:var(--blue)">0.0%</strong>
        <small id="kpiSplit">0 local · 0 cloud · 0 failover</small>
      </div>
      <div class="kpi">
        <label>Daily Cloud Spend vs Cap</label>
        <strong id="kpiCloudSpend">$0.0000</strong>
        <div class="cap-track"><div id="capFill" class="cap-fill"></div></div>
        <small id="kpiCapNote">Cap: $5.00 / day</small>
      </div>
      <div class="kpi">
        <label>Throughput &amp; Latency</label>
        <strong id="kpiSpeed">0.0 tok/s</strong>
        <small id="kpiLatency">Avg latency: 0 ms</small>
      </div>
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-head">
          <h2>1. Hybrid Prompt Router &amp; Live Log</h2>
          <div class="btn-row">
            <button type="button" onclick="fillPreset('code')">Local Code ($0)</button>
            <button type="button" onclick="fillPreset('secret')">Privacy .env Lock</button>
            <button type="button" onclick="fillPreset('cloud')">Escalate :cloud</button>
          </div>
        </div>
        <textarea id="promptInput">Write a TypeScript Stripe HMAC-SHA256 webhook verifier with timing-safe compare.</textarea>
        <div class="card-head">
          <div style="display:flex; gap:8px; align-items:center; flex:1; min-width:180px;">
            <select id="modelAlias" style="max-width:240px;">
              <option value="Qwen/Qwen4-35B-A3B">Auto Route (Local First)</option>
              <option value="Qwen/Qwen4-35B-A3B:local">Force :local ($0)</option>
              <option value="claude-sonnet-4:cloud">Force :cloud</option>
            </select>
            <span id="routeBadge" style="font-size:0.74rem; color:var(--muted);">Ready</span>
          </div>
          <button class="primary" type="button" onclick="sendPrompt()">Run via Proxy →</button>
        </div>
        <div id="proxyOutput" class="output-box">Click "Run via Proxy" to route through /v1/chat/completions and inspect headers &amp; savings.</div>
        <table>
          <thead><tr><th>Route</th><th>Reason</th><th>Model</th><th>Saved</th><th>Latency</th></tr></thead>
          <tbody id="recentBody"><tr><td colspan="5" style="color:var(--muted)">No requests yet</td></tr></tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>2. Side-by-Side Benchmark Arena</h2>
          <div class="btn-row">
            <button class="primary" type="button" onclick="runArena()">Run Local vs Cloud</button>
            <button type="button" onclick="copyArenaMd()">Copy Markdown</button>
          </div>
        </div>
        <input id="benchPrompt" value="Write a dependency-free Python rate limiter using a sliding window." />
        <table>
          <thead><tr><th>Target</th><th>Model</th><th>Latency</th><th>Speed</th><th>Cost</th></tr></thead>
          <tbody id="arenaBody">
            <tr><td class="badge-local">Local ($0)</td><td>Qwen/Qwen4-35B-A3B</td><td>—</td><td>—</td><td>$0.000000</td></tr>
            <tr><td class="badge-cloud">Cloud</td><td>claude-sonnet-4</td><td>—</td><td>—</td><td>—</td></tr>
          </tbody>
        </table>
        <div id="arenaMd" class="output-box">Run a side-by-side benchmark to compare local Qwen4 / Colab T4 vs Cloud token cost and generate a shareable Markdown table.</div>
      </div>
    </section>

    <section class="grid-2" style="margin-bottom:0;">
      <div class="card">
        <div class="card-head">
          <h2>3. Guardrails &amp; Daily Cloud Cap</h2>
          <button type="button" class="primary" onclick="saveRules()">Save Rules</button>
        </div>
        <div class="rules-grid">
          <div class="field"><label>Daily Cloud Cap (USD)</label><input id="ruleCap" type="number" step="0.5" value="5" /></div>
          <div class="field"><label>Max Local Prompt Tokens</label><input id="ruleMaxTok" type="number" step="512" value="6000" /></div>
          <div class="field"><label>Local Failure Failover</label><select id="ruleFailover"><option value="true">Enabled</option><option value="false">Local Only</option></select></div>
        </div>
        <div class="field"><label>Local Upstream URL (llama-server / Ollama / Colab Tunnel)</label><input id="ruleLocalUrl" value="http://127.0.0.1:8080/v1" /></div>
        <div id="rulesStatus" style="font-size:0.74rem; color:var(--muted);">Privacy lock active on SECRET, PRIVATE_KEY, .env, password</div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>4. MCP Server &amp; Colab GPU Burst</h2>
          <div class="btn-row">
            <button id="tabMcpBtn" class="active" type="button" onclick="showTab('mcp')">MCP Client JSON</button>
            <button id="tabColabBtn" type="button" onclick="showTab('colab')">Colab GPU Burst (T4 7.41 tok/s)</button>
          </div>
        </div>
        <div id="panelMcp" class="output-box" style="max-height:155px;">{
  "mcpServers": {
    "localllm-cockpit": {
      "command": "node",
      "args": ["src/mcp.mjs"],
      "tools": ["cockpit_route_preview", "cockpit_savings_report", "cockpit_benchmark_prompt", "cockpit_colab_burst_plan"]
    }
  }
}</div>
        <div id="panelColab" class="output-box" style="display:none; max-height:155px;"># Verified on Tesla T4 (15 GB VRAM): Qwen3.8-27B UD-IQ3_XXS = 7.41 tok/s (11.7 GB VRAM, 100% GPU)
wsl -d Ubuntu -- ~/.local/bin/colab new -s llm --gpu T4
python scripts/colab_llm.py ask "Draft technical breakdown..."
python scripts/colab_llm.py stop  # Terminate immediately to preserve units</div>
      </div>
    </section>
  </div>

  <script>
    let lastArenaMd = '';
    function fillPreset(kind) {
      const p = document.getElementById('promptInput');
      const m = document.getElementById('modelAlias');
      if (kind === 'code') {
        p.value = 'Refactor this async fetch helper with exponential backoff retry.';
        m.value = 'Qwen/Qwen4-35B-A3B';
      } else if (kind === 'secret') {
        p.value = 'Audit this .env snippet containing PRIVATE_KEY and DB password for misconfigurations.';
        m.value = 'claude-sonnet-4:cloud';
      } else {
        p.value = 'Run a deep-research architecture-review across billing and auth modules.';
        m.value = 'claude-sonnet-4:cloud';
      }
    }

    function showTab(tab) {
      document.getElementById('panelMcp').style.display = tab === 'mcp' ? 'block' : 'none';
      document.getElementById('panelColab').style.display = tab === 'colab' ? 'block' : 'none';
      document.getElementById('tabMcpBtn').classList.toggle('active', tab === 'mcp');
      document.getElementById('tabColabBtn').classList.toggle('active', tab === 'colab');
    }

    async function refreshStats() {
      const res = await fetch('/api/stats');
      const data = await res.json();
      const s = data.stats;
      const r = data.rules;
      document.getElementById('kpiSaved').textContent = '$' + Number(s.savedUsd || 0).toFixed(4);
      document.getElementById('kpiTotalReq').textContent = s.totalRequests + ' total routed calls';
      document.getElementById('kpiLocalPct').textContent = Number(s.localHitPct || 0).toFixed(1) + '%';
      document.getElementById('kpiSplit').textContent = s.localRequests + ' local · ' + s.cloudRequests + ' cloud · ' + s.fallbackRequests + ' failover';
      document.getElementById('kpiCloudSpend').textContent = '$' + Number(s.dailyCloudSpendUsd || 0).toFixed(4);
      const pct = r.dailyCapUsd > 0 ? Math.min(100, (s.dailyCloudSpendUsd / r.dailyCapUsd) * 100) : 0;
      document.getElementById('capFill').style.width = pct + '%';
      document.getElementById('kpiCapNote').textContent = 'Cap: $' + Number(r.dailyCapUsd).toFixed(2) + ' / day';
      document.getElementById('kpiSpeed').textContent = Number(s.avgTokensPerSec || 0).toFixed(1) + ' tok/s';
      document.getElementById('kpiLatency').textContent = 'Avg latency: ' + (s.avgLatencyMs || 0) + ' ms';

      document.getElementById('ruleCap').value = r.dailyCapUsd;
      document.getElementById('ruleMaxTok').value = r.maxLocalPromptTokens;
      document.getElementById('ruleFailover').value = String(r.failoverToCloud);
      document.getElementById('ruleLocalUrl').value = r.localBaseUrl;

      const tbody = document.getElementById('recentBody');
      if (s.recentRequests && s.recentRequests.length) {
        tbody.innerHTML = s.recentRequests.slice(0, 5).map(item =>
          '<tr><td class="' + (item.target === 'local' ? 'badge-local' : 'badge-cloud') + '">' + item.target.toUpperCase() +
          '</td><td>' + item.reason + '</td><td>' + item.model + '</td><td>$' + Number(item.savedUsd || 0).toFixed(4) +
          '</td><td>' + item.latencyMs + 'ms</td></tr>'
        ).join('');
      }
    }

    async function sendPrompt() {
      const prompt = document.getElementById('promptInput').value;
      const model = document.getElementById('modelAlias').value;
      document.getElementById('routeBadge').textContent = 'Routing...';
      const res = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] })
      });
      const json = await res.json();
      const route = res.headers.get('x-cockpit-route') || '?';
      const reason = res.headers.get('x-cockpit-reason') || '';
      const saved = res.headers.get('x-cockpit-saved-usd') || '0';
      document.getElementById('routeBadge').textContent = route.toUpperCase() + ' (' + reason + ') · Saved $' + saved;
      document.getElementById('proxyOutput').textContent = json?.choices?.[0]?.message?.content || JSON.stringify(json, null, 2);
      await refreshStats();
    }

    async function runArena() {
      const prompt = document.getElementById('benchPrompt').value;
      document.getElementById('arenaMd').textContent = 'Benchmarking local vs cloud...';
      const res = await fetch('/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt })
      });
      const data = await res.json();
      lastArenaMd = data.markdownTable || '';
      document.getElementById('arenaBody').innerHTML =
        '<tr><td class="badge-local">Local ($0)</td><td>' + data.local.model + '</td><td>' + data.local.latencyMs + 'ms</td><td>' + data.local.tokPerSec + ' tok/s</td><td>$0.000000</td></tr>' +
        '<tr><td class="badge-cloud">Cloud</td><td>' + data.cloud.model + '</td><td>' + data.cloud.latencyMs + 'ms</td><td>' + data.cloud.tokPerSec + ' tok/s</td><td>$' + data.cloud.costUsd.toFixed(6) + '</td></tr>';
      document.getElementById('arenaMd').textContent = lastArenaMd;
      await refreshStats();
    }

    function copyArenaMd() {
      if (lastArenaMd) navigator.clipboard?.writeText(lastArenaMd).catch(() => {});
    }

    async function saveRules() {
      const body = {
        dailyCapUsd: Number(document.getElementById('ruleCap').value),
        maxLocalPromptTokens: Number(document.getElementById('ruleMaxTok').value),
        failoverToCloud: document.getElementById('ruleFailover').value === 'true',
        localBaseUrl: document.getElementById('ruleLocalUrl').value
      };
      const res = await fetch('/api/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const json = await res.json();
      document.getElementById('rulesStatus').textContent = json.ok ? 'Saved live rules (Cap: $' + json.rules.dailyCapUsd + ')' : 'Error saving rules';
      await refreshStats();
    }

    refreshStats();
  </script>
</body>
</html>`;
}
