"""Carry Gemini 3.x thought signatures through Continuum's direct gemini/ provider.

Google's OpenAI-compatible endpoint returns the signature next to the function,
not inside it:

    {"id": "...", "type": "function",
     "function": {"name": "...", "arguments": "..."},
     "extra_content": {"google": {"thought_signature": "..."}}}

Continuum 2.1.0 (PR #95) keeps extras found on ``function`` (where the Smart Gateway
puts them) but builds ``ToolCall`` from id, type and function only, so
``extra_content`` is dropped. On turn 2 Google rejects the replayed call with a 400:
"Function call is missing a thought_signature in functionCall parts".

``apply()`` lets ``ToolCall`` keep provider extras and send them back in
``to_dict()``. It only touches the non-streaming path, which is all the eval runs use.
The same change as a patch against Continuum, with four tests, is in upstream-fix/.
"""

from __future__ import annotations

from typing import Any

from continuum.llm import types as T


def apply() -> None:
    T.ToolCall.model_config["extra"] = "allow"
    T.ToolCall.model_rebuild(force=True)

    def to_dict(self: T.ToolCall) -> dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "function": self.function.to_dict(),
            **(self.model_extra or {}),
        }

    T.ToolCall.to_dict = to_dict

    original = T.LLMResponse.from_openai_response.__func__

    def from_openai_response(cls, response: Any) -> T.LLMResponse:
        built = original(cls, response)
        message = response.choices[0].message if response.choices else None
        raw_calls = (message.tool_calls or []) if message else []
        for ours, raw in zip(built.tool_calls or [], raw_calls, strict=False):
            for key, value in (getattr(raw, "model_extra", None) or {}).items():
                setattr(ours, key, value)
        return built

    T.LLMResponse.from_openai_response = classmethod(from_openai_response)
