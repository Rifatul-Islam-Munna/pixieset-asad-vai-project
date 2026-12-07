import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/pages/galleries/gallery_masonry_grid.dart';
import 'package:gallerista/pages/galleries/gallery_photo_actions.dart';
import 'package:gallerista/pages/galleries/public_photo_viewer.dart';

void main() {
  test('masonry uses natural photo proportions and safe video fallback', () {
    expect(
      galleryPhotoAspect(
        const CollectionImage(id: 'p', url: '', width: 800, height: 1200),
      ),
      2 / 3,
    );
    expect(
      galleryPhotoAspect(
        const CollectionImage(id: 'l', url: '', width: 1200, height: 600),
      ),
      2,
    );
    expect(
      galleryPhotoAspect(
        const CollectionImage(id: 'v', url: '', mediaType: 'video'),
      ),
      16 / 9,
    );
    expect(
      galleryPhotoAspect(
        const CollectionImage(id: 'unknown', url: '', width: 0, height: 0),
      ),
      isNull,
    );
  });
  for (final width in [320.0, 390.0, 768.0]) {
    testWidgets(
      'masonry lays out natural sizes without gaps at ${width.toInt()}px',
      (tester) async {
        tester.view.physicalSize = Size(width, 700);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final photos = List.generate(
          120,
          (i) => CollectionImage(
            id: 'p$i',
            url: '',
            originalName: 'Photo $i',
            width: i == 0 ? 600 : 1200,
            height: i == 0 ? 1200 : 600,
          ),
        );
        int? opened;
        var built = 0;
        final columns = width >= 600 ? 4 : 2;
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: CustomScrollView(
                slivers: [
                  GalleryMasonryGrid(
                    columns: columns,
                    gap: 4,
                    photos: photos,
                    itemBuilder: (context, i) {
                      built++;
                      return GalleryPhotoTile(
                        key: ValueKey('tile-$i'),
                        photo: photos[i],
                        memCacheWidth: 320,
                        onOpen: () => opened = i,
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        final portrait = tester.getRect(find.byKey(const ValueKey('tile-0')));
        final landscape = tester.getRect(find.byKey(const ValueKey('tile-1')));
        final next = tester.getRect(find.byKey(ValueKey('tile-$columns')));
        expect(portrait.height, closeTo(portrait.width * 2, 0.1));
        expect(landscape.height, closeTo(landscape.width / 2, 0.1));
        expect(next.top, closeTo(landscape.bottom + 4, 0.1));
        expect(next.left, closeTo(landscape.left, 0.1));
        expect(built, lessThan(120));
        expect(find.byTooltip('Download photo'), findsNothing);
        expect(find.byTooltip('Download original'), findsNothing);
        await tester.tapAt(landscape.center);
        await tester.pumpAndSettle();
        expect(opened, 1);
        expect(find.byTooltip('Add favorite'), findsNothing);
        expect(find.byTooltip('Remove favorite'), findsNothing);
        expect(find.byTooltip('More photo options'), findsNothing);
        expect(find.byType(IconButton), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets('all photo actions remain available inside the opened viewer', (
    tester,
  ) async {
    final favorites = ValueNotifier<Set<String>>({});
    addTearDown(favorites.dispose);
    String? hidden, downloaded, shared, bought;
    const photo = CollectionImage(id: 'p', url: '', originalName: 'Photo');
    await tester.pumpWidget(
      MaterialApp(
        home: PublicPhotoViewer(
          images: const [photo],
          initialIndex: 0,
          favoriteIds: favorites,
          onFavorite: (p) async {
            favorites.value = {p.id};
          },
          onDownload: (p) async {
            downloaded = p.id;
          },
          canDownload: (_) => true,
          onShare: (p) async {
            shared = p.id;
          },
          onBuy: (p) async {
            bought = p.id;
          },
          onHide: (p) async {
            hidden = p.id;
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add favorite'));
    await tester.pumpAndSettle();
    expect(favorites.value, {'p'});
    expect(find.byTooltip('Remove favorite'), findsOneWidget);
    await tester.tap(find.byTooltip('Download original'));
    await tester.pumpAndSettle();
    expect(downloaded, 'p');
    await tester.tap(find.byTooltip('Share photo'));
    await tester.pumpAndSettle();
    expect(shared, 'p');
    await tester.tap(find.byTooltip('Buy photo'));
    await tester.pumpAndSettle();
    expect(bought, 'p');
    await tester.tap(find.byTooltip('More photo options'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Request hide'));
    await tester.pumpAndSettle();
    expect(hidden, 'p');
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets(
    'photo sheet distinguishes pending from approved privacy requests',
    (tester) async {
      GalleryPhotoAction? action;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => Column(
                children: [
                  TextButton(
                    onPressed: () async {
                      action = await showGalleryPhotoActions(
                        context,
                        photoName: 'Photo',
                        hidePending: true,
                      );
                    },
                    child: const Text('Pending'),
                  ),
                  TextButton(
                    onPressed: () async {
                      action = await showGalleryPhotoActions(
                        context,
                        photoName: 'Photo',
                        hideApproved: true,
                      );
                    },
                    child: const Text('Approved'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Pending'));
      await tester.pumpAndSettle();
      expect(find.text('Waiting for photographer approval'), findsOneWidget);
      await tester.tap(find.text('Cancel hide request'));
      await tester.pumpAndSettle();
      expect(action, GalleryPhotoAction.hide);
      await tester.tap(find.text('Approved'));
      await tester.pumpAndSettle();
      expect(find.text('Hide request approved'), findsOneWidget);
      final tile = tester.widget<ListTile>(
        find.ancestor(
          of: find.text('Hide request approved'),
          matching: find.byType(ListTile),
        ),
      );
      expect(tile.enabled, isFalse);
    },
  );
}
