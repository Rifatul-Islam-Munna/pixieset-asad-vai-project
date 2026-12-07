import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/gallery/gallery_settings_fields.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/pages/galleries/gallery_settings_page.dart';

void main() {
  test(
    'merging one changed field keeps current web fields, access requests and store options',
    () {
      final latest = <String, dynamic>{
        'settings': {
          'general': {'language': 'Greek', 'futureFeature': true},
          'store': {
            'freePrintSizes': ['A4'],
            'priceSheetId': 'sheet2',
            'printLabEmail': 'lab@example.com',
          },
          'access': {
            'requests': [
              {'email': 'client@example.com', 'status': 'pending'},
            ],
          },
          'preferences': {
            'filenameDisplay': 'show',
            'privacyPolicy': 'Latest policy',
          },
        },
      };
      final merged = mergeGallerySettings(latest, {
        'general': {'language': 'French'},
        'preferences': {'filenameDisplay': 'hide'},
      });
      expect(merged['general'], {'language': 'French', 'futureFeature': true});
      expect(merged['store'], latest['settings']['store']);
      expect(merged['access'], latest['settings']['access']);
      expect(merged['preferences'], {
        'filenameDisplay': 'hide',
        'privacyPolicy': 'Latest policy',
      });
      expect(latest['settings']['general']['language'], 'Greek');
    },
  );

  test(
    'print options and notification settings are validated like the web',
    () {
      expect(cleanGalleryOptions([' A4 ', 'a4', 'Matte', '', 'Glossy']), [
        'A4',
        'Matte',
        'Glossy',
      ]);
      expect(
        validateGallerySettings(
          {
            'store': {'printRequestsEnabled': true, 'freePrintSizes': []},
          },
          {},
          {'store'},
        ),
        'Add at least one print size.',
      );
      expect(
        validateGallerySettings(
          {
            'store': {
              'notifyPrintLabForPaidOrders': true,
              'printLabEmail': 'bad',
            },
          },
          {},
          {'store'},
        ),
        'Enter a valid print-company email before enabling notifications.',
      );
      expect(
        validateGallerySettings(
          {
            'store': {'minimumOrderAmount': -1},
          },
          {},
          {'store'},
        ),
        'Enter a valid minimum order amount.',
      );
      expect(
        validateGallerySettings(
          {
            'store': {
              'printRequestsEnabled': true,
              'freePrintSizes': ['A4'],
              'freePrintPapers': ['Matte'],
              'notifyPrintLabForFreeRequests': true,
              'printLabEmail': 'lab@example.com',
            },
          },
          {},
          {'store'},
        ),
        isNull,
      );
    },
  );
  test(
    'download limits and favorite print handoff validate only edited groups',
    () {
      expect(
        validateGallerySettings(
          {
            'download': {'limitDownloads': true, 'limitPinUsage': '0'},
          },
          {},
          {'download'},
        ),
        'Enter a positive download limit.',
      );
      expect(
        validateGallerySettings(
          {
            'download': {'limitDownloads': true, 'limitPinUsage': '5'},
          },
          {},
          {'download'},
        ),
        isNull,
      );
      expect(
        validateGallerySettings(
          {
            'favorite': {'autoShareToPrintShop': true, 'printShopEmail': ''},
          },
          {},
          {'favorite'},
        ),
        'Enter a valid print-shop email.',
      );
      expect(
        validateGallerySettings(
          {
            'store': {'printRequestsEnabled': true, 'freePrintSizes': []},
          },
          {},
          {'general'},
        ),
        isNull,
      );
      expect(galleryEmails(' A@example.com; b@example.com\nA@example.com '), [
        'a@example.com',
        'b@example.com',
      ]);
    },
  );
  test('public filename setting matches the web preference precedence', () {
    expect(
      PublicGalleryFeatures({
        'preferences': {'filenameDisplay': 'hide'},
      }).showFilename,
      isFalse,
    );
    expect(
      PublicGalleryFeatures({
        'preferences': {'filenameDisplay': 'show'},
        'settings': {
          'general': {'filenameDisplay': 'hide'},
        },
      }).showFilename,
      isTrue,
    );
    expect(
      PublicGalleryFeatures({
        'settings': {
          'general': {'filenameDisplay': 'hide'},
        },
      }).showFilename,
      isFalse,
    );
  });

  testWidgets(
    'free print option editor adds unique options and removes existing options',
    (tester) async {
      List<String> values = ['A4'];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, update) => GalleryPrintOptions(
                label: 'Print sizes',
                values: values,
                onChanged: (v) => update(() => values = v),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Add'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'a4, 10 x 15 cm; 8 x 10');
      await tester.tap(find.widgetWithText(FilledButton, 'Add'));
      await tester.pumpAndSettle();
      expect(values, ['A4', '10 x 15 cm', '8 x 10']);
      final chip = tester.widget<InputChip>(
        find.widgetWithText(InputChip, 'A4'),
      );
      chip.onDeleted!();
      await tester.pumpAndSettle();
      expect(values, ['10 x 15 cm', '8 x 10']);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'settings save reads fresh server state and writes only the changed group keys',
    (tester) async {
      dotenv.loadFromString(envString: 'API_URL=https://example.test');
      DioHelper.init();
      final dio = DioHelper.dio;
      dio.interceptors.clear();
      Map<String, dynamic>? patched;
      var reads = 0;
      final raw = <String, dynamic>{
        '_id': 'gallery',
        'name': 'Test gallery',
        'slug': 'test-gallery',
        'status': 'published',
        'showOnHomepage': true,
        'homepageSiteIds': ['main'],
        'settings': {
          'general': {'language': 'Greek'},
          'store': {
            'printRequestsEnabled': true,
            'freePrintSizes': ['A4'],
            'freePrintPapers': ['Matte'],
            'priceSheetId': 'sheet',
          },
          'access': {'requests': []},
        },
      };
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (req, handler) {
            Object? data;
            if (req.path == '/collections/gallery' && req.method == 'GET') {
              reads++;
              data = reads == 1
                  ? raw
                  : {
                      ...raw,
                      'settings': {
                        ...galleryMap(raw['settings']),
                        'futureGroup': {'newFlag': true},
                        'store': {
                          ...galleryMap(galleryMap(raw['settings'])['store']),
                          'printLabEmail': 'latest@example.com',
                        },
                      },
                    };
            } else if (req.path == '/collections/gallery' &&
                req.method == 'PATCH') {
              patched = galleryMap(req.data);
              data = {...raw, ...patched!};
            } else if (req.path == '/homepages/me') {
              data = {
                'sites': [
                  {'id': 'main', 'name': 'Main', 'slug': 'studio'},
                  {'id': 'second', 'name': 'Second', 'slug': 'second'},
                ],
              };
            } else if (req.path == '/store/catalog/price-sheets') {
              data = [
                {'_id': 'sheet', 'name': 'Wedding Prints', 'productCount': 4},
              ];
            } else if (req.path == '/settings/watermark') {
              data = [];
            } else if (req.path == '/settings/preference') {
              data = [];
            } else if (req.path == '/billing/capabilities') {
              data = {
                'features': {
                  'downloads': true,
                  'store': true,
                  'multipleGalleryStores': true,
                  'passwordProtection': true,
                  'advancedFaceSearch': true,
                },
              };
            } else if (req.path == '/collections/gallery/face-reindex-status') {
              data = {
                'collectionId': 'gallery',
                'status': 'completed',
                'indexing': false,
                'totalImages': 10,
                'indexedImages': 10,
                'missingImages': 0,
                'retryingImages': 0,
                'failedImages': 0,
              };
            } else {
              throw StateError('Unexpected request: ${req.method} ${req.path}');
            }
            handler.resolve(
              Response(
                requestOptions: req,
                data: {'data': data},
                statusCode: 200,
              ),
            );
          },
        ),
      );
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(
        const MaterialApp(home: GallerySettingsPage(collectionId: 'gallery')),
      );
      await tester.pumpAndSettle();
      expect(find.text('Gallery Settings'), findsOneWidget);
      final label = find.text('Gallery language');
      await tester.scrollUntilVisible(
        label,
        120,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.tap(
        find.widgetWithText(DropdownButtonFormField<String>, 'Greek'),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('French').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();
      expect(reads, 2);
      expect(patched, isNotNull);
      final settings = galleryMap(patched!['settings']);
      expect(settings['general']['language'], 'French');
      expect(settings['futureGroup'], {'newFlag': true});
      expect(settings['store']['printLabEmail'], 'latest@example.com');
      expect(settings['store']['priceSheetId'], 'sheet');
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
