import 'package:gallerista/core/utils/frame_actions.dart';
import 'package:gallerista/pages/galleries/gallery_photo_actions.dart';
import 'package:flutter/foundation.dart' show ValueNotifier;
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:gallerista/core/utils/app_network_image.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/pages/galleries/gallery_video_player.dart';

/// The guest viewer is separate from the owner's editing viewer.
class PublicPhotoViewer extends StatefulWidget {
  const PublicPhotoViewer({
    super.key,
    required this.images,
    required this.initialIndex,
    required this.favoriteIds,
    this.onFavorite,
    this.onDownload,
    this.onShare,
    this.onBuy,
    this.onPrintRequest,
    this.onHide,
    this.hideRequested = const {},
    this.hideApproved = const {},
    this.canDownload,
    this.loadNext,
    this.slideDelay,
    this.loop = true,
  });
  final List<CollectionImage> images;
  final int initialIndex;
  final ValueNotifier<Set<String>> favoriteIds;
  final Future<void> Function(CollectionImage)? onFavorite,
      onDownload,
      onShare,
      onBuy,
      onPrintRequest,
      onHide;
  final Set<String> hideRequested, hideApproved;
  final bool Function(CollectionImage)? canDownload;
  final Future<List<CollectionImage>> Function()? loadNext;
  final Duration? slideDelay;
  final bool loop;

  @override
  State<PublicPhotoViewer> createState() => _PublicPhotoViewerState();
}

class _PublicPhotoViewerState extends State<PublicPhotoViewer> {
  late final _images = [...widget.images];
  late final _controller = PageController(initialPage: widget.initialIndex);
  late int _index = widget.initialIndex;
  Timer? _timer;
  final _pageFrame = FrameActionGate();
  int? _pendingIndex;
  bool _loading = false, _exhausted = false, _busy = false;
  bool get _playing => _timer != null;

  @override
  void initState() {
    super.initState();
    if (widget.slideDelay != null) _play();
  }

  @override
  void dispose() {
    _pageFrame.dispose();
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  Future<void> _nextPage() async {
    if (!mounted || _loading || _exhausted || widget.loadNext == null) return;
    setState(() => _loading = true);
    try {
      final rows = await widget.loadNext!();
      if (!mounted) return;
      final seen = _images.map((e) => e.id).toSet();
      final next = rows.where((e) => seen.add(e.id)).toList();
      setState(() {
        _images.addAll(next);
        _exhausted = next.isEmpty;
      });
    } catch (_) {
      if (mounted) {
        _pause();
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text("Could not load more photos. Tap next to retry."),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _play() {
    _timer?.cancel();
    _timer = Timer.periodic(
      widget.slideDelay ?? const Duration(milliseconds: 3200),
      (_) async {
        if (!mounted || _busy || _loading || !_controller.hasClients) return;
        if (_index >= _images.length - 1) await _nextPage();
        if (!mounted || !_controller.hasClients || !_playing) return;
        if (_index + 1 < _images.length) {
          await _controller.nextPage(
            duration: const Duration(milliseconds: 300),
            curve: Curves.easeOut,
          );
        } else if (widget.loop && _images.length > 1) {
          _controller.jumpToPage(0);
        } else {
          _pause();
        }
      },
    );
  }

  void _pause() {
    _timer?.cancel();
    _timer = null;
    if (mounted) setState(() {});
  }

  Future<void> _action(Future<void> Function(CollectionImage) action) async {
    if (!mounted || _busy) return;
    _pause();
    setState(() => _busy = true);
    try {
      await action(_images[_index]);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final photo = _images[_index];
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text(
          photo.displayName,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          if (widget.onBuy != null)
            IconButton(
              tooltip: 'Buy photo',
              onPressed: _busy ? null : () => _action(widget.onBuy!),
              icon: const Icon(Icons.shopping_bag_outlined),
            ),
          if ((widget.onPrintRequest != null && !photo.isVideo) ||
              widget.onHide != null)
            IconButton(
              tooltip: 'More photo options',
              icon: const Icon(Icons.more_horiz),
              onPressed: _busy
                  ? null
                  : () async {
                      _pause();
                      final action = await showGalleryPhotoActions(
                        context,
                        photoName: photo.displayName,
                        print: widget.onPrintRequest != null && !photo.isVideo,
                        hide: widget.onHide != null,
                        hidePending: widget.hideRequested.contains(photo.id),
                        hideApproved: widget.hideApproved.contains(photo.id),
                      );
                      if (!mounted) return;
                      if (action == GalleryPhotoAction.print &&
                          widget.onPrintRequest != null)
                        await _action(widget.onPrintRequest!);
                      if (action == GalleryPhotoAction.hide &&
                          widget.onHide != null)
                        await _action(widget.onHide!);
                    },
            ),
          if (widget.slideDelay != null)
            IconButton(
              tooltip: _playing ? 'Pause slideshow' : 'Play slideshow',
              icon: Icon(_playing ? Icons.pause : Icons.play_arrow),
              onPressed: () {
                if (_playing) {
                  _pause();
                } else {
                  setState(_play);
                }
              },
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: PageView.builder(
                controller: _controller,
                itemCount: _images.length,
                allowImplicitScrolling: true,
                onPageChanged: (index) {
                  _pendingIndex = index;
                  _pageFrame.schedule(() {
                    final next = _pendingIndex;
                    if (!mounted || next == null || next >= _images.length)
                      return;
                    setState(() => _index = next);
                    if (next >= _images.length - 3) unawaited(_nextPage());
                  });
                },
                itemBuilder: (_, index) {
                  final item = _images[index];
                  return item.isVideo
                      ? GalleryVideoPlayer(
                          key: ValueKey(item.id),
                          url: item.videoUrl,
                          active: index == _index,
                        )
                      : InteractiveViewer(
                          minScale: 1,
                          maxScale: 5,
                          child: Center(
                            child: AppNetworkImage(
                              url: item.viewerUrl,
                              previewUrl: item.gridUrl,
                              fit: BoxFit.contain,
                              placeholderColor: Colors.black,
                            ),
                          ),
                        );
                },
              ),
            ),
            if (_loading || _busy) const LinearProgressIndicator(minHeight: 2),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Text(
                '${_index + 1} / ${_images.length}',
                style: const TextStyle(color: Colors.white70),
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  IconButton(
                    tooltip: 'Previous photo',
                    color: Colors.white,
                    onPressed: _index == 0
                        ? null
                        : () => _controller.previousPage(
                            duration: const Duration(milliseconds: 220),
                            curve: Curves.easeOut,
                          ),
                    icon: const Icon(Icons.chevron_left),
                  ),
                  if (widget.onFavorite != null)
                    ValueListenableBuilder<Set<String>>(
                      valueListenable: widget.favoriteIds,
                      builder: (_, ids, _) => IconButton(
                        tooltip: ids.contains(photo.id)
                            ? 'Remove favorite'
                            : 'Add favorite',
                        color: ids.contains(photo.id)
                            ? Colors.amber
                            : Colors.white,
                        onPressed: _busy
                            ? null
                            : () => _action(widget.onFavorite!),
                        icon: Icon(
                          ids.contains(photo.id)
                              ? Icons.star
                              : Icons.star_border,
                        ),
                      ),
                    ),
                  if (widget.onDownload != null &&
                      widget.canDownload?.call(photo) == true)
                    IconButton(
                      tooltip: 'Download original',
                      color: Colors.white,
                      onPressed: _busy
                          ? null
                          : () => _action(widget.onDownload!),
                      icon: const Icon(Icons.download),
                    ),
                  if (widget.onShare != null)
                    IconButton(
                      tooltip: 'Share photo',
                      color: Colors.white,
                      onPressed: _busy ? null : () => _action(widget.onShare!),
                      icon: const Icon(Icons.share_outlined),
                    ),
                  IconButton(
                    tooltip: 'Next photo',
                    color: Colors.white,
                    onPressed:
                        _busy ||
                            (_index == _images.length - 1 &&
                                (_exhausted || widget.loadNext == null))
                        ? null
                        : () async {
                            if (_index == _images.length - 1) await _nextPage();
                            if (mounted &&
                                _controller.hasClients &&
                                _index < _images.length - 1)
                              await _controller.nextPage(
                                duration: const Duration(milliseconds: 220),
                                curve: Curves.easeOut,
                              );
                          },
                    icon: const Icon(Icons.chevron_right),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
