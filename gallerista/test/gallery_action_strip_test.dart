import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/pages/galleries/gallery_action_strip.dart';

void main() {
  for (final width in [320.0, 390.0, 768.0]) {
    testWidgets(
      'one-line actions and separate scrolling categories at ${width.toInt()}px',
      (tester) async {
        tester.view.physicalSize = Size(width, 700);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        String? tapped;
        String selected = '__all__';
        final labels = [
          'Find me',
          'Faces',
          'Favorites (0)',
          'Download',
          'Share',
          'Slideshow',
          'Print Store',
          'Cart (0)',
        ];
        final sets = List.generate(
          12,
          (i) => CollectionSet(id: '$i', name: 'Category ${i + 1}'),
        );
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: StatefulBuilder(
                builder: (context, update) => Column(
                  children: [
                    GalleryActionStrip(
                      children: [
                        for (final label in labels)
                          GalleryActionButton(
                            icon: Icons.star_outline,
                            label: label,
                            onPressed: () => tapped = label,
                          ),
                      ],
                    ),
                    GalleryCategoryStrip(
                      sets: sets,
                      selected: selected,
                      onSelect: (id) => update(() => selected = id),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        final action = find.byKey(
          const PageStorageKey('gallery-action-scroll'),
        );
        final category = find.byKey(
          const PageStorageKey('gallery-category-scroll'),
        );
        expect(tester.getSize(action).height, 56);
        expect(tester.getSize(category).height, 50);
        expect(tester.getBottomLeft(action).dy, tester.getTopLeft(category).dy);
        final actionScroll = find.descendant(
          of: action,
          matching: find.byType(Scrollable),
        );
        final categoryScroll = find.descendant(
          of: category,
          matching: find.byType(Scrollable),
        );
        expect(
          tester.state<ScrollableState>(actionScroll).position.maxScrollExtent,
          greaterThan(0),
        );
        for (
          var i = 0;
          i < 15 && find.text('Cart (0)').hitTestable().evaluate().isEmpty;
          i++
        ) {
          await tester.drag(action, Offset(-width * .70, 0));
          await tester.pumpAndSettle();
        }
        expect(find.text('Cart (0)').hitTestable(), findsOneWidget);
        await tester.tap(find.text('Cart (0)'));
        await tester.pumpAndSettle();
        expect(tapped, 'Cart (0)');
        expect(
          tester.state<ScrollableState>(categoryScroll).position.pixels,
          0,
        );
        for (
          var i = 0;
          i < 15 && find.text('Category 12').hitTestable().evaluate().isEmpty;
          i++
        ) {
          await tester.drag(category, Offset(-width * .70, 0));
          await tester.pumpAndSettle();
        }
        expect(find.text('Category 12').hitTestable(), findsOneWidget);
        await tester.tap(find.text('Category 12'));
        await tester.pumpAndSettle();
        expect(selected, '11');
        expect(tester.takeException(), isNull);
      },
    );
  }

  test('owner access is confirmed for the exact requested gallery', () {
    expect(
      () => PublicGalleryApi.verifyOwnerPreview({
        '_id': 'gallery',
        'ownerPreview': true,
      }, 'gallery'),
      returnsNormally,
    );
    expect(
      () => PublicGalleryApi.verifyOwnerPreview({
        '_id': 'other',
        'ownerPreview': true,
      }, 'gallery'),
      throwsFormatException,
    );
    expect(
      () => PublicGalleryApi.verifyOwnerPreview({'_id': 'gallery'}, 'gallery'),
      throwsFormatException,
    );
  });

  test(
    'guest stays locked while authenticated owner preview exposes configured tools',
    () {
      const collection = Collection(id: 'gallery', name: 'Test');
      final data = {
        '_id': 'gallery',
        'planCapabilities': {
          'aiFaceSearch': true,
          'advancedFaceSearch': true,
          'downloads': true,
          'store': true,
        },
        'settings': {
          'store': {'enabled': true},
        },
      };
      final guest = PublicGallery(
        collection: collection,
        images: [],
        hasMore: false,
        pinRequired: true,
        emailRequired: false,
        raw: data,
      );
      final owner = PublicGallery(
        collection: collection,
        images: [],
        hasMore: false,
        pinRequired: false,
        emailRequired: false,
        raw: {...data, 'ownerPreview': true},
      );
      expect(guest.locked, isTrue);
      expect(owner.locked, isFalse);
      expect(owner.displayFeatures.faceSearch, isTrue);
      expect(owner.displayFeatures.buyPhoto, isTrue);
      expect(owner.features.downloadPin, isFalse);
      expect(owner.features.paidStore, isFalse);
    },
  );
}
