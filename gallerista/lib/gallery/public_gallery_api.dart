import 'package:dio/dio.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';

/// A scanned gallery link: `…/collection/{site}/{gallery}` from the web,
/// plus `#gallerista-key=…` for "Mobile only" galleries. The key sits in
/// the URL fragment, which browsers never send to the server, so a phone
/// camera that opens the link in a browser still can't unlock the gallery.
class GalleryLink {
  const GalleryLink({required this.site, required this.slug, this.key});

  final String site;
  final String slug;
  final String? key;

  static const keyParam = 'gallerista-key';

  static final _label = RegExp(r'^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$');
  static const _reserved = {
    'www',
    'api',
    'admin',
    'app',
    'mail',
    'ftp',
    'cdn',
    'assets',
    'support',
    'status',
  };

  static String? assignedSite(Map homepage, List<String> assignedIds) {
    if (homepage['enabled'] == false) return null;
    final ids = assignedIds.isEmpty ? const ['main'] : assignedIds;
    final main = homepage['slug']?.toString();
    if (ids.contains('main') && main != null && _label.hasMatch(main)) {
      return main;
    }
    final sites = homepage['sites'];
    if (sites is! List) return null;
    for (final site in sites.whereType<Map>()) {
      final slug = site['slug']?.toString();
      if (ids.contains(site['id']?.toString()) &&
          site['enabled'] != false &&
          slug != null &&
          _label.hasMatch(slug)) {
        return slug;
      }
    }
    return null;
  }

  static String _shareRoot() {
    final root = dotenv.isInitialized
        ? (dotenv.env['GALLERY_ROOT_DOMAIN'] ?? '').trim()
        : '';
    final uri = Uri.tryParse(root.contains('://') ? root : 'https://$root');
    return uri != null && uri.host.contains('.') ? uri.host : 'gallerista.app';
  }

  static GalleryLink? tryParse(String? raw) {
    final uri = Uri.tryParse(raw?.trim() ?? '');
    if (uri == null) return null;
    final segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();
    final at = segments.indexOf('collection');
    String? site;
    String? slug;
    if (at >= 0 && segments.length >= at + 3) {
      site = segments[at + 1];
      slug = segments[at + 2];
    } else if (uri.scheme == 'https' || uri.scheme == 'http') {
      final suffix = '.${_shareRoot()}';
      if (!uri.host.endsWith(suffix) || segments.isEmpty) return null;
      site = uri.host.substring(0, uri.host.length - suffix.length);
      if (!_label.hasMatch(site) || _reserved.contains(site)) return null;
      slug = segments.first;
    }
    if (site == null || slug == null) return null;
    String? key;
    if (uri.fragment.isNotEmpty) {
      try {
        key = Uri.splitQueryString(uri.fragment)[keyParam];
      } on FormatException {
        return null;
      }
    }
    return GalleryLink(
      site: site,
      slug: slug,
      key: (key == null || key.isEmpty) ? null : key,
    );
  }

  /// QR / share URL for a gallery; [key] only for mobile-only galleries.
  static String build(
    String webOrigin,
    String site,
    String slug, {
    String? key,
    bool preferSubdomain = false,
  }) {
    final uri = Uri.tryParse(webOrigin);
    final root = _shareRoot();
    final useSubdomain =
        preferSubdomain &&
        uri != null &&
        (uri.scheme == 'https' || uri.scheme == 'http') &&
        (uri.host == root || uri.host.endsWith('.$root')) &&
        _label.hasMatch(site) &&
        !_reserved.contains(site);
    final base = useSubdomain
        ? Uri(
            scheme: uri.scheme,
            host: '$site.$root',
            port: uri.hasPort ? uri.port : null,
            pathSegments: [slug],
          ).toString()
        : '${webOrigin.replaceFirst(RegExp(r'/$'), '')}'
              '/collection/${Uri.encodeComponent(site)}/${Uri.encodeComponent(slug)}';
    return key == null ? base : '$base#$keyParam=${Uri.encodeComponent(key)}';
  }
}

/// Thrown when the gallery is mobile-only and the key is missing/invalid.
class MobileOnlyException implements Exception {
  const MobileOnlyException();
}

/// A gallery as a client sees it (public endpoint).
class PublicGallery {
  const PublicGallery({
    required this.collection,
    required this.images,
    required this.hasMore,
    required this.pinRequired,
    required this.emailRequired,
    required this.raw,
  });

  final Collection collection;
  final List<CollectionImage> images;
  final bool hasMore;
  final bool pinRequired;
  final bool emailRequired;
  final Map<String, dynamic> raw;

  Map<String, dynamic> get design => raw['design'] is Map
      ? Map<String, dynamic>.from(raw['design'] as Map)
      : {};

  bool get locked => !ownerPreview && (pinRequired || emailRequired);
  bool get ownerPreview => raw['ownerPreview'] == true;
  PublicGalleryFeatures get features =>
      PublicGalleryFeatures(raw, ownerPreview: ownerPreview);

  // Preview configured client-facing controls without performing guest writes.
  PublicGalleryFeatures get displayFeatures => PublicGalleryFeatures(raw);
}

/// Public gallery endpoints (`/public/collections/:identifier`). Every call
/// identifies the app, so "Mobile only" galleries open from any QR code or
/// link; older QR codes may also carry a per-gallery key.
class PublicGalleryApi {
  PublicGalleryApi._();

  static const pageSize = 60;

  // Guest requests are not account requests: no auth token or debug logging of PINs/selfies.
  static final Dio _public = Dio(
    BaseOptions(
      baseUrl: DioHelper.baseUrl,
      connectTimeout: const Duration(seconds: 20),
      sendTimeout: const Duration(seconds: 60),
      receiveTimeout: const Duration(seconds: 150),
    ),
  );

  /// Must match the backend's MOBILE_APP_KEY (same built-in default).
  static const _defaultAppKey = 'gallerista-app-7f3c9b21e4d84a6c';

  static String get _appKey {
    final configured = dotenv.env['MOBILE_APP_KEY']?.trim() ?? '';
    return configured.isEmpty ? _defaultAppKey : configured;
  }

  static Options _options(GalleryLink link, {bool fresh = false}) => Options(
    headers: {
      if (fresh) 'Cache-Control': 'no-cache',
      'x-gallerista-app': _appKey,
      if (link.key != null) 'x-gallerista-mobile-key': link.key,
    },
  );

  static Map<String, dynamic> _query(
    GalleryLink link, {
    String? pin,
    String? email,
    String? setId,
    int offset = 0,
  }) => {
    'siteSlug': link.site,
    'limit': pageSize,
    'offset': offset,
    if (pin != null && pin.isNotEmpty) 'pin': pin,
    if (email != null && email.isNotEmpty) 'email': email,
    'setId': ?setId,
  };

  static Future<PublicGallery> load(
    GalleryLink link, {
    String? pin,
    String? email,
    String? setId,
    String? ownerPreviewId,
  }) async {
    try {
      final res = ownerPreviewId != null
          ? await DioHelper.dio.get(
              '/collections/$ownerPreviewId/owner-preview',
              queryParameters: {
                'limit': pageSize,
                'offset': 0,
                'setId': ?setId,
              },
            )
          : await _public.get(
              '/public/collections/${Uri.encodeComponent(link.slug)}',
              queryParameters: _query(
                link,
                pin: pin,
                email: email,
                setId: setId,
              ),
              options: _options(link),
            );
      final data = Map<String, dynamic>.from((res.data as Map)['data'] as Map);
      if (ownerPreviewId != null) {
        verifyOwnerPreview(data, ownerPreviewId);
      } else {
        data.remove("ownerPreview");
      }
      final access =
          (data['settings'] is Map ? (data['settings'] as Map)['access'] : null)
              as Map? ??
          const {};
      var page = data['imagesPage'] is Map
          ? ImagesPage.fromJson(
              Map<String, dynamic>.from(data['imagesPage'] as Map),
            )
          : null;
      // Protected drafts can have an empty public preview payload.
      // Only the authenticated owner can use the existing owner image listing.
      if (ownerPreviewId != null &&
          access['pinAuthorized'] != true &&
          (page?.items.isEmpty ?? true)) {
        page = await images(
          link,
          offset: 0,
          ownerPreviewId: ownerPreviewId,
          setId:
              setId ??
              Collection.fromJson(data).sets.firstOrNull?.id ??
              'highlights',
        );
      }
      return PublicGallery(
        collection: Collection.fromJson(data),
        images:
            page?.items ??
            (data['images'] is List
                ? (data['images'] as List)
                      .whereType<Map>()
                      .map(
                        (row) => CollectionImage.fromJson(
                          Map<String, dynamic>.from(row),
                        ),
                      )
                      .toList()
                : const []),
        hasMore: page?.hasMore ?? false,
        pinRequired:
            ownerPreviewId == null &&
            access['pinRequired'] == true &&
            access['pinAuthorized'] != true,
        emailRequired:
            ownerPreviewId == null &&
            access['emailRequired'] == true &&
            access['emailAuthorized'] != true,
        raw: data,
      );
    } on DioException catch (e) {
      if (_isMobileOnly(e)) throw const MobileOnlyException();
      rethrow;
    }
  }

  static Future<ImagesPage> images(
    GalleryLink link, {
    required int offset,
    String? pin,
    String? email,
    String? setId,
    String? ownerPreviewId,
  }) async {
    try {
      final res = ownerPreviewId != null
          ? await DioHelper.dio.get(
              '/collections/$ownerPreviewId/owner-preview',
              queryParameters: {
                'limit': pageSize,
                'offset': offset,
                'setId': ?setId,
              },
            )
          : await _public.get(
              '/public/collections/${Uri.encodeComponent(link.slug)}/images',
              queryParameters: _query(
                link,
                pin: pin,
                email: email,
                setId: setId,
                offset: offset,
              ),
              options: _options(link),
            );
      var data = (res.data as Map)['data'];
      if (ownerPreviewId != null) {
        final ownerData = galleryMap(data);
        verifyOwnerPreview(ownerData, ownerPreviewId);
        final access = galleryMap(galleryMap(ownerData['settings'])['access']);
        final page = galleryMap(ownerData['imagesPage']);
        // Compatibility for older backends that gate the owner's photo page.
        if (access['pinAuthorized'] != true &&
            (page['items'] is! List || (page['items'] as List).isEmpty)) {
          final fallback = await DioHelper.dio.get(
            '/collections/$ownerPreviewId/images',
            queryParameters: {
              'limit': pageSize,
              'offset': offset,
              if (setId != null && setId != '__all__') 'setId': setId,
            },
          );
          data = galleryMap(fallback.data)['data'];
        }
      }
      final page =
          data is Map && data['items'] == null && data['imagesPage'] is Map
          ? data['imagesPage']
          : data;
      return ImagesPage.fromJson(
        page is Map ? Map<String, dynamic>.from(page) : {},
      );
    } on DioException catch (e) {
      if (_isMobileOnly(e)) throw const MobileOnlyException();
      rethrow;
    }
  }

  static void verifyOwnerPreview(
    Map<String, dynamic> data,
    String ownerPreviewId,
  ) {
    if (data['ownerPreview'] != true ||
        (data['_id'] ?? data['id'])?.toString() != ownerPreviewId) {
      throw const FormatException('Could not verify gallery owner access.');
    }
  }

  static Map<String, dynamic> _data(Response<dynamic> response) =>
      galleryMap(galleryMap(response.data)['data']);

  static Future<Map<String, dynamic>> action(
    GalleryLink link,
    String path,
    Map<String, dynamic> body,
  ) async {
    final result = await _public.post(
      '/public/collections/${Uri.encodeComponent(link.slug)}/$path',
      data: body,
      queryParameters: {'siteSlug': link.site},
      options: _options(link),
    );
    return _data(result);
  }

  static Future<Map<String, dynamic>> storeCatalog(GalleryLink link) async =>
      _data(
        await _public.get(
          '/public/collections/${Uri.encodeComponent(link.slug)}/store',
          queryParameters: {'siteSlug': link.site, 'catalogOnly': '1'},
          options: _options(link, fresh: true),
        ),
      );

  static Future<Map<String, dynamic>> verifyStorePayment(
    String provider,
    String paymentId,
  ) async {
    final id = Uri.encodeComponent(paymentId);
    return _data(
      provider == 'paypal'
          ? await _public.post(
              '/public/collections/store/paypal-order/$id/capture',
            )
          : await _public.get('/public/collections/store/checkout-session/$id'),
    );
  }

  static Future<Map<String, dynamic>> ownerDownload(
    String collectionId,
    String imageId,
  ) async => _data(
    await DioHelper.dio.get(
      '/collections/$collectionId/images/$imageId/original-download',
    ),
  );

  static Future<Map<String, dynamic>> faceList(
    GalleryLink link,
    String collectionId, {
    String? cursor,
  }) async => _data(
    await _public.get(
      '/public/face-search/$collectionId/faces',
      queryParameters: {'cursor': ?cursor},
      options: _options(link),
    ),
  );

  static Future<Map<String, dynamic>> findMe(
    GalleryLink link,
    String collectionId,
    String path,
  ) async => _data(
    await _public.post(
      '/public/face-search/$collectionId',
      options: _options(link),
      data: FormData.fromMap({'file': await MultipartFile.fromFile(path)}),
    ),
  );

  static Future<Map<String, dynamic>> findFace(
    GalleryLink link,
    String collectionId,
    String faceId,
    String reference,
  ) async => _data(
    await _public.get(
      '/public/face-search/$collectionId/faces/${Uri.encodeComponent(faceId)}',
      queryParameters: {'reference': reference},
      options: _options(link),
    ),
  );

  static bool _isMobileOnly(DioException e) {
    final body = e.response?.data;
    return e.response?.statusCode == 403 &&
        body is Map &&
        body['code'] == 'MOBILE_ONLY';
  }
}
