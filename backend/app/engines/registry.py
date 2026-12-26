"""Singleton registry managing local TTS engine adapters."""

from __future__ import annotations

import threading

from app.core.config import Settings
from app.core.hardware import HardwareReport
from app.engines.base import BuiltinVoiceSpec, EngineStatus, EngineUnavailableError, TTSEngineAdapter
from app.engines.chatterbox_engine import ChatterboxEngineAdapter
from app.engines.kokoro_engine import KokoroEngineAdapter


class ModelRegistry:
    """Holds one adapter instance per model so weights are loaded at most once per worker."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = threading.RLock()
        self._adapters: dict[str, TTSEngineAdapter] = {
            KokoroEngineAdapter.model_id: KokoroEngineAdapter(settings),
            ChatterboxEngineAdapter.model_id: ChatterboxEngineAdapter(settings),
        }

    def list_statuses(self, hardware: HardwareReport | None = None) -> list[EngineStatus]:
        return [adapter.get_status(hardware) for adapter in self._adapters.values()]

    def list_ready_model_ids(self, hardware: HardwareReport | None = None) -> list[str]:
        return [status.id for status in self.list_statuses(hardware) if status.ready]

    def get_adapter(self, model_id: str | None = None) -> TTSEngineAdapter:
        target_id = model_id or self._settings.default_model_id
        adapter = self._adapters.get(target_id)
        if adapter is None:
            raise EngineUnavailableError(
                f"Unknown model_id '{target_id}'. Available: {', '.join(self._adapters.keys())}."
            )
        return adapter

    def list_all_builtin_voices(self) -> list[tuple[str, BuiltinVoiceSpec, bool]]:
        items: list[tuple[str, BuiltinVoiceSpec, bool]] = []
        for model_id, adapter in self._adapters.items():
            for voice in adapter.list_builtin_voices():
                items.append((model_id, voice, adapter.capabilities.supports_voice_cloning))
        return items

    def unload_all(self) -> None:
        with self._lock:
            for adapter in self._adapters.values():
                adapter.unload()
