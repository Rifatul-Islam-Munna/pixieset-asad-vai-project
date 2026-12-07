import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/pages/galleries/public_photo_viewer.dart';

CollectionImage photo(String id, {bool video = false}) =>
    CollectionImage.fromJson({
      '_id': id,
      'originalName': 'test.jpg',
      'mimeType': video ? 'video/mp4' : 'image/jpeg',
      'mediaType': video ? 'video' : 'photo',
    });

void main() {
  test('plan flags and per-gallery settings control guest actions', () {
    final f = PublicGalleryFeatures({
      'planCapabilities': {
        'downloads': false,
        'aiFaceSearch': false,
        'advancedFaceSearch': true,
      },
      'settings': {
        'general': {'socialSharing': false, 'slideshow': false},
        'download': {'photoDownload': true, 'galleryDownload': true},
        'favorite': {'favoritePhotos': false},
      },
    });
    expect([
      f.share,
      f.slideshow,
      f.favorites,
      f.faceSearch,
      f.faces,
      f.bulk,
      f.canDownload(photo('1')),
    ], everyElement(isFalse));
  });
  test('enabled features and download authentication mirror settings', () {
    final f = PublicGalleryFeatures({
      'planCapabilities': {
        'downloads': true,
        'aiFaceSearch': true,
        'advancedFaceSearch': true,
      },
      'settings': {
        'general': {'emailRegistration': true, 'slideshowSpeed': 'fast'},
        'download': {'singlePhotoDownload': true, 'downloadPin': true},
      },
    });
    expect([
      f.share,
      f.slideshow,
      f.favorites,
      f.faceSearch,
      f.faces,
      f.bulk,
      f.canDownload(photo('1')),
      f.downloadPin,
    ], everyElement(isTrue));
    expect(f.requiresDownloadEmail('single'), isTrue);
    expect(f.requiresDownloadEmail('all'), isTrue);
    expect(f.slideshowDelay.inMilliseconds, 1800);
    expect(PublicGalleryFeatures({}).requiresDownloadEmail('single'), isFalse);
    expect(
      PublicGalleryFeatures({}).requiresDownloadEmail('favorites'),
      isTrue,
    );
  });
  test('owner preview cannot perform visitor-only actions', () {
    final f = PublicGalleryFeatures({
      'planCapabilities': {'aiFaceSearch': true, 'advancedFaceSearch': true},
    }, ownerPreview: true);
    expect([
      f.share,
      f.favorites,
      f.faceSearch,
      f.faces,
      f.bulk,
      f.downloadPin,
      f.requiresDownloadEmail('all'),
    ], everyElement(isFalse));
  });
  Map<String, dynamic> result(List<Map<String, dynamic>> rows) => {
    'collectionId': 'gallery',
    'count': rows.length,
    'images': rows,
    'matching': {
      'policyVersion': 3,
      'metric': 'cosine',
      'verifiedVectors': true,
      'similarityThreshold': .62,
    },
  };
  test(
    'verified matching accepts correct results and rejects stale or invalid ones',
    () {
      final row = {'_id': 'p1', 'faceScore': .8};
      expect(verifiedFaceImages(result([row]), 'gallery').single.id, 'p1');
      expect(
        () => verifiedFaceImages(result([row]), 'other'),
        throwsFormatException,
      );
      expect(
        () => verifiedFaceImages(result([row, row]), 'gallery'),
        throwsFormatException,
      );
      expect(
        () => verifiedFaceImages(
          result([
            {'_id': 'p1', 'faceScore': .61},
          ]),
          'gallery',
        ),
        throwsFormatException,
      );
      expect(
        () => verifiedFaceImages({
          ...result([row]),
          'matching': {},
        }, 'gallery'),
        throwsFormatException,
      );
    },
  );
  test('delivery token validation and photo link compatibility', () {
    final token = List.filled(64, 'a').join();
    expect(deliveryToken('https://gallerista.app/download/$token'), token);
    expect(deliveryToken('https://gallerista.app/download/invalid'), isNull);
    expect(
      GalleryLink.tryParse(
        'https://gallerista.app/collection/studio/event#photo-id',
      )?.slug,
      'event',
    );
    expect(
      GalleryLink.tryParse(
        GalleryLink.build(
          'https://gallerista.app',
          'studio',
          'event',
          key: 'abc',
        ),
      )?.key,
      'abc',
    );
  });
  testWidgets('native viewer keeps controls usable at 320px', (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final favorites = ValueNotifier<Set<String>>({});
    addTearDown(favorites.dispose);
    String? downloaded, shared;
    await tester.pumpWidget(
      MaterialApp(
        home: PublicPhotoViewer(
          images: [photo('p1'), photo('p2')],
          initialIndex: 0,
          favoriteIds: favorites,
          onFavorite: (p) async {
            favorites.value = {p.id};
          },
          onDownload: (p) async {
            downloaded = p.id;
          },
          onShare: (p) async {
            shared = p.id;
          },
          canDownload: (p) => true,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add favorite'));
    await tester.pumpAndSettle();
    expect(favorites.value, {'p1'});
    await tester.tap(find.byTooltip('Download original'));
    await tester.pumpAndSettle();
    expect(downloaded, 'p1');
    await tester.tap(find.byTooltip('Share photo'));
    await tester.pumpAndSettle();
    expect(shared, 'p1');
    await tester.tap(find.byTooltip('Next photo'));
    await tester.pumpAndSettle();
    expect(find.text('2 / 2'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
