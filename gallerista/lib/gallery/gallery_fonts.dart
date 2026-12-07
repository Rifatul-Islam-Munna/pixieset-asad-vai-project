import 'package:gallerista/core/utils/frame_actions.dart';
import 'dart:io';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/gallery_design.dart';

const galleryFontCategories = [
  'All',
  'English',
  'Greek',
  'Cyrillic',
  'Deutsch',
  'Arabic',
  'Other',
  'My Fonts',
];
const _sans = 'GalleryNotoSans';
const _serif = 'GalleryNotoSerif';
const _arabic = 'GalleryNotoSansArabic';

class GalleryFontOption {
  const GalleryFontOption(
    this.name,
    this.family,
    this.categories, {
    this.url = '',
    this.saved = false,
    this.systemAlias = false,
  });
  final String name, family, url;
  final List<String> categories;
  final bool saved, systemAlias;
  bool matches(String category, {bool cover = false}) =>
      category == 'All' ||
      (category == 'My Fonts'
          ? saved
          : categories.contains(category) &&
                (!cover || category != 'Greek' || !systemAlias));
}

const _greekLatin = ['Greek', 'English'];
const _multilingual = ['English', 'Greek', 'Cyrillic', 'Deutsch'];
const galleryFontOptions = [
  GalleryFontOption('Manrope', 'GalleryManrope', [
    'English',
    'Greek',
    'Deutsch',
  ]),
  GalleryFontOption('Noto Sans', _sans, _multilingual),
  GalleryFontOption('Noto Serif', _serif, _multilingual),
  GalleryFontOption('Alegreya', 'GalleryAlegreya', _multilingual),
  GalleryFontOption('EB Garamond', 'GalleryEBGaramond', _multilingual),
  GalleryFontOption('Inter', 'GalleryInter', _multilingual),
  GalleryFontOption('GFS Didot', 'GalleryGFSDidot', _greekLatin),
  GalleryFontOption('GFS Neohellenic', 'GalleryGFSNeohellenic', _greekLatin),
  GalleryFontOption('Fira Sans', 'GalleryFiraSans', _multilingual),
  GalleryFontOption('Roboto', 'GalleryRoboto', _multilingual),
  GalleryFontOption(
    'Noto Serif Display',
    'GalleryNotoSerifDisplay',
    _multilingual,
  ),
  GalleryFontOption('Noto Sans Arabic', _arabic, ['Arabic']),
  GalleryFontOption('Noto Naskh Arabic', 'GalleryNotoNaskhArabic', ['Arabic']),
  // Desktop proprietary fonts are not redistributed in the mobile app.
  GalleryFontOption('Georgia', _serif, [
    'English',
    'Deutsch',
  ], systemAlias: true),
  GalleryFontOption(
    'Times New Roman',
    'GalleryEBGaramond',
    _multilingual,
    systemAlias: true,
  ),
  GalleryFontOption('Arial', _sans, [
    'English',
    'Greek',
    'Cyrillic',
    'Deutsch',
    'Arabic',
  ], systemAlias: true),
  GalleryFontOption('Helvetica', 'GalleryInter', [
    'English',
    'Deutsch',
  ], systemAlias: true),
];

String galleryFontSample(String category) => switch (category) {
  'Greek' =>
    '\u039f\u03bc\u03bf\u03c1\u03c6\u03b5\u03c2 \u03b9\u03c3\u03c4\u03bf\u03c1\u03af\u03b5\u03c2',
  'Cyrillic' =>
    '\u041a\u0440\u0430\u0441\u0438\u0432\u044b\u0435 \u0438\u0441\u0442\u043e\u0440\u0438\u0438',
  'Deutsch' => 'Sch\u00f6ne Geschichten',
  'Arabic' => '\u0642\u0635\u0635 \u062c\u0645\u064a\u0644\u0629',
  'Other' => 'Aa 123',
  _ => 'Beautiful Stories',
};
bool containsGreek(String text) =>
    RegExp(r'[\u0370-\u03ff\u1f00-\u1fff]').hasMatch(text);
bool containsArabic(String text) =>
    RegExp(r'[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]').hasMatch(text);
bool _extendedGreek(String text) => RegExp(r'[\u1f00-\u1fff]').hasMatch(text);
String coverLetterCase(String text) =>
    containsGreek(text) || containsArabic(text) ? text : text.toUpperCase();

class GalleryFontChoice {
  const GalleryFontChoice(this.name, this.url);
  final String name, url;
  factory GalleryFontChoice.fromDesign(
    Map<String, dynamic> design, {
    bool cover = true,
  }) {
    final name = design['coverFontName']?.toString().trim() ?? '';
    if (cover && name.isNotEmpty)
      return GalleryFontChoice(
        name,
        design['coverFontDataUrl']?.toString().trim() ?? '',
      );
    return GalleryFontChoice(
      design['customFontName']?.toString().trim() ?? '',
      design['customFontDataUrl']?.toString().trim() ?? '',
    );
  }
  GalleryFontOption? get option =>
      galleryFontOptions.where((o) => o.name == name).firstOrNull;
  String get resolvedUrl => resolveImageUrl(url);
}

/// Reads OpenType Unicode cmap formats 4 and 12. Never assumes a font covers
/// Greek merely because its display name or uploaded language says so.
class GalleryFontCoverage {
  GalleryFontCoverage(this.bytes);
  final Uint8List bytes;
  late final ByteData _d = ByteData.sublistView(bytes);
  int? _table(String tag) {
    if (bytes.length < 12) return null;
    final count = _d.getUint16(4);
    for (var i = 0; i < count; i++) {
      final at = 12 + i * 16;
      if (at + 16 > bytes.length) return null;
      if (String.fromCharCodes(bytes.sublist(at, at + 4)) == tag) {
        final offset = _d.getUint32(at + 8), length = _d.getUint32(at + 12);
        return offset + length <= bytes.length ? offset : null;
      }
    }
    return null;
  }

  bool has(int code) {
    try {
      final cmap = _table('cmap');
      if (cmap == null) return false;
      final count = _d.getUint16(cmap + 2);
      for (var i = 0; i < count; i++) {
        final record = cmap + 4 + i * 8;
        final platform = _d.getUint16(record),
            encoding = _d.getUint16(record + 2);
        if (platform != 0 &&
            !(platform == 3 && (encoding == 1 || encoding == 10)))
          continue;
        final off = cmap + _d.getUint32(record + 4);
        final format = _d.getUint16(off);
        if (format == 12) {
          final count = _d.getUint32(off + 12);
          if (count > (bytes.length - off - 16) ~/ 12) continue;
          var lo = 0, hi = count - 1;
          while (lo <= hi) {
            final mid = (lo + hi) ~/ 2,
                at = off + 16 + mid * 12,
                start = _d.getUint32(at),
                end = _d.getUint32(at + 4);
            if (code < start) {
              hi = mid - 1;
            } else if (code > end) {
              lo = mid + 1;
            } else {
              if (_d.getUint32(at + 8) + code - start != 0) return true;
              break;
            }
          }
        } else if (format == 4 && code <= 0xffff) {
          final length = _d.getUint16(off + 2),
              seg = _d.getUint16(off + 6) ~/ 2;
          final end = off + 14,
              start = end + seg * 2 + 2,
              delta = start + seg * 2,
              range = delta + seg * 2;
          if (off + length > bytes.length || range + seg * 2 > off + length)
            continue;
          for (var j = 0; j < seg; j++) {
            if (code > _d.getUint16(end + 2 * j)) continue;
            final first = _d.getUint16(start + 2 * j);
            if (code < first) break;
            final r = _d.getUint16(range + 2 * j),
                shift = _d.getInt16(delta + 2 * j);
            if (r == 0) {
              if (((code + shift) & 0xffff) != 0) return true;
            } else {
              final loc = range + 2 * j + r + 2 * (code - first);
              if (loc + 2 <= off + length) {
                final glyph = _d.getUint16(loc);
                if (glyph != 0 && ((glyph + shift) & 0xffff) != 0) return true;
              }
            }
            break;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  bool coversGreek(String text) => text.runes
      .where(
        (c) =>
            (c >= 0x370 && c <= 0x3ff) ||
            (c >= 0x1f00 && c <= 0x1fff) ||
            (c >= 0x300 && c <= 0x36f),
      )
      .every(has);
}

const _maxFontBytes = 8 * 1024 * 1024;

class _FontInflateSink implements Sink<List<int>> {
  _FontInflateSink(this.maximum);
  final int maximum;
  final bytes = BytesBuilder(copy: false);
  @override
  void add(List<int> data) {
    if (bytes.length + data.length > maximum)
      throw const FormatException("Invalid compressed font table.");
    bytes.add(data);
  }

  @override
  void close() {}
}

Uint8List _inflateFontTable(Uint8List input, int length) {
  final sink = _FontInflateSink(length);
  final decoder = zlib.decoder.startChunkedConversion(sink);
  decoder.add(input);
  decoder.close();
  return sink.bytes.takeBytes();
}

/// Convert WOFF1 to the equivalent SFNT without changing the glyph tables.
/// Flutter's native FontLoader reliably accepts TTF and OpenType.
Uint8List normalizeGalleryFontBytes(Uint8List bytes) {
  if (bytes.length < 12 || bytes.length > _maxFontBytes)
    throw const FormatException('Invalid font size.');
  final d = ByteData.sublistView(bytes), magic = d.getUint32(0);
  if (magic == 0x00010000 || magic == 0x4f54544f || magic == 0x74727565)
    return bytes;
  if (magic == 0x774f4632)
    throw const FormatException(
      'WOFF2 requires a TTF or OTF version for this native app.',
    );
  if (magic != 0x774f4646 || bytes.length < 44)
    throw const FormatException('Invalid font format.');
  final count = d.getUint16(12), size = d.getUint32(16);
  if (count == 0 ||
      count > 128 ||
      44 + count * 20 > bytes.length ||
      size > _maxFontBytes ||
      size < 12 + count * 16)
    throw const FormatException('Invalid WOFF font.');
  final result = Uint8List(size), out = ByteData.sublistView(result);
  out.setUint32(0, d.getUint32(4));
  out.setUint16(4, count);
  var power = 1, selector = 0;
  while (power * 2 <= count) {
    power *= 2;
    selector++;
  }
  out.setUint16(6, power * 16);
  out.setUint16(8, selector);
  out.setUint16(10, count * 16 - power * 16);
  var offset = 12 + count * 16;
  int? head;
  for (var i = 0; i < count; i++) {
    final at = 44 + i * 20,
        tag = d.getUint32(at),
        source = d.getUint32(at + 4),
        compressed = d.getUint32(at + 8),
        length = d.getUint32(at + 12),
        checksum = d.getUint32(at + 16);
    if (source + compressed > bytes.length ||
        length < compressed ||
        offset + length > size)
      throw const FormatException('Invalid WOFF table.');
    final input = bytes.sublist(source, source + compressed);
    final table = compressed == length
        ? input
        : _inflateFontTable(input, length);
    if (table.length != length)
      throw const FormatException('Invalid WOFF table size.');
    final dest = 12 + i * 16;
    out.setUint32(dest, tag);
    out.setUint32(dest + 4, checksum);
    out.setUint32(dest + 8, offset);
    out.setUint32(dest + 12, length);
    result.setRange(offset, offset + length, table);
    if (tag == 0x68656164 && length >= 12) {
      head = offset + 8;
      out.setUint32(head, 0);
    }
    offset += (length + 3) & ~3;
  }
  if (offset != size) throw const FormatException('Invalid WOFF length.');
  if (head != null) {
    var sum = 0;
    for (var i = 0; i + 4 <= size; i += 4) {
      sum = (sum + out.getUint32(i)) & 0xffffffff;
    }
    out.setUint32(head, (0xb1b0afba - sum) & 0xffffffff);
  }
  return result;
}

class LoadedGalleryFont {
  const LoadedGalleryFont(this.family, this.coverage);
  final String family;
  final GalleryFontCoverage coverage;
}

class GalleryFontLibrary {
  static final _requests = <String, Future<LoadedGalleryFont?>>{};
  static final _http = Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 12),
      receiveTimeout: const Duration(seconds: 20),
      maxRedirects: 3,
    ),
  );
  static int _serial = 0;
  static int _registeredBytes = 0;
  static Future<LoadedGalleryFont?> load(String url) {
    if (url.isEmpty) return Future.value(null);
    if (_requests.containsKey(url)) return _requests[url]!;
    if (_requests.length >= 64 || _registeredBytes >= 48 * 1024 * 1024)
      return Future.value(null);
    return _requests[url] = _load(url);
  }

  static Future<LoadedGalleryFont?> _load(String url) async {
    try {
      final uri = Uri.tryParse(url);
      if (uri == null) return null;
      Uint8List bytes;
      if (uri.scheme == 'data') {
        if (url.length > _maxFontBytes * 2) return null;
        bytes = Uint8List.fromList(uri.data!.contentAsBytes());
      } else {
        if (!['http', 'https'].contains(uri.scheme) ||
            uri.host.isEmpty ||
            uri.userInfo.isNotEmpty)
          return null;
        final response = await _http.get<ResponseBody>(
          url,
          options: Options(responseType: ResponseType.stream),
        );
        final stream = response.data?.stream;
        if (stream == null) return null;
        final out = BytesBuilder(copy: false);
        await for (final chunk in stream) {
          if (out.length + chunk.length > _maxFontBytes) return null;
          out.add(chunk);
        }
        bytes = out.takeBytes();
      }
      final normalized = normalizeGalleryFontBytes(bytes);
      if (_registeredBytes + normalized.length > 48 * 1024 * 1024) return null;
      final coverage = GalleryFontCoverage(normalized);
      if (!coverage.has(65) &&
          !coverage.has(0x391) &&
          !coverage.has(0x410) &&
          !coverage.has(0x627))
        return null;
      final family = 'GalleryUploadedFont${++_serial}';
      final loader = FontLoader(family)
        ..addFont(Future.value(ByteData.sublistView(normalized)));
      _registeredBytes += normalized.length;
      try {
        await loader.load();
      } catch (_) {
        _registeredBytes -= normalized.length;
        rethrow;
      }
      return LoadedGalleryFont(family, coverage);
    } catch (_) {
      return null;
    }
  }
}

TextStyle resolveGalleryFontStyle(
  GalleryFontChoice choice,
  TextStyle base,
  String text, {
  LoadedGalleryFont? uploaded,
}) {
  final greek = containsGreek(text);
  final option = choice.option;
  final fallback =
      base.fontFamily?.contains('Serif') == true ||
          base.fontFamily == 'GalleryEBGaramond'
      ? _serif
      : _sans;
  String family = base.fontFamily ?? _serif;
  if (choice.url.isNotEmpty) {
    family = uploaded != null && (!greek || uploaded.coverage.coversGreek(text))
        ? uploaded.family
        : greek
        ? fallback
        : family;
  } else if (option != null) {
    family = option.family;
    if (greek && (option.systemAlias || !option.categories.contains('Greek')))
      family = fallback;
    if (greek &&
        _extendedGreek(text) &&
        ['Manrope', 'Roboto'].contains(option.name))
      family = _sans;
  } else if (choice.name.isNotEmpty && greek) {
    family = fallback;
  }
  if (containsArabic(text) && choice.name.isEmpty) family = _arabic;
  return base.copyWith(
    fontFamily: family,
    fontFamilyFallback: [_sans, _serif, _arabic, 'GalleryNotoNaskhArabic'],
  );
}

typedef GalleryFontBuilder =
    Widget Function(BuildContext context, TextStyle style, bool unavailable);

class GalleryFontScope extends StatefulWidget {
  const GalleryFontScope({
    super.key,
    required this.choice,
    required this.base,
    required this.text,
    required this.builder,
  });
  final GalleryFontChoice choice;
  final TextStyle base;
  final String text;
  final GalleryFontBuilder builder;
  @override
  State<GalleryFontScope> createState() => _GalleryFontScopeState();
}

/// Keep the subtree mounted when fonts change. FontLoader notifies all
/// paragraphs, so begin the load only after the current build/layout finishes.
class _GalleryFontScopeState extends State<GalleryFontScope> {
  LoadedGalleryFont? _font;
  bool _finished = false;
  int _revision = 0;
  final _gate = FrameActionGate();
  @override
  void initState() {
    super.initState();
    _reload();
  }

  @override
  void didUpdateWidget(covariant GalleryFontScope oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.choice.url != widget.choice.url) _reload();
  }

  void _reload() {
    _revision++;
    _font = null;
    _finished = false;
    if (widget.choice.url.isEmpty) return;
    _gate.schedule(() async {
      if (!mounted || widget.choice.url.isEmpty) return;
      final revision = _revision;
      final font = await GalleryFontLibrary.load(widget.choice.resolvedUrl);
      if (!mounted || revision != _revision) return;
      setState(() {
        _font = font;
        _finished = true;
      });
    });
  }

  @override
  void dispose() {
    _revision++;
    _gate.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final font = _font;
    final unavailable =
        widget.choice.url.isNotEmpty &&
        _finished &&
        (font == null ||
            (containsGreek(widget.text) &&
                !font.coverage.coversGreek(widget.text)));
    return widget.builder(
      context,
      resolveGalleryFontStyle(
        widget.choice,
        widget.base,
        widget.text,
        uploaded: font,
      ),
      unavailable,
    );
  }
}

TextStyle galleryBaseFont(Map<String, dynamic> design) =>
    GalleryDesign.fontFor(design['typography']?.toString() ?? 'Classic');

/// Scope the main gallery typography, without changing the dashboard theme.
class GalleryTypography extends StatelessWidget {
  const GalleryTypography({
    super.key,
    required this.design,
    required this.text,
    required this.child,
  });
  final Map<String, dynamic> design;
  final String text;
  final Widget child;
  @override
  Widget build(BuildContext context) => GalleryFontScope(
    choice: GalleryFontChoice.fromDesign(design, cover: false),
    base: galleryBaseFont(design),
    text: text,
    builder: (context, style, _) {
      final theme = Theme.of(context);
      return Theme(
        data: theme.copyWith(
          textTheme: theme.textTheme.apply(
            fontFamily: style.fontFamily,
            fontFamilyFallback: style.fontFamilyFallback,
          ),
          primaryTextTheme: theme.primaryTextTheme.apply(
            fontFamily: style.fontFamily,
            fontFamilyFallback: style.fontFamilyFallback,
          ),
        ),
        child: child,
      );
    },
  );
}
