"""Bounded, request-local cancellation without unloading the shared model."""
from __future__ import annotations

import time
import threading
from uuid import UUID
from contextlib import contextmanager

class ScanCancelled(Exception):
    pass

class ScanRegistryError(ValueError):
    pass

class ScanRegistry:
    def __init__(self, max_active=32, max_pending=256, ttl=60):
        self.active = {}
        self.pending = {}
        self.max_active = max_active
        self.max_pending = max_pending
        self.ttl = ttl

    def prune(self):
        now = time.monotonic()
        for key in list(self.pending):
            if self.pending[key] <= now:
                del self.pending[key]

    @staticmethod
    def valid_id(scan_id):
        try:
            return isinstance(scan_id, str) and len(scan_id) == 36 and str(UUID(scan_id)) == scan_id
        except ValueError:
            return False

    @contextmanager
    def register(self, scan_id):
        event = threading.Event()
        if not scan_id:
            yield event
            return
        self.prune()
        if not self.valid_id(scan_id):
            raise ScanRegistryError("Invalid scan ID")
        if scan_id in self.active or len(self.active) >= self.max_active:
            raise ScanRegistryError("Scan registry busy")
        if self.pending.pop(scan_id, None) is not None:
            event.set()
        self.active[scan_id] = event
        try:
            yield event
        finally:
            self.active.pop(scan_id, None)

    def cancel(self, scan_id):
        self.prune()
        if not self.valid_id(scan_id):
            raise ScanRegistryError("Invalid scan ID")
        event = self.active.get(scan_id)
        if event is not None:
            event.set()
            return True
        # Cancellation can arrive before the proxy forwards the scan request.
        if len(self.pending) >= self.max_pending:
            self.pending.pop(next(iter(self.pending)))
        self.pending[scan_id] = time.monotonic() + self.ttl
        return False

def check_cancelled(event):
    if event is not None and event.is_set():
        raise ScanCancelled("Face scan cancelled")
