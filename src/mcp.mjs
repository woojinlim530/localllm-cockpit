import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { TelemetryStore, estimateCostUsd } from './pricing.mjs';
import { DEFAULT_RULES, decideRoute, runBenchmarkPair } from './router.mjs';

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = [
  {
    name: 'cockpit_route_preview',
    description:
      'Preview whether a prompt routes locally ($0) or escalates to cloud, including privacy trigger detection, daily cap check, and counterfactual USD savings.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Prompt text to evaluate' },
        model: { type: 'string', description: 'Optional requested model or :local/:cloud alias' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'cockpit_savings_report',
    description:
      'Return live LocalLLM Cockpit savings telemetry: total USD saved, local hit percentage, daily cloud spend vs cap, and recent routed calls.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'cockpit_benchmark_prompt',
    description:
      'Run the same prompt side-by-side on the configured local model ($0) and cloud fallback model, returning latency, tok/s, USD delta, and a Markdown comparison table.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Benchmark prompt to test on both targets' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'cockpit_colab_burst_plan',
    description:
      'Generate on-demand Google Colab GPU burst commands via google-colab-cli and colab_llm.py, including verified Tesla T4 Qwen3.8-27B (7.41 tok/s) / L4 Qwen4-35B-A3B sizing and auto-stop commands.',
    inputSchema: {
      type: 'object',
      properties: {
        gpu: {
          type: 'string',
          enum: ['T4', 'L4', 'A100'],
          description: 'Target Colab accelerator tier (default: T4)',
        },
        taskLabel: {
          type: 'string',
          description: 'Short label for the burst workload',
        },
      },
    },
  },
];

function okTool(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    isError: false,
  };
}

/**
 * Handle a single MCP JSON-RPC 2.0 request. Returns null for notifications without an id.
 */
export async function handleMcpRequest(msg, ctx = {}) {
  if (!msg || typeof msg !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  const { id = null, method, params = {} } = msg;
  const rules = ctx.rules || DEFAULT_RULES;
  const telemetry = ctx.telemetry || new TelemetryStore({ referenceCloudModel: rules.referenceCloudModel });
  const fetchImpl = ctx.fetchImpl || globalThis.fetch;
  const demoMode = Boolean(ctx.demoMode);

  if (method === 'notifications/initialized' && (id === null || id === undefined)) {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'localllm-cockpit-mcp', version: '0.2.0' },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};

    if (toolName === 'cockpit_route_preview') {
      const prompt = String(args.prompt || '');
      const model = args.model ? String(args.model) : undefined;
      const decision = decideRoute({
        body: { model, messages: [{ role: 'user', content: prompt }] },
        rules,
        telemetry,
      });
      const estCloudCost = estimateCostUsd(
        rules.referenceCloudModel || 'claude-sonnet-4',
        decision.promptTokens,
        Math.min(1024, Math.max(128, Math.round(decision.promptTokens * 0.4)))
      ).totalUsd;
      return {
        jsonrpc: '2.0',
        id,
        result: okTool({
          ...decision,
          estimatedCloudEquivalentUsd: estCloudCost,
          estimatedSavedUsd: decision.target === 'local' ? estCloudCost : 0,
        }),
      };
    }

    if (toolName === 'cockpit_savings_report') {
      const stats = telemetry.summary();
      return {
        jsonrpc: '2.0',
        id,
        result: okTool({
          ...stats,
          dailyCapUsd: rules.dailyCapUsd,
          remainingDailyCloudBudgetUsd: Number(
            Math.max(0, Number(rules.dailyCapUsd) - stats.dailyCloudSpendUsd).toFixed(4)
          ),
        }),
      };
    }

    if (toolName === 'cockpit_benchmark_prompt') {
      const prompt = String(args.prompt || 'Write a concise TypeScript debounce helper with types.');
      const bench = await runBenchmarkPair({
        prompt,
        rules,
        telemetry,
        fetchImpl,
        demoMode,
      });
      return {
        jsonrpc: '2.0',
        id,
        result: okTool(bench),
      };
    }

    if (toolName === 'cockpit_colab_burst_plan') {
      const gpu = String(args.gpu || 'T4').toUpperCase();
      const taskLabel = String(args.taskLabel || 'batch-draft-and-eval');
      const modelMap = {
        T4: {
          vramGb: 15,
          model: 'hf.co/unsloth/Qwen3.8-27B-GGUF:UD-IQ3_XXS',
          verifiedSpeedTokS: 7.41,
          vramUsedMiB: 11723,
          notes: '100% GPU resident on standard 15 GB T4 (11 GB RAM); think=False recommended for fast turnarounds.',
        },
        L4: {
          vramGb: 24,
          model: 'Qwen/Qwen4-35B-A3B:Q4_K_M',
          verifiedSpeedTokS: null,
          vramUsedMiB: null,
          notes: 'Fits 21.0 GB Q4 core MoE in 24 GB VRAM with host n-gram offload; requires Colab L4 availability.',
        },
        A100: {
          vramGb: 40,
          model: 'Qwen/Qwen4-35B-A3B:Q8_0',
          verifiedSpeedTokS: null,
          vramUsedMiB: null,
          notes: 'High-memory A100 tier handles Qwen4 Q8_0 core weights + full KV cache with zero host spillover.',
        },
      };
      const spec = modelMap[gpu] || modelMap.T4;
      return {
        jsonrpc: '2.0',
        id,
        result: okTool({
          gpu,
          taskLabel,
          recommendedModel: spec.model,
          vramGb: spec.vramGb,
          verifiedT4SpeedTokS: spec.verifiedSpeedTokS,
          verifiedT4VramMiB: spec.vramUsedMiB,
          notes: spec.notes,
          commands: {
            provision: `wsl -d Ubuntu -- ~/.local/bin/colab new -s llm --gpu ${gpu}`,
            ask: `python scripts/colab_llm.py ask "Run workload: ${taskLabel}"`,
            stopImmediately: 'python scripts/colab_llm.py stop',
          },
          plannerUrl: 'https://localaihardware.dev/models/qwen4-35b-a3b',
        }),
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unknown tool: ${toolName}` },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const demoMode = process.argv.includes('--demo') || process.env.COCKPIT_MODE !== 'live';
  const rules = { ...DEFAULT_RULES };
  const telemetry = new TelemetryStore({ referenceCloudModel: rules.referenceCloudModel });

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleMcpRequest(req, { rules, telemetry, demoMode });
      if (res) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
      }
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`
      );
    }
  });
}
