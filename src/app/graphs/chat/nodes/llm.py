import json
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, AsyncIterator

import httpx
from anthropic import AsyncAnthropic
from langchain_core.runnables.config import RunnableConfig
from langgraph.types import StreamWriter
from loguru import logger
from pydantic.json_schema import JsonSchemaValue

from app.config import get_settings
from app.graphs import Node
from app.utils import PromptStore

from ..state import ChatGraphState

GEMINI_AISTUDIO_URL = "https://generativelanguage.googleapis.com/v1beta"


def gemini_base_url_for_key(api_key: str) -> str:
    """All Gemini API keys (AIza and AQ.) use generativelanguage.googleapis.com/v1beta."""
    return GEMINI_AISTUDIO_URL


def _clean_gemini_schema(node: Any) -> Any:
    if isinstance(node, list):
        return [_clean_gemini_schema(item) for item in node]
    if not isinstance(node, dict):
        return node
    cleaned: dict[str, Any] = {}
    if "anyOf" in node and isinstance(node["anyOf"], list):
        non_null = [opt for opt in node["anyOf"] if opt.get("type") != "null"]
        if non_null:
            merged = dict(non_null[0])
            if len(non_null) < len(node["anyOf"]):
                merged["nullable"] = True
            return _clean_gemini_schema(merged)
    for k, v in node.items():
        if k in ("additionalProperties", "title", "$schema"):
            continue
        cleaned[k] = _clean_gemini_schema(v)
    return cleaned


def _to_gemini_contents(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    contents: list[dict[str, Any]] = []
    tool_names: dict[str, str] = {}
    for msg in messages:
        role = "model" if msg.get("role") == "assistant" else "user"
        raw = msg.get("content", "")
        if isinstance(raw, str):
            contents.append({"role": role, "parts": [{"text": raw}]})
            continue
        parts: list[dict[str, Any]] = []
        for block in raw:
            btype = block.get("type")
            if btype == "text" and block.get("text"):
                parts.append({"text": block["text"]})
            elif btype == "tool_use":
                tid = block.get("id", "")
                name = block.get("name", "")
                if tid and name:
                    tool_names[tid] = name
                fc_part: dict[str, Any] = {"functionCall": {"name": name, "args": block.get("input") or {}}}
                if block.get("thought_signature"):
                    fc_part["thoughtSignature"] = block["thought_signature"]
                parts.append(fc_part)
            elif btype == "tool_result":
                name = tool_names.get(block.get("tool_use_id", ""), "execute_query")
                parts.append(
                    {"functionResponse": {"name": name, "response": {"result": str(block.get("content", ""))}}}
                )
        if parts:
            contents.append({"role": role, "parts": parts})
    return contents


def _get_block_display_type(content_block: Any) -> str:
    """Map content block type to display type.

    Attributes:
        content_block: The content block to map.

    Returns:
        The display type for the content block.
    """
    return (
        "tool-input"
        if content_block.type == "tool_use"
        else content_block.type
    )


class LLM(Node[ChatGraphState]):
    """Interacts with Anthropic models through Amazon Bedrock.

    Attributes:
        name: Identifier for the node in the graph.
    """

    name = "llm"

    def __init__(
        self,
        anthropic_client: AsyncAnthropic,
        tool_schemas: dict[str, dict[str, str | JsonSchemaValue]],
        prompt_store: PromptStore,
    ) -> None:
        """Initializes the LLM node.

        Args:
            anthropic_client: Client for making LLM calls.
            tool_schemas: JSON schema for the tools available to the LLM.
            prompt_store: Store for managing prompts used in the graph.
        """
        self.anthropic_client = anthropic_client
        self.prompt_store = prompt_store
        self.tool_schemas = list(tool_schemas.values())
        self.tool_schemas[-1]["cache_control"] = {"type": "ephemeral"}

    def _use_gemini(self) -> bool:
        settings = get_settings()
        if settings.llm_provider == "gemini":
            return True
        if settings.llm_provider == "anthropic":
            return False
        return bool(settings.gemini_api_key and not settings.anthropic_api_key)

    async def _execute_gemini(
        self,
        node_config: dict[str, Any],
        state: ChatGraphState,
        writer: StreamWriter,
    ) -> ChatGraphState:
        settings = get_settings()
        api_key = settings.gemini_api_key
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not set")

        mode = node_config.get("mode", "generate")
        tables = node_config.get("tables", "")
        rendered_prompt = self.prompt_store.get_prompt("system.jinja2").render(
            tables=tables, mode=mode
        )
        system_text = (
            f"<current_date> {datetime.now(timezone.utc).date()} </current_date>\n"
            f"{rendered_prompt}"
        )
        declarations = [
            {
                "name": schema["name"],
                "description": schema.get("description", ""),
                "parameters": _clean_gemini_schema(schema.get("input_schema", {})),
            }
            for schema in self.tool_schemas
        ]
        body: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_text}]},
            "contents": _to_gemini_contents(state.messages),
            "tools": [{"functionDeclarations": declarations}],
        }

        async with httpx.AsyncClient(
            base_url=gemini_base_url_for_key(api_key), timeout=120
        ) as client:
            resp = await client.post(
                f"/models/{settings.gemini_model}:generateContent",
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json=body,
            )
            resp.raise_for_status()
            payload = resp.json()

        candidates = payload.get("candidates") or []
        if not candidates:
            raise RuntimeError("Gemini returned no candidates")

        parts = (candidates[0].get("content") or {}).get("parts") or []
        content: list[dict[str, Any]] = []
        stop_reason = "end_turn"

        for part in parts:
            if "text" in part and part["text"]:
                text = part["text"]
                writer({"block-start": "text"})
                writer({"text": text})
                writer({"block-end": "text"})
                content.append({"type": "text", "text": text})
            elif "functionCall" in part:
                fc = part["functionCall"]
                args = fc.get("args") or {}
                call_id = fc.get("id") or f"call_{uuid.uuid4().hex[:12]}"
                writer({"block-start": "tool-input"})
                writer({"tool-input": json.dumps(args)})
                writer({"block-end": "tool-input"})
                tool_block: dict[str, Any] = {
                    "type": "tool_use",
                    "id": call_id,
                    "name": fc["name"],
                    "input": args,
                }
                if part.get("thoughtSignature"):
                    tool_block["thought_signature"] = part["thoughtSignature"]
                content.append(tool_block)
                stop_reason = "tool_use"

        return ChatGraphState(
            messages=[{"role": "assistant", "content": content}],
            stop_reason=stop_reason,
            interrupt_policy=state.interrupt_policy,
        )

    def _validate_config(
        self, config: RunnableConfig
    ) -> dict[str, Any]:
        node_config = config.get(
            "configurable", {}
        ).get(self.name)
        if not node_config:
            raise KeyError(
                f"Configuration for node "
                f"'{self.name}' is missing "
                f"in 'configurable'."
            )

        for key in ("primary_model", "secondary_model"):
            if key not in node_config:
                raise KeyError(
                    f"'{key}' is required in the "
                    f"configuration for "
                    f"node '{self.name}'."
                )

        return node_config

    @asynccontextmanager
    async def _stream_with_model(
        self,
        model_name: str,
        node_config: dict[str, Any],
        state: ChatGraphState,
    ) -> AsyncIterator[Any]:
        """Context manager for streaming with a specific model.

        Args:
            model_name: Name of the model to use
            node_config: Node configuration
            state: Current graph state

        Yields:
            Stream of messages from the model
        """

        mode = node_config.get("mode", "generate")
        tables = node_config.get("tables", "")
        rendered_prompt = (
            self.prompt_store.get_prompt(
                "system.jinja2"
            ).render(tables=tables, mode=mode)
        )

        async with self.anthropic_client.messages.stream(
            model=model_name,
            max_tokens=node_config.get(
                "max_tokens", 16_384
            ),
            messages=state.messages,  # type: ignore
            tools=self.tool_schemas,  # type: ignore
            system=[
                {
                    "type": "text",
                    "text": (
                        "<current_date> "
                        f"{datetime.now(timezone.utc).date()}"  # noqa: E501
                        " </current_date>"
                    ),
                },
                {
                    "type": "text",
                    "text": rendered_prompt,
                    "cache_control": {
                        "type": "ephemeral"
                    },
                },
            ],
        ) as stream:
            yield stream

    async def _execute_with_model(
        self,
        model_name: str,
        node_config: dict[str, Any],
        state: ChatGraphState,
        writer: StreamWriter,
    ) -> ChatGraphState:
        """Execute LLM call with a specific model.

        Args:
            model_name: Name of the model to use
            node_config: Node configuration
            state: Current graph state
            writer: Stream writer for streaming custom events

        Returns:
            Updated graph state
        """
        content: list[dict[str, Any]] = []
        current_block: dict[str, Any] = {}
        stop_reason = "end_turn"

        async with self._stream_with_model(
            model_name=model_name, node_config=node_config, state=state
        ) as stream:
            async for event in stream:
                if event.type == "content_block_start":
                    block = event.content_block
                    current_block = {"type": block.type}
                    if block.type == "tool_use":
                        current_block["id"] = block.id
                        current_block["name"] = block.name
                        current_block["input"] = ""
                    elif block.type == "text":
                        current_block["text"] = ""
                    writer(
                        {
                            "block-start": _get_block_display_type(
                                block
                            )
                        }
                    )

                elif event.type == "content_block_delta":
                    if event.delta.type == "text_delta":
                        current_block["text"] += event.delta.text
                        writer({"text": event.delta.text})
                    elif event.delta.type == "input_json_delta":
                        current_block["input"] += (
                            event.delta.partial_json
                        )
                        writer(
                            {"tool-input": event.delta.partial_json}
                        )

                elif event.type == "content_block_stop":
                    if current_block.get("type") == "tool_use":
                        raw = current_block.get("input", "{}")
                        current_block["input"] = json.loads(raw)
                    content.append(current_block)
                    writer(
                        {
                            "block-end": _get_block_display_type(
                                event.content_block
                            )
                        }
                    )
                    current_block = {}

                elif event.type == "message_delta":
                    stop_reason = getattr(
                        event.delta, "stop_reason", None
                    ) or stop_reason

        return ChatGraphState(
            messages=[{"role": "assistant", "content": content}],
            stop_reason=str(stop_reason),
            interrupt_policy=state.interrupt_policy,
        )

    async def __call__(
        self,
        state: ChatGraphState,
        config: RunnableConfig,
        writer: StreamWriter,
    ) -> ChatGraphState:
        """Invokes the LLM with fallback support.

        Args:
            state: Current state of the graph
            config: Configuration for the node execution
            writer: Stream writer for streaming custom events

        Returns:
            Updated graph state with new message and the llm stop reason.

        Raises:
            KeyError: If required configuration is missing.
            ValueError: If the content block type is unexpected.
            Exception: If both primary and fallback models fail.
        """
        node_config = self._validate_config(config=config)

        if self._use_gemini():
            return await self._execute_gemini(
                node_config=node_config,
                state=state,
                writer=writer,
            )

        try:
            return await self._execute_with_model(
                model_name=node_config["primary_model"],
                node_config=node_config,
                state=state,
                writer=writer,
            )
        except Exception as primary_error:
            logger.opt(exception=True).warning(
                "Primary model `{model} failed.",
                model=node_config["primary_model"],
            )

            try:
                return await self._execute_with_model(
                    model_name=node_config["secondary_model"],
                    node_config=node_config,
                    state=state,
                    writer=writer,
                )
            except Exception as fallback_error:
                logger.error(
                    "Both primary and fallback models failed. Primary model error: `{primary_error}`, Fallback model error: `{fallback_error}`.",
                    primary_error=str(primary_error),
                    fallback_error=str(fallback_error),
                )
                raise Exception(
                    f"Both models failed - Primary ({node_config['primary_model']}): {primary_error}, "
                    f"Fallback ({node_config['secondary_model']}): {fallback_error}"
                ) from fallback_error
