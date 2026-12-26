"""Bounded drop-oldest WebSocket fan-out hub isolating clients from upstream cadence."""

from __future__ import annotations

import asyncio
import contextlib
import json
from typing import Final

import websockets

_RECONNECT_BACKOFF_S: Final[float] = 1.0


class StreamHub:
    """Subscribes to a single upstream WebSocket stream and fans out to browser clients.

    Each connected browser receives a bounded `asyncio.Queue(maxsize=queue_size)` with
    drop-oldest semantics so slow clients never stall upstream physics or other tabs.
    """

    def __init__(self, upstream_ws_url: str, queue_size: int) -> None:
        """Initialize the fan-out hub.

        Args:
            upstream_ws_url: Internal `sim_core` WebSocket URL (`ws://...`).
            queue_size: Maximum queued messages per browser subscriber.
        """
        self._upstream_ws_url = upstream_ws_url
        self._queue_size = queue_size
        self._subscribers: set[asyncio.Queue[str]] = set()
        self._latest_message: str | None = None
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()

    def start(self) -> None:
        """Start the background upstream relay coroutine."""
        if self._task is not None and not self._task.done():
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._relay_loop())

    async def stop(self) -> None:
        """Cancel and await the upstream relay coroutine."""
        self._stop_event.set()
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    def subscribe(self) -> asyncio.Queue[str]:
        """Register a new browser WebSocket subscriber and seed with latest message."""
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=self._queue_size)
        if self._latest_message is not None:
            queue.put_nowait(self._latest_message)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[str]) -> None:
        """Remove a disconnected subscriber queue."""
        self._subscribers.discard(queue)

    def publish_local(self, payload: dict[str, object]) -> None:
        """Broadcast a locally produced JSON dictionary (used in tests or in-process mode)."""
        self._broadcast_raw(json.dumps(payload))

    def _broadcast_raw(self, raw_text: str) -> None:
        """Push a raw JSON string to all subscribers using drop-oldest backpressure."""
        self._latest_message = raw_text
        for queue in list(self._subscribers):
            if queue.full():
                with contextlib.suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            with contextlib.suppress(asyncio.QueueFull):
                queue.put_nowait(raw_text)

    async def _relay_loop(self) -> None:
        """Maintain a resilient connection to the upstream `sim_core` WebSocket."""
        while not self._stop_event.is_set():
            try:
                async with websockets.connect(
                    self._upstream_ws_url,
                    max_size=None,
                    ping_interval=15.0,
                    ping_timeout=15.0,
                ) as ws:
                    async for message in ws:
                        if self._stop_event.is_set():
                            break
                        if isinstance(message, bytes):
                            self._broadcast_raw(message.decode("utf-8"))
                        else:
                            self._broadcast_raw(message)
            except asyncio.CancelledError:
                raise
            except Exception:
                await asyncio.sleep(_RECONNECT_BACKOFF_S)
