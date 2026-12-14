"""Record one two-turn Gemini tool exchange. Run once per checkout state, without retries."""

import argparse
import hashlib
import json
import logging
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TAG = "fa2f7de01ddeb1938985475490bd0abc9174eb03"
PATCH = ROOT / "upstream-fix/gemini-thought-signature.patch"
MODEL = "gemini/gemini-3.5-flash-lite"
TOOL = {"type": "function", "function": {
    "name": "get_close_status",
    "description": "Return the status of the April close.",
    "parameters": {"type": "object", "properties": {}},
}}


def request_shape(value):
    """Keep the signature's location and digest, without publishing the opaque value."""
    if isinstance(value, list):
        return [request_shape(item) for item in value]
    if isinstance(value, dict):
        return {k: "sha256:" + hashlib.sha256(v.encode()).hexdigest()
                if k == "thought_signature" and isinstance(v, str) else request_shape(v)
                for k, v in value.items()}
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--patched", action="store_true")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output file to preserve existing evidence.")
    checkout = ROOT / ".work/continuum"
    git = ["git", "-C", str(checkout)]
    if subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip() != TAG:
        parser.error("Expected Continuum v2.1.0.")
    if args.patched:
        subprocess.run([*git, "apply", "--check", "--reverse", str(PATCH)], check=True)
    else:
        subprocess.run([*git, "diff", "--quiet", "HEAD", "--", "src"], check=True)

    logging.disable(logging.CRITICAL)
    key = os.environ.pop("GEMINI_API_KEY", "")
    if not key:
        parser.error("GEMINI_API_KEY is required.")
    sys.path.insert(0, str(checkout / "src"))
    from continuum.llm.config import LLMConfig
    from continuum.llm.exceptions import LLMError
    from continuum.llm.providers.gemini_provider import GeminiProvider
    from continuum.llm.types import ChatMessage

    turns = []
    record = {"continuum": TAG, "model": MODEL, "turns": turns,
              "patch_sha256": hashlib.sha256(PATCH.read_bytes()).hexdigest() if args.patched else None}

    def capture(response):
        # Read only the JSON payloads. Never collect headers, URLs with queries or SDK exceptions.
        raw = response.read()
        try:
            body = json.loads(raw)
        except ValueError:
            body = response.text
        if not turns and response.is_success:
            body = request_shape(body)
        turns.append({"turn": len(turns) + 1, "time": datetime.now(timezone.utc).isoformat(),
                      "endpoint": response.request.url.path,
                      "request": request_shape(json.loads(response.request.content)),
                      "status": response.status_code, "response": body})

    provider = GeminiProvider(api_key=key, max_retries=0)
    provider._client._client.event_hooks["response"].append(capture)
    config = LLMConfig(model=MODEL, temperature=None, max_tokens=512, timeout=60)
    messages = [{"role": "user", "content": "Call get_close_status once. Reply with only its status."}]
    try:
        result = provider.complete(messages, config, tools=[TOOL], tool_choice="required")
        call, = result.tool_calls
        if call.function.name != TOOL["function"]["name"]:
            raise ValueError("Unexpected tool")
        messages.append(ChatMessage(role="assistant", tool_calls=[call]).to_dict())
        messages.append({"role": "tool", "tool_call_id": call.id, "content": '{"status":"REVIEW"}'})
        provider.complete(messages, config, tools=[TOOL])
    except LLMError:
        if not turns or turns[-1]["status"] < 400:
            raise
    finally:
        if turns:
            payload = json.dumps(record, indent=2, ensure_ascii=False).replace(key, "[redacted]")
            with args.output.open("x", encoding="utf-8", newline="\n") as f:
                f.write(payload + "\n")
            print("HTTP statuses", [turn["status"] for turn in turns])


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Exception strings from provider SDKs can contain credentials.
        sys.exit(f"Capture stopped ({type(error).__name__}).")
