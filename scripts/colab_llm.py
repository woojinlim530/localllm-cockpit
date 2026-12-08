#!/usr/bin/env python3
"""
colab_llm.py — Call, inspect, or stop the Qwen4 / Qwen3.8 LLM running on Colab GPU via WSL google-colab-cli.
"""

from __future__ import annotations

import argparse
import base64
import json
import subprocess
import sys

COLAB_BIN = "/home/wooj/.local/bin/colab"
DEFAULT_SESSION = "llm"


def run_wsl_colab(args: list[str], stdin_text: str | None = None, capture: bool = False) -> subprocess.CompletedProcess:
    cmd = ["wsl", "-d", "Ubuntu", "--", COLAB_BIN, *args]
    return subprocess.run(
        cmd,
        input=stdin_text,
        text=True,
        capture_output=capture,
        encoding="utf-8",
        errors="replace",
    )


def cmd_status(session: str) -> int:
    res = run_wsl_colab(["status", "-s", session])
    if res.returncode != 0:
        return res.returncode
    probe_code = (
        "import os, subprocess, urllib.request, json\n"
        "m = open('/tmp/colab_active_model.txt').read().strip() if os.path.exists('/tmp/colab_active_model.txt') else 'unknown'\n"
        "print('ACTIVE_MODEL:', m)\n"
        "print('GPU:', subprocess.check_output('nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader', shell=True, text=True).strip())\n"
        "try:\n"
        "  with urllib.request.urlopen('http://127.0.0.1:11434/api/ps', timeout=5) as r:\n"
        "    print('OLLAMA_PS:', r.read().decode())\n"
        "except Exception as e:\n"
        "  print('OLLAMA_ERR:', e)\n"
    )
    exec_res = run_wsl_colab(["exec", "-s", session, "--timeout", "60"], stdin_text=probe_code)
    return exec_res.returncode


def cmd_ask(session: str, prompt: str, model: str | None, max_tokens: int, think: bool) -> int:
    payload = {
        "prompt": prompt,
        "model": model or "",
        "max_tokens": max_tokens,
        "think": think,
    }
    b64 = base64.b64encode(json.dumps(payload).encode("utf-8")).decode("ascii")
    remote_code = f"""
import base64, json, os, time, urllib.request
cfg = json.loads(base64.b64decode({b64!r}).decode('utf-8'))
model = cfg['model']
if not model and os.path.exists('/tmp/colab_active_model.txt'):
    model = open('/tmp/colab_active_model.txt').read().strip()
if not model:
    raise SystemExit('No active model found in /tmp/colab_active_model.txt; pass --model')
body = json.dumps({{
    'model': model,
    'messages': [{{'role': 'user', 'content': cfg['prompt']}}],
    'stream': False,
    'think': bool(cfg['think']),
    'keep_alive': '30m',
    'options': {{'num_ctx': 8192, 'num_predict': cfg['max_tokens'], 'temperature': 0.2}},
}}).encode('utf-8')
t0 = time.perf_counter()
req = urllib.request.Request('http://127.0.0.1:11434/api/chat', data=body, headers={{'Content-Type': 'application/json'}})
with urllib.request.urlopen(req, timeout=280) as r:
    res = json.loads(r.read().decode('utf-8'))
wall = time.perf_counter() - t0
ev = res.get('eval_count', 0)
ns = res.get('eval_duration', 1) or 1
tok_s = ev / (ns / 1e9)
print(res.get('message', {{}}).get('content', '').strip())
print(f'--- [Colab {{model}} | {{ev}} tok | {{tok_s:.2f}} tok/s | {{wall:.2f}}s] ---')
"""
    res = run_wsl_colab(["exec", "-s", session, "--timeout", "300"], stdin_text=remote_code)
    return res.returncode


def cmd_stop(session: str) -> int:
    res = run_wsl_colab(["stop", "-s", session])
    return res.returncode


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Control & query Qwen LLM running on Google Colab GPU")
    parser.add_argument("--session", default=DEFAULT_SESSION, help="Colab session name (default: llm)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", help="Inspect Colab GPU & Ollama status")
    ask_p = sub.add_parser("ask", help="Send a prompt to the running Colab LLM")
    ask_p.add_argument("prompt", help="Prompt text")
    ask_p.add_argument("--model", default=None, help="Override Ollama/HF model tag")
    ask_p.add_argument("--max-tokens", type=int, default=1024, help="Max output tokens (default: 1024)")
    ask_p.add_argument("--think", action="store_true", help="Enable extended thinking tokens (slower)")
    sub.add_parser("stop", help="Stop Colab GPU session to preserve compute units")

    args = parser.parse_args(argv)
    if args.cmd == "status":
        return cmd_status(args.session)
    if args.cmd == "ask":
        return cmd_ask(args.session, args.prompt, args.model, args.max_tokens, args.think)
    if args.cmd == "stop":
        return cmd_stop(args.session)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
