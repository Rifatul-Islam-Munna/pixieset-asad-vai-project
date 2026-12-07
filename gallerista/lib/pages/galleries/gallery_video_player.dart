import 'package:gallerista/core/utils/frame_actions.dart';
import 'dart:async';

import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:gallerista/main.dart' show logger;
import 'package:gallerista/pages/galleries/video_poster_image.dart';
import 'package:video_player/video_player.dart';

/// Plays one gallery video inside the full-screen viewer. Tap to show or
/// hide the controls; drag the bar to seek. Plays only while [active] (the
/// page on screen) and pauses as soon as it is swiped away.
class GalleryVideoPlayer extends StatefulWidget {
  const GalleryVideoPlayer({
    super.key,
    required this.url,
    required this.active,
    this.posterBuilder = _defaultPoster,
  });

  final String url;
  final bool active;
  final Widget Function(String url) posterBuilder;
  static Widget _defaultPoster(String url) =>
      VideoPosterImage(videoUrl: url, fit: BoxFit.contain);

  @override
  State<GalleryVideoPlayer> createState() => _GalleryVideoPlayerState();
}

class _GalleryVideoPlayerState extends State<GalleryVideoPlayer> {
  late VideoPlayerController _controller;
  bool _failed = false, _disposed = false, _wantPlaying = false;
  String? _failure;
  bool _controlsVisible = true;
  Timer? _hideTimer;
  int _playRevision = 0;
  Future<void> _playback = Future<void>.value();
  bool _current(VideoPlayerController controller) =>
      mounted && !_disposed && identical(controller, _controller);

  @override
  void initState() {
    super.initState();
    _controller = VideoPlayerController.networkUrl(Uri.parse(widget.url));
    _wantPlaying = widget.active;
    final controller = _controller;
    outsideBuild(() {
      if (_current(controller)) unawaited(_initialize(controller));
    });
  }

  Future<void> _initialize(VideoPlayerController controller) async {
    try {
      await controller.initialize();
      if (!_current(controller)) return;
      setState(() {});
      if (_wantPlaying) await _play();
    } catch (e, stack) {
      _reportFailure(controller, e, stack);
    }
  }

  void _reportFailure(
    VideoPlayerController controller,
    Object error,
    StackTrace stack,
  ) {
    if (!_current(controller)) return;
    logger.e('Video playback failed', error: error, stackTrace: stack);
    _hideTimer?.cancel();
    setState(() {
      _failed = true;
      _failure = '$error';
    });
  }

  Future<void> _release(VideoPlayerController controller) async {
    try {
      await controller.dispose();
    } catch (e) {
      logger.w('Video controller cleanup failed', error: e);
    }
  }

  void _replaceController() {
    final old = _controller;
    _hideTimer?.cancel();
    _playRevision++;
    _playback = Future<void>.value();
    _failed = false;
    _failure = null;
    _controlsVisible = true;
    _wantPlaying = widget.active;
    _controller = VideoPlayerController.networkUrl(Uri.parse(widget.url));
    final next = _controller;
    // The old controller must outlive the widget tree that listens to it.
    final binding = WidgetsBinding.instance;
    binding.addPostFrameCallback((_) {
      unawaited(_release(old));
      if (_current(next)) unawaited(_initialize(next));
    });
    binding.ensureVisualUpdate();
  }

  void _retry() {
    if (mounted && !_disposed) setState(_replaceController);
  }

  @override
  void didUpdateWidget(GalleryVideoPlayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url) {
      _replaceController();
      return;
    }
    if (oldWidget.active != widget.active) {
      _wantPlaying = widget.active;
      final controller = _controller;
      outsideBuild(() {
        if (_current(controller)) unawaited(_setPlaying(_wantPlaying));
      });
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _playRevision++;
    _hideTimer?.cancel();
    final controller = _controller;
    outsideBuild(() => unawaited(_release(controller)));
    super.dispose();
  }

  Future<void> _setPlaying(bool play) {
    if (_disposed || !mounted) return Future.value();
    _wantPlaying = play;
    final controller = _controller, revision = ++_playRevision;
    if (!play) _hideTimer?.cancel();
    if (!controller.value.isInitialized) return Future.value();
    final operation = _playback.then((_) async {
      if (!_current(controller) || revision != _playRevision) return;
      try {
        if (play) {
          final value = controller.value;
          if (value.duration > Duration.zero &&
              value.position >= value.duration)
            await controller.seekTo(Duration.zero);
          if (!_current(controller) || revision != _playRevision) return;
          await controller.play();
          if (_current(controller) && revision == _playRevision)
            _scheduleHide();
        } else {
          await controller.pause();
          if (_current(controller) && revision == _playRevision)
            setState(() => _controlsVisible = true);
        }
      } catch (e, stack) {
        if (revision == _playRevision) _reportFailure(controller, e, stack);
      }
    });
    return _playback = operation;
  }

  Future<void> _play() => _setPlaying(true);
  Future<void> _pause() => _setPlaying(false);
  Future<void> _togglePlay() => _wantPlaying ? _pause() : _play();
  Future<void> _toggleMute() async {
    final controller = _controller;
    if (!_current(controller) || !controller.value.isInitialized) return;
    try {
      await controller.setVolume(controller.value.volume == 0 ? 1 : 0);
    } catch (e, stack) {
      _reportFailure(controller, e, stack);
    }
  }

  void _toggleControls() {
    if (_disposed || !mounted) return;
    setState(() => _controlsVisible = !_controlsVisible);
    if (_controlsVisible) _scheduleHide();
  }

  void _scheduleHide() {
    if (_disposed || !mounted) return;
    final controller = _controller;
    _hideTimer?.cancel();
    _hideTimer = Timer(const Duration(seconds: 3), () {
      if (_current(controller) && controller.value.isPlaying)
        setState(() => _controlsVisible = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_failed) return _VideoError(onRetry: _retry, details: _failure);
    return ValueListenableBuilder<VideoPlayerValue>(
      valueListenable: _controller,
      builder: (context, value, _) {
        if (value.hasError) {
          return _VideoError(onRetry: _retry, details: value.errorDescription);
        }
        if (!value.isInitialized)
          return _VideoLoading(poster: widget.posterBuilder(widget.url));
        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: _toggleControls,
          child: Stack(
            fit: StackFit.expand,
            children: [
              // Same frame as the video's first one, so the switch from
              // "loading" to "playing" never flashes black.
              widget.posterBuilder(widget.url),
              Center(
                child: AspectRatio(
                  aspectRatio: value.aspectRatio,
                  child: VideoPlayer(_controller),
                ),
              ),
              _VideoControls(
                controller: _controller,
                value: value,
                // Always show controls while paused, so play is reachable.
                visible: _controlsVisible || !value.isPlaying,
                onTogglePlay: _togglePlay,
                onToggleMute: _toggleMute,
              ),
            ],
          ),
        );
      },
    );
  }
}

/// Center play/pause button and a bottom bar with time, seek bar and mute.
class _VideoControls extends StatelessWidget {
  const _VideoControls({
    required this.controller,
    required this.value,
    required this.visible,
    required this.onTogglePlay,
    required this.onToggleMute,
  });

  final VideoPlayerController controller;
  final VideoPlayerValue value;
  final bool visible;
  final VoidCallback onTogglePlay;
  final VoidCallback onToggleMute;

  static const _timeStyle = TextStyle(
    color: Colors.white,
    fontSize: 12,
    fontFeatures: [FontFeature.tabularFigures()],
  );

  @override
  Widget build(BuildContext context) {
    final buffering = value.isBuffering && value.isPlaying;
    final muted = value.volume == 0;
    return Stack(
      fit: StackFit.expand,
      children: [
        if (buffering)
          const Center(
            child: CircularProgressIndicator(
              color: Colors.white,
              strokeWidth: 2,
            ),
          ),
        IgnorePointer(
          ignoring: !visible,
          child: AnimatedOpacity(
            opacity: visible ? 1 : 0,
            duration: const Duration(milliseconds: 200),
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (!buffering)
                  Center(
                    child: IconButton(
                      tooltip: value.isPlaying ? 'Pause' : 'Play',
                      onPressed: onTogglePlay,
                      iconSize: 44,
                      color: Colors.white,
                      style: IconButton.styleFrom(
                        backgroundColor: const Color(0x66000000),
                        padding: const EdgeInsets.all(14),
                      ),
                      icon: Icon(
                        value.isPlaying
                            ? Icons.pause_rounded
                            : Icons.play_arrow_rounded,
                      ),
                    ),
                  ),
                PositionedDirectional(
                  start: 0,
                  end: 0,
                  bottom: 0,
                  child: DecoratedBox(
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.bottomCenter,
                        end: Alignment.topCenter,
                        colors: [Color(0xAA000000), Color(0x00000000)],
                      ),
                    ),
                    child: SafeArea(
                      top: false,
                      child: Padding(
                        padding: const EdgeInsetsDirectional.fromSTEB(
                          16,
                          28,
                          4,
                          8,
                        ),
                        child: Row(
                          children: [
                            Text(_clock(value.position), style: _timeStyle),
                            const SizedBox(width: 12),
                            Expanded(
                              child: VideoProgressIndicator(
                                controller,
                                allowScrubbing: true,
                                padding: const EdgeInsets.symmetric(
                                  vertical: 14,
                                ),
                                colors: const VideoProgressColors(
                                  playedColor: Colors.white,
                                  bufferedColor: Color(0x66FFFFFF),
                                  backgroundColor: Color(0x33FFFFFF),
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Text(_clock(value.duration), style: _timeStyle),
                            IconButton(
                              tooltip: muted ? 'Unmute' : 'Mute',
                              onPressed: onToggleMute,
                              color: Colors.white,
                              icon: Icon(
                                muted
                                    ? Icons.volume_off_rounded
                                    : Icons.volume_up_rounded,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// `1:05` or `1:02:09`.
String _clock(Duration d) {
  final minutes = d.inMinutes.remainder(60).toString();
  final seconds = d.inSeconds.remainder(60).toString().padLeft(2, '0');
  if (d.inHours == 0) return '$minutes:$seconds';
  return '${d.inHours}:${minutes.padLeft(2, '0')}:$seconds';
}

/// The video's poster frame with a spinner on top while the first chunks
/// of the video download.
class _VideoLoading extends StatelessWidget {
  const _VideoLoading({required this.poster});

  final Widget poster;

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        poster,
        const Center(
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: Color(0x66000000),
              shape: BoxShape.circle,
            ),
            child: Padding(
              padding: EdgeInsets.all(14),
              child: SizedBox.square(
                dimension: 28,
                child: CircularProgressIndicator(
                  color: Colors.white,
                  strokeWidth: 2,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _VideoError extends StatelessWidget {
  const _VideoError({required this.onRetry, this.details});

  final VoidCallback onRetry;

  /// The technical reason, shown in debug builds only so developers can
  /// tell a missing plugin or bad link apart from a dropped connection.
  final String? details;

  @override
  Widget build(BuildContext context) {
    final details = this.details;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.videocam_off_outlined,
              color: Colors.white70,
              size: 40,
            ),
            const SizedBox(height: 12),
            const Text(
              "This video couldn't be played.",
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white),
            ),
            const SizedBox(height: 4),
            const Text(
              'Check your connection and try again.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white70, fontSize: 13),
            ),
            if (kDebugMode && details != null && details.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                details,
                textAlign: TextAlign.center,
                maxLines: 6,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: Colors.white54, fontSize: 11),
              ),
            ],
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: onRetry,
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                side: const BorderSide(color: Colors.white54),
              ),
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: const Text('Try again'),
            ),
          ],
        ),
      ),
    );
  }
}
