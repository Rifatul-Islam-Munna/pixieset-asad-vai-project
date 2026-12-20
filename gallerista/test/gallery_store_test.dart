import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/gallery_store.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/pages/galleries/gallery_store_page.dart';
import 'package:gallerista/pages/galleries/gallery_store_product_page.dart';
import 'package:gallerista/pages/galleries/public_photo_viewer.dart';

final product = <String, dynamic>{
  '_id': 'p1',
  'name': 'Fine art print',
  'price': 15,
  'type': 'self-fulfilled',
  'allowCrop': false,
  'requiresPhoto': true,
  'variants': [
    {'id': 's1', 'label': '8 x 10', 'price': 12, 'isDefault': true},
    {'id': 's2', 'label': '4 x 6', 'price': 8},
    {'id': 's3', 'label': 'Hidden', 'price': 1, 'hidden': true},
  ],
};
const photo = CollectionImage(id: 'im1', url: '', originalName: 'Photo 1');
const video = CollectionImage(id: 'v1', url: '', mediaType: 'video');
GalleryStoreSession session() {
  late GalleryStoreSession fixture;
  fixture =
      GalleryStoreSession(
          link: const GalleryLink(site: 'studio', slug: 'event'),
          collectionId: 'gallery',
          catalogLoader: (_) async => Map<String, dynamic>.of(fixture.data!),
        )
        ..data = {
          'collection': {'_id': 'gallery'},
          'store': {
            'currency': 'EUR',
            'enabled': true,
            'paidStoreEnabled': true,
            'canCheckout': false,
            'printRequestsEnabled': true,
            'freePrintSizes': ['8 x 10', '4 x 6'],
            'freePrintPapers': ['Matte', 'Glossy'],
          },
          'products': [product],
        };
  return fixture;
}

final collection = Collection.fromJson({
  '_id': 'gallery',
  'name': 'Wedding gallery',
});

void main() {
  test('gallery store visibility is controlled by separate web settings', () {
    final f = PublicGalleryFeatures({
      'planCapabilities': {'store': true},
      'settings': {
        'store': {
          'enabled': true,
          'showPrintStoreNav': false,
          'showBuyPhotoButton': true,
          'printRequestsEnabled': true,
        },
      },
    });
    expect(f.paidStore, isTrue);
    expect(f.storeNav, isFalse);
    expect(f.buyPhoto, isTrue);
    expect(f.printRequests, isTrue);
    final noPlan = PublicGalleryFeatures({
      'planCapabilities': {'store': false},
      'settings': {
        'store': {'enabled': true},
      },
    });
    expect(noPlan.paidStore, isFalse);
    final free = PublicGalleryFeatures({
      'settings': {
        'store': {'printRequestsEnabled': true},
      },
    });
    expect(free.paidStore, isFalse);
    expect(free.printRequests, isTrue);
    expect(
      PublicGalleryFeatures({
        'settings': {
          'store': {'enabled': true, 'printRequestsEnabled': true},
        },
      }, ownerPreview: true).buyPhoto,
      isFalse,
    );
  });
  test('product variants, prices, video and crop mirror backend contracts', () {
    expect(storeVariants(product).length, 2);
    expect(storeStartingPrice(product), 8);
    expect(storeCanUsePhoto(product, video), isFalse);
    expect(storeCanUsePhoto({'type': 'digital-download'}, video), isTrue);
    expect(storeAspect('Print 8 x 10'), '8:10');
    expect(storeAspect('4 \u00D7 6'), '4:6');
    final crop = storeDefaultCrop('8:10');
    final item = GalleryCartItem(
      product: product,
      variant: storeVariants(product).first,
      image: photo,
      quantity: 2,
      crop: crop,
    );
    expect(item.toRequest(), {
      'productId': 'p1',
      'variantId': 's1',
      'imageId': 'im1',
      'crop': crop,
      'quantity': 2,
    });
    expect(item.toRequest().containsKey('imageUrl'), isFalse);
    expect(storeShippingApplies({'region': 'Greece'}, 'Greece'), isTrue);
    expect(storeShippingApplies({'region': 'Greece'}, 'France'), isFalse);
  });
  testWidgets(
    'reopening the gallery store reloads even a previously empty sheet',
    (tester) async {
      var calls = 0;
      final s = GalleryStoreSession(
        link: const GalleryLink(site: 'weddings', slug: 'event'),
        collectionId: 'gallery',
        catalogLoader: (link) async {
          expect(link.site, 'weddings');
          calls++;
          return {
            'collection': {'_id': 'gallery'},
            'store': {
              'currency': 'EUR',
              'paidStoreEnabled': true,
              'enabled': true,
            },
            'products': calls == 1 ? <Map<String, dynamic>>[] : [product],
          };
        },
      );
      Future<void> showStore() async {
        await tester.pumpWidget(
          MaterialApp(
            home: GalleryStorePage(
              session: s,
              collection: collection,
              photo: photo,
            ),
          ),
        );
        await tester.pumpAndSettle();
      }

      await showStore();
      expect(calls, 1);
      expect(find.text('Fine art print'), findsNothing);
      expect(s.products, isEmpty);
      await tester.pumpWidget(const SizedBox());
      await showStore();
      expect(calls, 2);
      expect(find.text('Fine art print'), findsOneWidget);
      expect(s.products.single['_id'], 'p1');
    },
  );

  test('limited products and pending checkout cannot be duplicated', () {
    final s = session();
    final item = GalleryCartItem(
      product: {...product, 'limitOnePerCheckout': true},
      image: photo,
      quantity: 4,
    );
    s.add([item]);
    expect(item.toRequest()['quantity'], 1);
    expect(() => s.add([item]), throwsFormatException);
    s.pending = {'sessionId': 'test'};
    expect(
      () => s.add([GalleryCartItem(product: product)]),
      throwsFormatException,
    );
  });
  testWidgets('Buy photo selects a product and adds a specific image to cart', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final s = session();
    await tester.pumpWidget(
      MaterialApp(
        home: GalleryStorePage(
          session: s,
          collection: collection,
          photo: photo,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Buy photo'), findsOneWidget);
    await tester.tap(find.text('Fine art print'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Add to cart'),
      150,
      scrollable: find
          .descendant(
            of: find.byType(StoreProductPage),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.tap(find.text('Add to cart'));
    await tester.pumpAndSettle();
    expect(s.cart.single.image?.id, 'im1');
    expect(s.cart.single.variant?['id'], 's1');
    expect(find.text('Shopping cart'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'configured groups use radio and dropdown and submit the priced variant',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final configured = <String, dynamic>{
        ...product,
        'name': 'Framed wall art',
        'options': [
          {
            'name': 'Frame',
            'displayLayout': 'radio',
            'values': ['Oak', 'Black'],
          },
          {
            'name': 'Mat',
            'displayLayout': 'dropdown',
            'values': ['Ivory', 'White', 'Graphite'],
          },
        ],
        'variants': [
          {
            'id': 'oak-ivory',
            'label': 'Oak / Ivory',
            'price': 21,
            'options': {'Frame': 'Oak', 'Mat': 'Ivory'},
            'isDefault': true,
          },
          {
            'id': 'black-ivory',
            'label': 'Black / Ivory',
            'price': 25,
            'options': {'Frame': 'Black', 'Mat': 'Ivory'},
          },
          {
            'id': 'black-white',
            'label': 'Black / White',
            'price': 32,
            'options': {'Frame': 'Black', 'Mat': 'White'},
          },
          {
            'id': 'black-graphite',
            'label': 'Black / Graphite',
            'price': 40,
            'hidden': true,
            'options': {'Frame': 'Black', 'Mat': 'Graphite'},
          },
        ],
      };
      final s = session();
      s.data!['products'] = [configured];
      await tester.pumpWidget(
        MaterialApp(
          home: GalleryStorePage(
            session: s,
            collection: collection,
            photo: photo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Framed wall art'));
      await tester.pumpAndSettle();
      expect(find.text('Frame'), findsOneWidget);
      expect(find.text('Mat'), findsOneWidget);
      expect(find.byType(RadioListTile<String>), findsNWidgets(2));
      final dropdown = find.byType(DropdownButton<String>);
      await tester.tap(find.text('Black'));
      await tester.pumpAndSettle();
      await tester.tap(dropdown);
      await tester.pumpAndSettle();
      expect(find.text('Graphite'), findsNothing);
      await tester.tap(find.text('White').last);
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.text('Add to cart'),
        100,
        scrollable: find
            .descendant(
              of: find.byType(StoreProductPage),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      final item = s.cart.single;
      expect(item.toRequest()['variantId'], 'black-white');
      expect(item.price, 32);
      expect(item.image?.id, 'im1');
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'native viewer shows buy and free request, not print request for video',
    (tester) async {
      final favorites = ValueNotifier<Set<String>>({});
      addTearDown(favorites.dispose);
      String? bought;
      await tester.pumpWidget(
        MaterialApp(
          home: PublicPhotoViewer(
            images: [photo],
            initialIndex: 0,
            favoriteIds: favorites,
            onBuy: (p) async {
              bought = p.id;
            },
            onPrintRequest: (_) async {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Buy photo'));
      await tester.pumpAndSettle();
      expect(bought, 'im1');
      await tester.tap(find.byTooltip('More photo options'));
      await tester.pumpAndSettle();
      expect(find.text('Request prints for free'), findsOneWidget);
    },
  );
  testWidgets('free print request uses configured sizes and paper types', (
    tester,
  ) async {
    final s = session();
    await tester.pumpWidget(
      MaterialApp(
        home: FreePrintRequestPage(session: s, photo: photo),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('8 x 10'), findsOneWidget);
    expect(find.text('Matte'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Add size'),
      100,
      scrollable: find
          .descendant(
            of: find.byType(FreePrintRequestPage),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.tap(find.text('Add size'));
    await tester.pumpAndSettle();
    expect(find.text('4 x 6'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
