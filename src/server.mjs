import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { handleMcpRequest } from './mcp.mjs';
import { TelemetryStore } from './pricing.mjs';
import { DEFAULT_RULES, decideRoute, forwardChatCompletion, runBenchmarkPair } from './router.mjs';
import { renderDashboardHtml } from './ui.mjs';

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sanitizeRules(rules) {
  const { cloudApiKey, ...safe } = rules;
  return { ...safe, hasCloudApiKey: Boolean(cloudApiKey || process.env[rules.cloudApiKeyEnv]) };
}

/**
 * Create an OpenAI-compatible LocalLLM Cockpit proxy + telemetry HTTP server.
 */
export function createCockpitServer({
  rules: initialRules = {},
  telemetry: externalTelemetry = null,
  persistPath = null,
  fetchImpl = globalThis.fetch,
  demoMode = false,
} = {}) {
  const activeRules = { ...DEFAULT_RULES, ...initialRules };
  const telemetry =
    externalTelemetry ||
    new TelemetryStore({ persistPath, referenceCloudModel: activeRules.referenceCloudModel });
  const startedAt = Date.now();

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/') {
      const html = renderDashboardHtml({ demoMode });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html),
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'localllm-cockpit',
        demoMode,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      });
    }

    if (req.method === 'GET' && pathname === '/v1/models') {
      return sendJson(res, 200, {
        object: 'list',
        data: [
          { id: activeRules.localModel, object: 'model', owned_by: 'local-cockpit', route: 'local' },
          { id: `${activeRules.localModel}:local`, object: 'model', owned_by: 'local-cockpit', route: 'local' },
          { id: activeRules.cloudModel, object: 'model', owned_by: 'cloud-fallback', route: 'cloud' },
          { id: `${activeRules.cloudModel}:cloud`, object: 'model', owned_by: 'cloud-fallback', route: 'cloud' },
        ],
      });
    }

    if (req.method === 'GET' && pathname === '/api/stats') {
      return sendJson(res, 200, {
        stats: telemetry.summary(),
        rules: sanitizeRules(activeRules),
        demoMode,
      });
    }

    if (req.method === 'GET' && pathname === '/api/rules') {
      return sendJson(res, 200, { rules: sanitizeRules(activeRules) });
    }

    if (req.method === 'POST' && pathname === '/api/rules') {
      try {
        const patch = await readJsonBody(req);
        const allowedNumeric = ['maxLocalPromptTokens', 'dailyCapUsd', 'localTimeoutMs', 'cloudTimeoutMs'];
        for (const k of allowedNumeric) {
          if (patch[k] !== undefined && Number.isFinite(Number(patch[k])) && Number(patch[k]) >= 0) {
            activeRules[k] = Number(patch[k]);
          }
        }
        const allowedStrings = ['localBaseUrl', 'localModel', 'cloudBaseUrl', 'cloudModel', 'referenceCloudModel'];
        for (const k of allowedStrings) {
          if (typeof patch[k] === 'string' && patch[k].trim()) {
            activeRules[k] = patch[k].trim();
          }
        }
        if (typeof patch.failoverToCloud === 'boolean') {
          activeRules.failoverToCloud = patch.failoverToCloud;
        }
        for (const k of ['privacyKeywords', 'cloudKeywords']) {
          if (Array.isArray(patch[k])) {
            activeRules[k] = patch[k].map((v) => String(v).trim()).filter(Boolean);
          }
        }
        return sendJson(res, 200, { ok: true, rules: sanitizeRules(activeRules) });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/benchmark') {
      try {
        const body = await readJsonBody(req);
        const prompt = String(body.prompt || 'Write a concise TypeScript debounce helper with types.');
        const result = await runBenchmarkPair({
          prompt,
          rules: activeRules,
          telemetry,
          fetchImpl,
          demoMode,
        });
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/mcp') {
      try {
        const rpc = await readJsonBody(req);
        const out = await handleMcpRequest(rpc, {
          rules: activeRules,
          telemetry,
          fetchImpl,
          demoMode,
        });
        if (!out) {
          res.writeHead(204);
          res.end();
          return;
        }
        return sendJson(res, 200, out);
      } catch (err) {
        return sendJson(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: err.message },
        });
      }
    }

    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      try {
        const body = await readJsonBody(req);
        const routeDecision = decideRoute({ body, rules: activeRules, telemetry });
        const result = await forwardChatCompletion({
          body,
          routeDecision,
          rules: activeRules,
          telemetry,
          fetchImpl,
          demoMode,
        });

        return sendJson(res, result.status, result.payload, {
          'X-Cockpit-Route': result.routeInfo.target,
          'X-Cockpit-Model': result.routeInfo.model,
          'X-Cockpit-Reason': result.routeInfo.reason,
          'X-Cockpit-Fallback': String(result.routeInfo.fallbackUsed),
          'X-Cockpit-Saved-Usd': String(result.routeInfo.savedUsd),
          'X-Cockpit-Latency-Ms': String(result.routeInfo.latencyMs),
        });
      } catch (err) {
        return sendJson(res, 400, { error: { message: err.message, type: 'invalid_request_error' } });
      }
    }

    return sendJson(res, 404, { error: 'Not found' });
  });

  return { server, telemetry, rules: activeRules };
}

function parseCliArgs(argv) {
  const args = { port: 4100, host: '127.0.0.1', demo: false, persistPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--demo') args.demo = true;
    else if (flag === '--port' && argv[i + 1]) args.port = Number(argv[++i]) || 4100;
    else if (flag === '--host' && argv[i + 1]) args.host = argv[++i];
    else if (flag === '--telemetry' && argv[i + 1]) args.persistPath = argv[++i];
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cli = parseCliArgs(process.argv.slice(2));
  const { server } = createCockpitServer({ demoMode: cli.demo, persistPath: cli.persistPath });
  server.listen(cli.port, cli.host, () => {
    console.log(
      `LocalLLM Cockpit listening at http://${cli.host}:${cli.port} (demoMode=${cli.demo})`
    );
  });
}
