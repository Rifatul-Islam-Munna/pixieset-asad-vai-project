import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/pages/settings_part2_pages.dart';
import 'package:gallerista/pages/galleries/gallery_video_player.dart';
import 'package:video_player/video_player.dart';
// Tests intentionally fake the platform implementation of the existing video_player dependency.
// ignore: depend_on_referenced_packages
import 'package:video_player_platform_interface/video_player_platform_interface.dart';
import 'dart:async';
import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/gallery_download_files.dart';

void main() {
  testWidgets('canceling a download never pops the gallery below it', (
    tester,
  ) async {
    final nav = GlobalKey<NavigatorState>();
    var completed = 0;
    await tester.pumpWidget(
      MaterialApp(
        navigatorKey: nav,
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => Scaffold(
                    body: Builder(
                      builder: (context) => TextButton(
                        onPressed: () async {
                          await showDialog<File>(
                            context: context,
                            barrierDismissible: false,
                            builder: (_) => GalleryDownloadDialog(
                              url: 'https://example.test/photo.jpg',
                              filename: 'photo.jpg',
                              fetchFile:
                                  (
                                    url,
                                    name, {
                                    required cancelToken,
                                    onProgress,
                                  }) async {
                                    final error = await cancelToken.whenCancel;
                                    throw error;
                                  },
                            ),
                          );
                          completed++;
                        },
                        child: const Text('Download photo'),
                      ),
                    ),
                  ),
                ),
              ),
              child: const Text('Open gallery'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open gallery'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Download photo'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Cancel download'));
    await tester.pump();
    await tester.pumpAndSettle();
    expect(completed, 1);
    expect(find.text('Download photo'), findsOneWidget);
    expect(nav.currentState!.canPop(), isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'People search ignores older API responses and updates only latest rows',
    (tester) async {
      dotenv.loadFromString(envString: 'API_URL=https://example.test');
      DioHelper.init();
      final dio = DioHelper.dio;
      dio.interceptors.clear();
      final pending =
          <
            String,
            ({RequestOptions request, RequestInterceptorHandler handler})
          >{};
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (req, handler) {
            pending[req.queryParameters['search']?.toString() ?? ''] = (
              request: req,
              handler: handler,
            );
          },
        ),
      );
      void reply(String query, String name) {
        final p = pending.remove(query)!;
        p.handler.resolve(
          Response(
            requestOptions: p.request,
            statusCode: 200,
            data: {
              'data': {
                'items': [
                  {'identityKey': name, 'name': name, 'imageCount': 3},
                ],
                'total': 1,
                'hasNext': false,
              },
            },
          ),
        );
      }

      await tester.pumpWidget(const MaterialApp(home: PeoplePage()));
      for (var i = 0; i < 10 && !pending.containsKey(''); i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
      expect(pending.containsKey(''), isTrue);
      await tester.enterText(find.byType(TextField), 'old');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump();
      await tester.enterText(find.byType(TextField), 'new');
      await tester.pump(const Duration(milliseconds: 400));
      for (var i = 0; i < 10 && !pending.containsKey('new'); i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
      expect(pending.keys, containsAll(['', 'old', 'new']));
      reply('new', 'Newest person');
      await tester.pumpAndSettle();
      expect(find.text('Newest person'), findsOneWidget);
      reply('old', 'Older person');
      reply('', 'Initial person');
      await tester.pumpAndSettle();
      expect(find.text('Newest person'), findsOneWidget);
      expect(find.text('Older person'), findsNothing);
      expect(find.text('Initial person'), findsNothing);
      await tester.tap(find.text('Newest person'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'Renamed');
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();
      final rename = pending.remove('')!;
      await tester.pumpWidget(const SizedBox.shrink());
      rename.handler.resolve(
        Response(
          requestOptions: rename.request,
          statusCode: 200,
          data: {'data': {}},
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'video URL replacement and rapid pause/play release only the old controller',
    (tester) async {
      final original = VideoPlayerPlatform.instance;
      final platform = _DelayedVideoPlatform();
      VideoPlayerPlatform.instance = platform;
      addTearDown(() {
        VideoPlayerPlatform.instance = original;
      });
      String url = 'https://example.test/first.mp4';
      bool active = true;
      late StateSetter refresh;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, set) {
                refresh = set;
                return GalleryVideoPlayer(
                  url: url,
                  active: active,
                  posterBuilder: (_) => const SizedBox.expand(),
                );
              },
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 30));
      expect(platform.created.length, 1);
      refresh(() => url = 'https://example.test/second.mp4');
      await tester.pump();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 30));
      expect(platform.created.length, 2);
      for (var i = 0; i < 10 && !platform.disposed.contains(0); i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
      await tester.runAsync(() async {
        await Future<void>.delayed(const Duration(milliseconds: 20));
      });
      await tester.pump();
      expect(platform.disposed, contains(0));
      platform.ready(1);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 30));
      expect(find.byType(VideoPlayer), findsOneWidget);
      expect(platform.played, contains(1));
      refresh(() => active = false);
      await tester.pump();
      await tester.pump();
      refresh(() => active = true);
      await tester.pump();
      await tester.pump();
      expect(platform.paused, contains(1));
      expect(platform.played.last, 1);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
      await tester.pump(const Duration(seconds: 4));
      for (var i = 0; i < 10 && !platform.disposed.contains(1); i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
      await tester.runAsync(() async {
        await Future<void>.delayed(const Duration(milliseconds: 20));
      });
      await tester.pump();
      expect(platform.disposed, containsAll([0, 1]));
      expect(platform.disposed.length, 2);
      expect(tester.takeException(), isNull);
    },
  );
}

class _DelayedVideoPlatform extends VideoPlayerPlatform {
  final created = <String>[];
  final disposed = <int>[], played = <int>[], paused = <int>[];
  final streams = <int, StreamController<VideoEvent>>{};
  @override
  Future<void> init() async {}
  @override
  Future<int?> createWithOptions(VideoCreationOptions options) async {
    final id = created.length;
    created.add(options.dataSource.uri ?? '');

    streams[id] = StreamController<VideoEvent>.broadcast(sync: true);
    return id;
  }

  void ready(int id) => streams[id]!.add(
    VideoEvent(
      eventType: VideoEventType.initialized,
      size: const Size(160, 90),
      duration: const Duration(seconds: 10),
    ),
  );
  @override
  Stream<VideoEvent> videoEventsFor(int id) => streams[id]!.stream;
  @override
  Future<void> dispose(int id) async {
    disposed.add(id);
    await streams[id]?.close();
  }

  @override
  Future<void> play(int id) async {
    played.add(id);
  }

  @override
  Future<void> pause(int id) async {
    paused.add(id);
  }

  @override
  Future<void> setLooping(int id, bool looping) async {}
  @override
  Future<void> setVolume(int id, double volume) async {}
  @override
  Future<void> setPlaybackSpeed(int id, double speed) async {}
  @override
  Future<void> setMixWithOthers(bool mix) async {}
  @override
  Future<void> setPreventsDisplaySleepDuringVideoPlayback(
    int id,
    bool value,
  ) async {}
  @override
  Future<void> seekTo(int id, Duration position) async {}
  @override
  Future<Duration> getPosition(int id) async => Duration.zero;
  @override
  Widget buildViewWithOptions(VideoViewOptions options) =>
      const ColoredBox(color: Colors.black);
}
