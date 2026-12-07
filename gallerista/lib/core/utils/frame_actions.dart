import 'package:flutter/scheduler.dart';

/// Coalesce scroll/layout callbacks and only perform UI work outside layout.
/// The owner cancels this gate when its State is disposed.
class FrameActionGate {
  bool _queued = false, _disposed = false;
  void schedule(VoidCallback callback) {
    if (_disposed || _queued) return;
    _queued = true;
    final scheduler = SchedulerBinding.instance;
    scheduler.addPostFrameCallback((_) {
      _queued = false;
      if (!_disposed) callback();
    });
    scheduler.ensureVisualUpdate();
  }

  void dispose() => _disposed = true;
}

/// Shared notifications must not mark widgets dirty during build or teardown.
void outsideBuild(VoidCallback callback) {
  final scheduler = SchedulerBinding.instance;
  if (scheduler.schedulerPhase == SchedulerPhase.persistentCallbacks) {
    scheduler.addPostFrameCallback((_) => callback());
  } else {
    callback();
  }
}
