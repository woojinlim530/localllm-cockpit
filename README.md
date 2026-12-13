# LocalLLM Cockpit

Zero-dependency **OpenAI-compatible Hybrid LLM Router**, **Cost-Savings Mission Control UI**, **Side-by-Side Benchmark Arena**, and **Built-In MCP Server (`stdio` + HTTP)** for cutting `$50–$200/mo` cloud AI coding bills by routing local **`Qwen4-35B-A3B`**, `Ollama`, `llama-server`, or on-demand **Google Colab GPU (`google-colab-cli`)** workloads at `$0`.

![LocalLLM Cockpit Mission Control UI](preview_dashboard.png)

- **Live Browser Simulator (No Install Required):** [woojinlim530.github.io/solo-founder-toolkit/localllm-cockpit](https://woojinlim530.github.io/solo-founder-toolkit/localllm-cockpit/)
- **Interactive GPU/Mac Hardware Calculator:** [localaihardware.dev/models/qwen4-35b-a3b](https://localaihardware.dev/models/qwen4-35b-a3b)
- **Pro Bundle + Production Qwen4 Deployment Pack (`$19` / `$15.20` w/ code `PH20`):** [sellerprohq.gumroad.com/l/localllm-cockpit/PH20](https://sellerprohq.gumroad.com/l/localllm-cockpit/PH20)

---

## 1-Command Quick Start (Node.js 20+, Zero `npm install`)

```bash
git clone https://github.com/woojinlim530/localllm-cockpit.git
cd localllm-cockpit

# Try immediately with built-in demo sandbox (no API keys required):
npm run demo
# Open http://127.0.0.1:4100 in your browser

# Or run the automated test suite (8/8 passing):
npm test
```

Point Continue, Cline, Cursor, or any OpenAI-compatible SDK to `http://127.0.0.1:4100/v1`.

---

## Key Features

- **Privacy-First Guardrails:** Prompts containing `.env`, `PRIVATE_KEY`, `SECRET`, `password`, or custom sensitive patterns are locked to localhost (`$0`, zero external egress) — overriding `:cloud` tags.
- **Complexity & Spend Cap Routing:** Keeps standard coding/refactoring prompts on your local GPU; escalates huge multi-file contexts above `maxLocalPromptTokens` to Claude/OpenAI until `dailyCapUsd` hits, then automatically reverts to local `$0`.
- **Automatic Local-to-Cloud Failover:** If your local `llama-server` or `Ollama` endpoint is offline or returns `5xx`, non-private prompts automatically fail over to cloud without dropping IDE requests.
- **Side-by-Side Benchmark Arena (`POST /api/benchmark`):** Runs the same prompt against local vs cloud and exports a copy-paste Markdown table with latency, `tok/s`, and exact USD savings.
- **Built-In MCP Server (`node src/mcp.mjs` & `POST /mcp`):**
  - `cockpit_route_preview`
  - `cockpit_savings_report`
  - `cockpit_benchmark_prompt`
  - `cockpit_colab_burst_plan`

### MCP Client Config (Claude Code / Cursor / Antigravity)

```json
{
  "mcpServers": {
    "localllm-cockpit": {
      "command": "node",
      "args": ["/path/to/localllm-cockpit/src/mcp.mjs"]
    }
  }
}
```

---

## Verified On-Demand Colab GPU Benchmark (`scripts/colab_llm.py`)

If your laptop/desktop only has `8 GB` VRAM, pair `LocalLLM Cockpit` with [`googlecolab/google-colab-cli`](https://github.com/googlecolab/google-colab-cli) via `scripts/colab_llm.py`:

| Hardware | Model | Residency | Verified Throughput | Notes |
| :--- | :--- | :--- | ---: | :--- |
| **Colab Tesla T4 (`15 GB` VRAM)** | `hf.co/unsloth/Qwen3.8-27B-GGUF:UD-IQ3_XXS` | `100% GPU` (`11,723 / 15,360 MiB`) | **`7.41 tok/s`** | `context=8192`, `think=False`, auto-stop via `colab_llm.py stop` |
| **Desktop `RTX 3090 / 4090 / 5090`** | `Qwen/Qwen4-35B-A3B` (`Q4_K_M`) | `21.0 GB` core + host RAM n-gram | Hardware-dependent | Verify full sizing on [localaihardware.dev](https://localaihardware.dev/models/qwen4-35b-a3b) |

---

## Get the Pro Deployment Pack (`$19` · `$15.20` with `PH20`)

The open-core router & dashboard in this repo is MIT-licensed. If you want the complete ready-to-deploy production bundle including:
- `LocalLLM Cockpit` full codebase + `colab_llm.py` on-demand GPU runner
- Pre-hardened **Qwen4 Docker Compose GPU stack** & Linux **`systemd` unit** (`q8_0` KV cache + Flash Attention)
- **Nginx SSE & `X-API-Key` TLS reverse proxy** for remote team/IDE routing
- Drop-in **Continue (`continue-config.yaml`)** & **Cline (`cline-openai-local.json`)** profiles + `qwen4_hardware_doctor.py` & `hardware_matrix.csv`

-> **[Download LocalLLM Cockpit Pro on Gumroad (`20% off` with `PH20`: `$15.20`)](https://sellerprohq.gumroad.com/l/localllm-cockpit/PH20)**

---

## Hardware VRAM & Model Benchmark Reference (`localaihardware.dev`)

Plan which local models fit your GPU or Apple Silicon unified memory before configuring routing rules:
- **[Local AI Hardware Calculator (532 Verified Models)](https://localaihardware.dev/)**
- **[Inline GPQA / DeepSWE / MMLU-Pro Benchmarks](https://localaihardware.dev/?mode=benchmarks)**
- **[Qwen4-35B-A3B Hardware Guide](https://localaihardware.dev/models/qwen4-35b-a3b)** · **[RTX 5090 32GB](https://localaihardware.dev/gpu/rtx-5090)** · **[RTX 4090 24GB](https://localaihardware.dev/gpu/rtx-4090)** · **[RAM Offload Guide](https://localaihardware.dev/guides/ram-offload-local-llm)**
