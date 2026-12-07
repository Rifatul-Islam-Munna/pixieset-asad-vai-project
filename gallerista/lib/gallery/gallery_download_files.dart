import 'package:gallerista/core/utils/frame_actions.dart';
import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:gal/gal.dart';
import 'package:share_plus/share_plus.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/core/utils/share_origin.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';

/// Downloads only server-authorized original files or delivery archives.
/// This client never attaches the photographer's JWT to a storage URL.
class GalleryDownloadFiles {
  static final _dio = Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 30),
      receiveTimeout: const Duration(minutes: 5),
    ),
  );

  static String archiveUrl(String deliveryUrl) {
    final token = deliveryToken(deliveryUrl);
    if (token == null)
      throw const FormatException('The download link is invalid.');
    return '${DioHelper.baseUrl}/public/collections/download-deliveries/$token/archive';
  }

  static String safeName(String name, String fallback) {
    final safe = name
        .split(RegExp(r'[/\\]'))
        .last
        .replaceAll(RegExp(r'[\x00-\x1f<>:"|?*]'), '_')
        .trim();
    return safe.isEmpty || safe == '.' || safe == '..' ? fallback : safe;
  }

  static Future<File> fetchFile(
    String url,
    String name, {
    required CancelToken cancelToken,
    void Function(int, int)? onProgress,
  }) async {
    final uri = Uri.tryParse(url);
    if (uri == null ||
        !['http', 'https'].contains(uri.scheme) ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty) {
      throw const FormatException('The download link is invalid.');
    }
    final directory = await Directory.systemTemp.createTemp(
      'gallerista-download-',
    );
    final file = File(
      '${directory.path}${Platform.pathSeparator}${safeName(name, 'gallery-file')}',
    );
    try {
      await _dio.download(
        url,
        file.path,
        cancelToken: cancelToken,
        onReceiveProgress: onProgress,
        deleteOnError: true,
      );
      if (!await file.exists() || await file.length() == 0)
        throw const FormatException('The downloaded file is empty.');
      return file;
    } catch (_) {
      await directory.delete(recursive: true).catchError((_) => directory);
      rethrow;
    }
  }

  static Future<bool> saveMedia(File file, {required bool video}) async {
    try {
      if (video) {
        await Gal.putVideo(file.path);
      } else {
        await Gal.putImage(file.path);
      }
      await file.parent.delete(recursive: true).catchError((_) => file.parent);
      return true;
    } catch (_) {
      return false;
    }
  }

  static Future<void> exportFile(BuildContext context, File file) async {
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path)],
        sharePositionOrigin: shareOrigin(context),
      ),
    );
  }
}

typedef GalleryFileFetcher =
    Future<File> Function(
      String url,
      String name, {
      required CancelToken cancelToken,
      void Function(int, int)? onProgress,
    });

class GalleryDownloadDialog extends StatefulWidget {
  const GalleryDownloadDialog({
    super.key,
    required this.url,
    required this.filename,
    this.onFailure,
    this.fetchFile = GalleryDownloadFiles.fetchFile,
  });
  final String url, filename;
  final void Function(String)? onFailure;
  final GalleryFileFetcher fetchFile;
  @override
  State<GalleryDownloadDialog> createState() => _GalleryDownloadDialogState();
}

class _GalleryDownloadDialogState extends State<GalleryDownloadDialog> {
  final _cancel = CancelToken();
  String _status = 'Preparing download...';
  String? _error;
  bool _closing = false;
  final _progressFrame = FrameActionGate();
  String? _nextStatus;
  @override
  void initState() {
    super.initState();
    _run();
  }

  @override
  void dispose() {
    _closing = true;
    _progressFrame.dispose();
    _cancel.cancel();
    super.dispose();
  }

  bool get _canFinish =>
      mounted && !_closing && ModalRoute.of(context)?.isActive == true;
  void _finish([File? file]) {
    if (!_canFinish) return;
    _closing = true;
    _cancel.cancel();
    final route = ModalRoute.of(context)!;
    final navigator = route.navigator!;
    if (route.isCurrent) {
      navigator.pop(file);
    } else {
      navigator.removeRoute(route, file);
    }
  }

  Future<void> _run() async {
    try {
      final file = await widget.fetchFile(
        widget.url,
        widget.filename,
        cancelToken: _cancel,
        onProgress: (received, total) {
          if (!mounted || _closing) return;
          _nextStatus = total > 0
              ? '${(received * 100 / total).floor()}%'
              : '${(received / (1024 * 1024)).toStringAsFixed(1)} MB downloaded';
          _progressFrame.schedule(() {
            if (mounted &&
                !_closing &&
                _nextStatus != null &&
                _status != _nextStatus)
              setState(() => _status = _nextStatus!);
          });
        },
      );
      if (_canFinish) {
        _finish(file);
      } else {
        await file.delete().catchError((_) => file);
      }
    } catch (e) {
      if (!mounted || _closing) return;
      if (e is DioException && CancelToken.isCancel(e)) {
        _finish();
        return;
      }
      setState(
        () => _error =
            'Could not download the file. Check your connection and try again.',
      );
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: false,
    child: AlertDialog(
      title: Text(_error == null ? 'Downloading' : 'Download interrupted'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_error == null) const LinearProgressIndicator(),
          const SizedBox(height: 12),
          Text(_error ?? _status),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () {
            if (_error != null) widget.onFailure?.call(_error!);
            _finish();
          },
          child: Text(_error == null ? 'Cancel download' : 'Close'),
        ),
      ],
    ),
  );
}
