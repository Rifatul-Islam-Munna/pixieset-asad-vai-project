import 'package:gallerista/gallery/collection_models.dart';

Map<String, dynamic> galleryMap(Object? value) =>
    value is Map ? Map<String, dynamic>.from(value) : {};
bool galleryBool(Object? value, {bool fallback = false}) {
  if (value == null) return fallback;
  return value == true || value == 1 || value == 'true' || value == '1';
}

/// Client-side controls mirror the web settings. The server remains authoritative.
class PublicGalleryFeatures {
  PublicGalleryFeatures(Map<String, dynamic> raw, {this.ownerPreview = false})
    : settings = galleryMap(raw['settings']),
      plan = galleryMap(raw['planCapabilities']),
      preferences = {
        ...galleryMap(raw['preferences']),
        ...galleryMap(galleryMap(raw['settings'])['preferences']),
      };
  final Map<String, dynamic> settings, plan, preferences;
  bool get showFilename =>
      (preferences['filenameDisplay'] ?? general['filenameDisplay'] ?? 'show')
          .toString()
          .toLowerCase() !=
      'hide';
  final bool ownerPreview;
  Map<String, dynamic> get general => galleryMap(settings['general']);
  Map<String, dynamic> get download => galleryMap(settings['download']);
  Map<String, dynamic> get favorite => galleryMap(settings['favorite']);
  Map<String, dynamic> get access => galleryMap(settings['access']);
  Map<String, dynamic> get store => galleryMap(settings['store']);
  bool get paidStore =>
      !ownerPreview &&
      plan['store'] != false &&
      (galleryBool(store['enabled']) || galleryBool(store['storeStatus']));
  bool get storeNav =>
      paidStore && galleryBool(store['showPrintStoreNav'], fallback: true);
  bool get buyPhoto =>
      paidStore && galleryBool(store['showBuyPhotoButton'], fallback: true);
  bool get printRequests =>
      !ownerPreview && galleryBool(store['printRequestsEnabled']);
  bool get galleryAssist => galleryBool(general['galleryAssist']);
  bool get share =>
      galleryBool(general['socialSharing'], fallback: true) && !ownerPreview;
  bool get slideshow => galleryBool(general['slideshow'], fallback: true);
  bool get favorites =>
      !ownerPreview && galleryBool(favorite['favoritePhotos'], fallback: true);
  bool get faceSearch => !ownerPreview && plan['aiFaceSearch'] == true;
  bool get faces => faceSearch && plan['advancedFaceSearch'] == true;
  bool get downloads => plan['downloads'] != false;
  bool get photos =>
      downloads && galleryBool(download['photoDownload'], fallback: true);
  bool get bulk =>
      !ownerPreview &&
      photos &&
      galleryBool(download['galleryDownload'], fallback: true);
  bool canDownload(CollectionImage image) =>
      downloads &&
      (image.isVideo
          ? galleryBool(download['videoDownload'])
          : photos &&
                galleryBool(download['singlePhotoDownload'], fallback: true));
  bool get downloadPin => !ownerPreview && galleryBool(download['downloadPin']);
  bool requiresDownloadEmail(String scope) =>
      !ownerPreview &&
      (scope != 'single' ||
          access['emailRequired'] == true ||
          (access['pinRequired'] != true &&
              galleryBool(general['emailRegistration'])) ||
          galleryBool(download['restrictDownloads']) ||
          (galleryBool(download['limitDownloads']) &&
              (num.tryParse('${download['limitPinUsage']}') ?? 0) > 0));
  Duration get slideshowDelay => Duration(
    milliseconds: switch (general['slideshowSpeed']) {
      'slow' => 5200,
      'fast' => 1800,
      _ => 3200,
    },
  );
  bool get slideshowLoop =>
      galleryBool(general['slideshowAutoLoop'], fallback: true);
}

/// Never show an unverified or cross-gallery match from an older backend.
List<CollectionImage> verifiedFaceImages(
  Map<String, dynamic> data,
  String collectionId,
) {
  final matching = galleryMap(data['matching']);
  final threshold = matching['similarityThreshold'];
  final images = data['images'];
  if (matching['policyVersion'] != 3 ||
      matching['metric'] != 'cosine' ||
      matching['verifiedVectors'] != true ||
      threshold is! num ||
      !threshold.isFinite ||
      threshold < .1 ||
      threshold > .99 ||
      '${data['collectionId']}' != collectionId ||
      images is! List ||
      data['count'] != images.length) {
    throw const FormatException(
      'Face results could not be verified. Please refresh and try again.',
    );
  }
  final ids = <String>{};
  return images.map((item) {
    final row = galleryMap(item);
    final id = row['_id'];
    final score = row['faceScore'];
    if (id is! String ||
        id.isEmpty ||
        !ids.add(id) ||
        score is! num ||
        !score.isFinite ||
        score < threshold ||
        score > 1) {
      throw const FormatException(
        'Face results could not be verified. Please refresh and try again.',
      );
    }
    return CollectionImage.fromJson(row);
  }).toList();
}

String? deliveryToken(String url) {
  final parts = Uri.tryParse(url)?.pathSegments ?? const <String>[];
  if (parts.length < 2 || parts[parts.length - 2] != 'download') return null;
  final token = parts.last;
  return RegExp(r'^[a-fA-F0-9]{64}$').hasMatch(token) ? token : null;
}

String galleryActionError(Object error, String fallback) =>
    error is FormatException ? error.message : fallback;
