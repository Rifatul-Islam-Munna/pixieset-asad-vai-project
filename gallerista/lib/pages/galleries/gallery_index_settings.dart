import 'package:gallerista/core/utils/frame_actions.dart';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/core/network/api_error.dart';
import 'package:gallerista/core/utils/app_toast.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/pages/galleries/gallery_dialogs.dart';

class GalleryIndexSettings extends StatefulWidget {
  const GalleryIndexSettings({
    super.key,
    required this.collectionId,
    required this.canReindex,
    required this.cacheStatus,
    this.cacheReadyAt,
  });
  final String collectionId, cacheStatus;
  final String? cacheReadyAt;
  final bool canReindex;
  @override
  State<GalleryIndexSettings> createState() => _GalleryIndexSettingsState();
}

class _GalleryIndexSettingsState extends State<GalleryIndexSettings> {
  Map<String, dynamic>? _progress;
  Timer? _timer;
  TabController? _tabs;
  final _loadFrame = FrameActionGate();
  bool _busy = false, _requesting = false;
  String? _error;
  int get total => _progress?['totalImages'] as int? ?? 0;
  int get indexed => _progress?['indexedImages'] as int? ?? 0;
  bool get active => _progress?['indexing'] == true;
  DateTime? get nextAllowed =>
      DateTime.tryParse(_progress?['nextAllowedAt']?.toString() ?? '');
  bool get cooling => nextAllowed?.isAfter(DateTime.now()) == true;
  @override
  void initState() {
    super.initState();
    _loadFrame.schedule(() {
      if (mounted) _load();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final tabs = DefaultTabController.maybeOf(context);
    if (!identical(tabs, _tabs)) {
      _tabs?.removeListener(_tabChanged);
      _tabs = tabs;
      _tabs?.addListener(_tabChanged);
    }
  }

  void _tabChanged() {
    if (_tabs?.index != 0) {
      _timer?.cancel();
      return;
    }
    if (_tabs?.indexIsChanging == true || _busy || _requesting) return;
    if (_progress == null || active || cooling) {
      _loadFrame.schedule(() {
        if (mounted) _load();
      });
    }
  }

  @override
  void dispose() {
    _loadFrame.dispose();
    _tabs?.removeListener(_tabChanged);
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    if (_busy || _requesting || !mounted || (_tabs?.index ?? 0) != 0) return;
    _timer?.cancel();
    setState(() => _busy = true);
    try {
      final response = await DioHelper.dio.get(
        '/collections/${widget.collectionId}/face-reindex-status',
      );
      final data = galleryMap(galleryMap(response.data)['data']);
      final countKeys = [
        'totalImages',
        'indexedImages',
        'missingImages',
        'retryingImages',
        'failedImages',
      ];
      if (data['collectionId'] != widget.collectionId ||
          data['indexing'] is! bool ||
          countKeys.any((k) => data[k] is! int || (data[k] as int) < 0) ||
          (data['skippedImages'] != null &&
              (data['skippedImages'] is! int ||
                  (data['skippedImages'] as int) < 0 ||
                  data['skippedImages'] > data['missingImages'])) ||
          data['indexedImages'] + data['missingImages'] !=
              data['totalImages']) {
        throw const FormatException('Invalid indexing progress.');
      }
      if (mounted)
        setState(() {
          _progress = data;
          _error = null;
        });
    } catch (e) {
      if (mounted)
        setState(() => _error = galleryActionError(e, ApiError.message(e)));
    } finally {
      if (mounted) {
        setState(() => _busy = false);
        // Only poll an active job while this settings page is visible.
        if (active &&
            ModalRoute.of(context)?.isCurrent == true &&
            (_tabs?.index ?? 0) == 0)
          _timer = Timer(const Duration(seconds: 3), _load);
      }
    }
  }

  Future<void> _reindex() async {
    if (!widget.canReindex ||
        _busy ||
        _requesting ||
        cooling ||
        _progress == null)
      return;
    final confirmed = await confirmAction(
      context,
      title: active ? 'Restart face indexing?' : 'Re-index faces?',
      message:
          'The old face index will be rebuilt in the background. Original photos are not deleted.',
      confirmLabel: active ? 'Restart' : 'Re-index',
      destructive: false,
    );
    if (!confirmed || !mounted) return;
    _timer?.cancel();
    setState(() => _requesting = true);
    try {
      await DioHelper.dio.post(
        '/collections/${widget.collectionId}/reindex-faces',
        data: {},
      );
      if (mounted) AppToast.success('Face re-index queued');
    } catch (e) {
      if (mounted) AppToast.error(ApiError.message(e));
    } finally {
      if (mounted) {
        setState(() => _requesting = false);
        await _load();
      }
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Text(
                        'Face search index',
                        style: TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Refresh indexing status',
                      onPressed: _busy || _requesting ? null : _load,
                      icon: const Icon(Icons.refresh),
                    ),
                  ],
                ),
                if (_busy && _progress == null) const LinearProgressIndicator(),
                if (_progress != null) ...[
                  Text(
                    '${_progress!['status'] == 'completed'
                        ? ((_progress!['skippedImages'] ?? 0) > 0 ? 'Finished with skipped photos' : 'Indexed')
                        : _progress!['status'] == ''
                        ? 'Ready'
                        : _progress!['status']}  -  $indexed / $total photos',
                  ),
                  const SizedBox(height: 8),
                  LinearProgressIndicator(
                    value: total > 0
                        ? indexed / total
                        : active
                        ? 0
                        : 1,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Missing: ${_progress!['missingImages']}  |  Retrying: ${_progress!['retryingImages']}  |  Failed: ${_progress!['failedImages']}',
                  ),
                  if ((_progress!['skippedImages'] ?? 0) > 0)
                    Text(
                      'Skipped oversized photos: ${_progress!['skippedImages']}. Indexing will retry when a resized preview is available.',
                    ),
                  if (cooling)
                    Text('Available again: ${nextAllowed!.toLocal()}'),
                  if (_progress!['cooldownMinutes'] != null)
                    Text('Cooldown: ${_progress!['cooldownMinutes']} minutes'),
                ],
                if (_error != null)
                  Text(
                    _error!,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                if (!widget.canReindex)
                  const Text('Advanced Face Search is required to re-index.'),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed:
                      !widget.canReindex ||
                          _busy ||
                          _requesting ||
                          cooling ||
                          _progress == null
                      ? null
                      : _reindex,
                  icon: const Icon(Icons.sync),
                  label: Text(
                    _requesting
                        ? 'Queuing...'
                        : cooling
                        ? 'Re-index locked'
                        : active
                        ? 'Restart re-index'
                        : 'Re-index faces',
                  ),
                ),
              ],
            ),
          ),
        ),
        Card(
          child: ListTile(
            leading: Icon(
              widget.cacheStatus == 'ready'
                  ? Icons.check_circle_outline
                  : Icons.bolt_outlined,
            ),
            title: const Text('Photo optimization'),
            subtitle: Text(
              widget.cacheStatus == 'ready'
                  ? 'Optimized delivery ready'
                  : 'Preparing optimized images in the background. Your gallery stays available.',
            ),
          ),
        ),
      ],
    ),
  );
}
