import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/core/utils/frame_actions.dart';
import 'package:gallerista/core/utils/screen_guard.dart';
import 'package:gallerista/gallery/gallery_fonts.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/pages/galleries/gallery_masonry_grid.dart';
import 'package:gallerista/pages/galleries/gallery_dialogs.dart';
import 'package:gallerista/pages/public_gallery_page.dart';

void main() {
  testWidgets('dialog text input survives dismiss animation', (tester) async {
    String? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                result = await promptText(context, title: 'Rename gallery');
              },
              child: const Text('Open prompt'),
            ),
          ),
        ),
      ),
    );
    for (var i = 0; i < 5; i++) {
      await tester.tap(find.text('Open prompt'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Renamed $i');
      await tester.tap(find.text('Save'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(tester.takeException(), isNull);
      await tester.pumpAndSettle();
      expect(result, 'Renamed $i');
    }
    expect(tester.takeException(), isNull);
  });

  testWidgets('frame callbacks coalesce and cannot run after owner disposal', (
    tester,
  ) async {
    final gate = FrameActionGate();
    var calls = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: LayoutBuilder(
          builder: (context, constraints) {
            gate.schedule(() {
              expect(
                SchedulerBinding.instance.schedulerPhase,
                SchedulerPhase.postFrameCallbacks,
              );
              calls++;
            });
            gate.schedule(() => calls += 100);
            return const SizedBox();
          },
        ),
      ),
    );
    expect(calls, 1);
    gate.schedule(() => calls++);
    gate.dispose();
    await tester.pump();
    expect(calls, 1);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'native font updates retain mounted text field and inherited theme',
    (tester) async {
      final bytes = await rootBundle.load('assets/cover_fonts/GFSDidot.ttf');
      final url =
          'data:font/ttf;base64,${base64Encode(bytes.buffer.asUint8List())}';
      final loaded = await tester.runAsync(() => GalleryFontLibrary.load(url));
      expect(loaded, isNotNull);
      GalleryFontChoice choice = const GalleryFontChoice('Noto Sans', '');
      late StateSetter update;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, refresh) {
                update = refresh;
                return GalleryFontScope(
                  choice: choice,
                  base: const TextStyle(fontFamily: 'GalleryNotoSans'),
                  text: 'Gallery',
                  builder: (context, style, _) => Theme(
                    data: Theme.of(context).copyWith(
                      textTheme: Theme.of(
                        context,
                      ).textTheme.apply(fontFamily: style.fontFamily),
                    ),
                    child: const TextField(key: ValueKey('stable-field')),
                  ),
                );
              },
            ),
          ),
        ),
      );
      await tester.enterText(
        find.byKey(const ValueKey('stable-field')),
        'Keep this text',
      );
      final state = tester.state(find.byType(EditableText));
      for (final next in [
        GalleryFontChoice('Uploaded Didot', url),
        const GalleryFontChoice('Inter', ''),
        GalleryFontChoice('Uploaded Didot', url),
        const GalleryFontChoice('GFS Didot', ''),
      ]) {
        update(() => choice = next);
        await tester.pump();
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));
        expect(tester.state(find.byType(EditableText)), same(state));
        expect(
          tester
              .widget<EditableText>(find.byType(EditableText))
              .controller
              .text,
          'Keep this text',
        );
        expect(tester.takeException(), isNull);
      }
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
      await tester.pump();
    },
  );

  testWidgets('masonry safely replaces, reorders and appends while scrolled', (
    tester,
  ) async {
    final scroll = ScrollController();
    addTearDown(scroll.dispose);
    final original = List.generate(
      80,
      (i) => CollectionImage(
        id: 'p$i',
        url: '',
        width: i.isEven ? 500 : 1200,
        height: i.isEven ? 1100 : 600,
      ),
    );
    List<CollectionImage> photos = original;
    late StateSetter update;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, refresh) {
              update = refresh;
              return CustomScrollView(
                controller: scroll,
                slivers: [
                  GalleryMasonryGrid(
                    columns: 2,
                    gap: 4,
                    photos: photos,
                    itemBuilder: (_, i) => GalleryPhotoTile(
                      photo: photos[i],
                      memCacheWidth: 320,
                      onOpen: () {},
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
    for (var i = 0; i < 8; i++) {
      if (scroll.hasClients)
        scroll.jumpTo(scroll.position.maxScrollExtent.clamp(0, 600).toDouble());
      await tester.pump();
      update(
        () => photos = i.isEven
            ? original.reversed.take(24).toList()
            : [
                ...original,
                CollectionImage(
                  id: 'extra$i',
                  url: '',
                  width: 400,
                  height: 600,
                ),
              ],
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 30));
      expect(tester.takeException(), isNull);
    }
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets(
    'rapid protected route transitions release guards without rebuilding disposed widgets',
    (tester) async {
      expect(ScreenGuard.activeCount, 0);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => ProtectedScreen(
                      child: Scaffold(
                        appBar: AppBar(title: const Text('Protected gallery')),
                        body: const Text('Gallery'),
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
      for (var i = 0; i < 6; i++) {
        await tester.tap(find.text('Open gallery'));
        await tester.pumpAndSettle();
        expect(ScreenGuard.activeCount, 1);
        ScreenGuard.recording.value = true;
        await tester.pump();
        tester.state<NavigatorState>(find.byType(Navigator)).pop();
        await tester.pumpAndSettle();
        expect(ScreenGuard.activeCount, 0);
        await tester.pump();
        expect(ScreenGuard.recording.value, isFalse);
        expect(tester.takeException(), isNull);
      }
    },
  );

  testWidgets(
    'owner gallery navigation and category changes tolerate delayed API results',
    (tester) async {
      dotenv.loadFromString(envString: 'API_URL=https://example.test');
      DioHelper.init();
      final dio = DioHelper.dio;
      dio.interceptors.clear();
      final pending = <RequestInterceptorHandler>[];
      final requests = <RequestOptions>[];
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (req, handler) {
            requests.add(req);
            pending.add(handler);
          },
        ),
      );
      void respond() {
        while (pending.isNotEmpty) {
          final req = requests.removeAt(0), handler = pending.removeAt(0);
          final set = req.queryParameters['setId']?.toString() ?? 'highlights';
          final photos = List.generate(
            22,
            (i) => {
              '_id': '$set-$i',
              'url': '',
              'width': i.isEven ? 600 : 1200,
              'height': i.isEven ? 1000 : 600,
              'setId': set,
              'originalName': 'Photo $i',
            },
          );
          handler.resolve(
            Response(
              requestOptions: req,
              statusCode: 200,
              data: {
                'data': {
                  '_id': 'gallery',
                  'name': 'Test owner gallery',
                  'slug': 'event',
                  'status': 'published',
                  'ownerPreview': true,
                  'coverImage': '',
                  'sets': [
                    {'id': 'highlights', 'name': 'Featured'},
                    {'id': 'second', 'name': 'Second'},
                  ],
                  'settings': {
                    'access': {'pinRequired': false, 'pinAuthorized': true},
                    'preferences': {'filenameDisplay': 'hide'},
                  },
                  'design': {'coverFontName': 'GFS Didot'},
                  'imagesPage': {
                    'items': photos,
                    'total': photos.length,
                    'limit': 60,
                    'offset': 0,
                    'hasMore': false,
                  },
                },
              },
            ),
          );
        }
      }

      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) => const PublicGalleryPage(
                      link: GalleryLink(site: 'studio', slug: 'event'),
                      ownerPreviewId: 'gallery',
                    ),
                  ),
                ),
                child: const Text('Preview gallery'),
              ),
            ),
          ),
        ),
      );
      for (var i = 0; i < 4; i++) {
        await tester.tap(find.text('Preview gallery'));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 350));
        expect(pending, isNotEmpty);
        respond();
        await tester.pump();
        await tester.pumpAndSettle();
        expect(find.text('Owner preview'), findsOneWidget);
        await tester.tap(find.byTooltip('View photos'));
        await tester.pumpAndSettle();
        final second = find.text('Second');
        if (second.hitTestable().evaluate().isEmpty) {
          await tester.ensureVisible(second);
          await tester.pumpAndSettle();
        }
        expect(second.hitTestable(), findsOneWidget);
        await tester.tap(second);
        for (var n = 0; n < 8 && pending.isEmpty; n++) {
          await tester.pump(const Duration(milliseconds: 50));
        }
        expect(pending, isNotEmpty);
        if (i.isEven) {
          // Route goes away while its request is still outstanding.
          await tester.pageBack();
          await tester.pumpAndSettle();
          respond();
          await tester.pump();
        } else {
          respond();
          await tester.pump();
          await tester.pumpAndSettle();
          await tester.pageBack();
          await tester.pumpAndSettle();
        }
        expect(tester.takeException(), isNull);
        expect(find.text('Preview gallery'), findsOneWidget);
      }
    },
  );
}
