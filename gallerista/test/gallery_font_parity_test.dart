import 'dart:io';
import 'dart:typed_data';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/gallery_fonts.dart';
import 'package:gallerista/gallery/account_settings_api.dart';
import 'package:gallerista/pages/galleries/cover_preview.dart';
import 'package:gallerista/pages/galleries/gallery_font_picker.dart';

const greek =
    '\u039a\u03b1\u03bb\u03b7\u03bc\u03ad\u03c1\u03b1 \u0395\u03bb\u03bb\u03ac\u03b4\u03b1 \u0390 \u03b0 \u0386 \u0388 \u0389 \u038a \u038c \u038e \u038f';
const extended =
    '\u1f04\u03bd\u03b8\u03c1\u03c9\u03c0\u03bf\u03c2 \u1f19\u03bb\u03bb\u03ac\u03c2 \u1f7c \u1fb6 \u1f90';
Future<Uint8List> fontBytes(String family) async => (await rootBundle.load(
  'assets/cover_fonts/${family.replaceFirst('Gallery', '')}.ttf',
)).buffer.asUint8List();

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    final loader = FontLoader('GalleryGFSDidot')
      ..addFont(rootBundle.load('assets/cover_fonts/GFSDidot.ttf'));
    await loader.load();
  });
  test('same 17 web font choices and 11 native Greek families', () {
    expect(galleryFontOptions.length, 17);
    expect(
      galleryFontOptions.where((f) => f.matches('Greek', cover: true)).length,
      11,
    );
    expect(
      galleryFontOptions
          .where((f) => f.matches('Arabic', cover: true))
          .map((f) => f.name),
      containsAll(['Noto Sans Arabic', 'Noto Naskh Arabic']),
    );
  });
  test('all bundled fonts contain the advertised script glyphs', () async {
    for (final option in galleryFontOptions.where((f) => !f.systemAlias)) {
      final coverage = GalleryFontCoverage(await fontBytes(option.family));
      for (final category in option.categories) {
        final sample = galleryFontSample(category);
        final missing = sample.runes
            .where((code) => code != 32 && !coverage.has(code))
            .toList();
        expect(missing, isEmpty, reason: '${option.name} $category');
      }
      if (option.categories.contains('Greek')) {
        expect(coverage.coversGreek(greek), isTrue, reason: option.name);
        if (!['Manrope', 'Roboto'].contains(option.name))
          expect(
            coverage.coversGreek(extended),
            isTrue,
            reason: '${option.name} extended Greek',
          );
      }
    }
  });
  test('cover override wins; extended Greek uses full-run fallback', () {
    final design = {
      'typography': 'Custom',
      'customFontName': 'Alegreya',
      'customFontDataUrl': '',
      'coverFontName': 'GFS Didot',
      'coverFontDataUrl': '',
    };
    expect(GalleryFontChoice.fromDesign(design).name, 'GFS Didot');
    expect(GalleryFontChoice.fromDesign(design, cover: false).name, 'Alegreya');
    expect(
      GalleryFontChoice.fromDesign({...design, 'coverFontName': ''}).name,
      'Alegreya',
    );
    final base = galleryBaseFont(design);
    expect(
      resolveGalleryFontStyle(
        const GalleryFontChoice('GFS Didot', ''),
        base,
        greek,
      ).fontFamily,
      'GalleryGFSDidot',
    );
    expect(
      resolveGalleryFontStyle(
        const GalleryFontChoice('Manrope', ''),
        base,
        extended,
      ).fontFamily,
      'GalleryNotoSans',
    );
    expect(
      resolveGalleryFontStyle(
        const GalleryFontChoice('Roboto', ''),
        base,
        extended,
      ).fontFamily,
      'GalleryNotoSans',
    );
    expect(coverLetterCase(greek), greek);
    expect(coverLetterCase('View Gallery'), 'VIEW GALLERY');
  });
  test(
    'uploaded font coverage and native loading use one cached result',
    () async {
      final bytes = await fontBytes('GalleryGFSDidot');
      final url = 'data:font/ttf;base64,${base64Encode(bytes)}';
      final first = GalleryFontLibrary.load(url),
          second = GalleryFontLibrary.load(url);
      expect(identical(first, second), isTrue);
      final font = await first;
      expect(font, isNotNull);
      expect(font!.coverage.coversGreek(greek), isTrue);
      final choice = GalleryFontChoice('My Didot', url);
      expect(
        resolveGalleryFontStyle(
          choice,
          const TextStyle(fontFamily: 'GalleryNotoSans'),
          greek,
          uploaded: font,
        ).fontFamily,
        font.family,
      );
      final arabicFont = LoadedGalleryFont(
        'Arabic uploaded',
        GalleryFontCoverage(await fontBytes('GalleryNotoSansArabic')),
      );
      expect(
        resolveGalleryFontStyle(
          choice,
          const TextStyle(fontFamily: 'GalleryNotoSans'),
          greek,
          uploaded: arabicFont,
        ).fontFamily,
        'GalleryNotoSans',
      );
    },
  );
  test('WOFF2 or invalid font data does not masquerade as a native face', () {
    final bytes = Uint8List(44);
    ByteData.sublistView(bytes).setUint32(0, 0x774f4632);
    expect(() => normalizeGalleryFontBytes(bytes), throwsFormatException);
    expect(
      () => normalizeGalleryFontBytes(Uint8List(4)),
      throwsFormatException,
    );
  });
  test('WOFF decompression preserves real glyph coverage', () async {
    final sfnt = await fontBytes('GalleryGFSDidot');
    final inData = ByteData.sublistView(sfnt);
    final count = inData.getUint16(4);
    final tables = <({int tag, int checksum, int length, List<int> data})>[];
    var woffSize = 44 + 20 * count, sfntSize = 12 + 16 * count;
    for (var i = 0; i < count; i++) {
      final p = 12 + i * 16,
          offset = inData.getUint32(p + 8),
          length = inData.getUint32(p + 12);
      final raw = sfnt.sublist(offset, offset + length),
          compressed = zlib.encode(raw);
      final stored = compressed.length < raw.length ? compressed : raw;
      tables.add((
        tag: inData.getUint32(p),
        checksum: inData.getUint32(p + 4),
        length: length,
        data: stored,
      ));
      woffSize += (stored.length + 3) & ~3;
      sfntSize += (length + 3) & ~3;
    }
    final bytes = Uint8List(woffSize), d = ByteData.sublistView(bytes);
    d.setUint32(0, 0x774f4646);
    d.setUint32(4, inData.getUint32(0));
    d.setUint32(8, woffSize);
    d.setUint16(12, count);
    d.setUint32(16, sfntSize);
    var at = 44 + count * 20;
    for (var i = 0; i < count; i++) {
      final table = tables[i], p = 44 + i * 20;
      d.setUint32(p, table.tag);
      d.setUint32(p + 4, at);
      d.setUint32(p + 8, table.data.length);
      d.setUint32(p + 12, table.length);
      d.setUint32(p + 16, table.checksum);
      bytes.setRange(at, at + table.data.length, table.data);
      at += (table.data.length + 3) & ~3;
    }
    expect(
      GalleryFontCoverage(normalizeGalleryFontBytes(bytes)).coversGreek(greek),
      isTrue,
    );
    final corrupt = Uint8List.fromList(bytes);
    ByteData.sublistView(corrupt).setUint32(16, 0xffffffff);
    expect(() => normalizeGalleryFontBytes(corrupt), throwsFormatException);
  });
  for (final width in [320.0, 390.0, 768.0]) {
    testWidgets(
      'Greek font and button use same selected face at ${width.toInt()}px',
      (tester) async {
        tester.view.physicalSize = Size(width, 700);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        const button =
            '\u0394\u03b5\u03af\u03c4\u03b5 \u03c4\u03b7 \u03c3\u03c5\u03bb\u03bb\u03bf\u03b3\u03ae';
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: Center(
                child: SizedBox(
                  width: width,
                  height: 300,
                  child: const CoverPreview(
                    design: {
                      'coverFontName': 'GFS Didot',
                      'coverButtonText': button,
                    },
                    imageUrl: '',
                    title: greek,
                    smallTitle: greek,
                    date: extended,
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        for (final label in [greek, button, extended]) {
          final texts = tester.widgetList<Text>(find.text(label));
          expect(texts, isNotEmpty);
          for (final text in texts)
            expect(text.style?.fontFamily, 'GalleryGFSDidot');
        }
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pumpAndSettle();
      },
    );
  }
  testWidgets('Greek filter and separate cover font selection', (tester) async {
    GalleryFontChoice? picked;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                picked = await pickGalleryFont(
                  context,
                  selected: const GalleryFontChoice('', ''),
                  cover: true,
                  base: const TextStyle(fontFamily: 'GalleryNotoSans'),
                  loadFonts: () async => const [
                    SettingRecord(
                      localId: 'font:mine',
                      name: 'My Font',
                      data: {
                        'name': 'My Font',
                        'category': 'Greek',
                        'url': 'https://example.test/font.ttf',
                      },
                    ),
                  ],
                );
              },
              child: const Text('Choose font'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Choose font'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Greek').first);
    await tester.pumpAndSettle();
    final scrollable = find.byType(Scrollable).last;
    for (
      var i = 0;
      i < 15 && find.text('GFS Didot').hitTestable().evaluate().isEmpty;
      i++
    ) {
      await tester.drag(scrollable, const Offset(0, -160));
      await tester.pumpAndSettle();
    }
    expect(find.text('GFS Didot').hitTestable(), findsOneWidget);
    await tester.tap(find.text('GFS Didot'));
    await tester.pumpAndSettle();
    expect(picked?.name, 'GFS Didot');
    expect(picked?.url, '');
    expect(tester.takeException(), isNull);
  });
}
