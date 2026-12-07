import 'package:gallerista/gallery/public_gallery_features.dart';

const galleryLanguages = [
  'English',
  'Spanish',
  'French',
  'German',
  'Greek',
  'Arabic',
];
const galleryCategories = [
  'Wedding',
  'Pre wedding',
  'Baptism',
  'Party',
  'Event',
  'Birthday party',
  'Portrait session',
  'Fashion',
  'Sports',
  'Family',
  'Travel',
  'Editorial',
  'Commercial',
  'Food styling',
  'Architecture',
  'Custom label',
];
const gallerySettingsDefaults = <String, Map<String, dynamic>>{
  'general': {
    'emailRegistration': false,
    'marketingSubscription': true,
    'galleryAssist': false,
    'slideshow': true,
    'slideshowSpeed': 'regular',
    'slideshowAutoLoop': true,
    'socialSharing': true,
    'mobileOnly': false,
    'language': 'English',
  },
  'preferences': {
    'filenameDisplay': 'show',
    'searchEngineVisibility': 'homepage',
    'sharpeningLevel': 'optimal',
    'rawPhotoSupport': false,
    'termsOfService': '',
    'privacyPolicy': '',
  },
  'download': {
    'photoDownload': true,
    'galleryDownload': true,
    'singlePhotoDownload': true,
    'singlePhotoDownloadEmailTracking': true,
    'restrictedSinglePhotoDownloadSize': false,
    'highResolution': true,
    'highResolutionSize': '3600px',
    'webSize': true,
    'webSizePx': '1024px',
    'videoDownload': false,
    'downloadPin': false,
    'downloadPinCode': '1234',
    'restrictDownloads': false,
    'limitDownloads': false,
    'limitPinUsage': '',
  },
  'favorite': {
    'favoritePhotos': true,
    'favoriteNotes': true,
    'maxFavorites': '',
    'description': '',
    'autoShareToPrintShop': false,
    'printShopEmail': '',
  },
  'store': {
    'storeStatus': false,
    'enabled': false,
    'productPreview': false,
    'showBuyPhotoButton': true,
    'showPrintStoreNav': true,
    'allowBulkBuy': true,
    'printRequestsEnabled': false,
    'requireProfessionalInfo': false,
    'freePrintSizes': ['4 x 6', '5 x 7', '8 x 10', '8 x 12'],
    'freePrintPapers': ['Glossy', 'Matte'],
    'printLabEmail': '',
    'notifyPrintLabForFreeRequests': false,
    'notifyPrintLabForPaidOrders': false,
    'priceSheetId': '',
    'minimumOrderAmount': 0,
  },
  'access': {'pinEnabled': false, 'pinCode': ''},
};

List<String> cleanGalleryOptions(Iterable<Object?> values) {
  final seen = <String>{};
  return values
      .map((v) => v?.toString().trim() ?? '')
      .where((v) => v.isNotEmpty)
      .map((v) => v.length > 80 ? v.substring(0, 80) : v)
      .where((v) => seen.add(v.toLowerCase()))
      .take(50)
      .toList();
}

List<String> galleryStrings(Object? value) =>
    value is List ? value.map((v) => v.toString()).toList() : [];
List<String> galleryEmails(String value) => value
    .split(RegExp(r'[\s,;]+'))
    .map((v) => v.trim().toLowerCase())
    .where((v) => v.isNotEmpty)
    .toSet()
    .toList();
bool validGalleryEmail(String value) =>
    RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(value.trim());

/// Overlay only edited keys on the most recent server snapshot, not stale forms.
/// Keep unknown keys, access requests and design / integration settings untouched.
Map<String, dynamic> mergeGallerySettings(
  Map<String, dynamic> latest,
  Map<String, Map<String, dynamic>> changes,
) {
  final settings = galleryMap(latest['settings']);
  for (final entry in changes.entries) {
    settings[entry.key] = {...galleryMap(settings[entry.key]), ...entry.value};
  }
  return settings;
}

String? validateGallerySettings(
  Map<String, dynamic> settings,
  Map<String, dynamic> top,
  Set<String> changedGroups,
) {
  Map<String, dynamic> group(String name) => {
    ...gallerySettingsDefaults[name] ?? {},
    ...galleryMap(settings[name]),
  };
  if (top.containsKey('name') && top['name'].toString().trim().isEmpty)
    return 'Enter a gallery name.';
  if (top.containsKey('slug') && top['slug'].toString().trim().isEmpty)
    return 'Enter a gallery URL.';
  if (top.containsKey('clientEmails') &&
      galleryStrings(top['clientEmails']).any((v) => !validGalleryEmail(v)))
    return 'Enter valid client email addresses.';
  if (changedGroups.contains('access')) {
    final access = group('access');
    if (galleryBool(access['pinEnabled']) &&
        access['pinCode'].toString().trim().isEmpty)
      return 'Enter a gallery PIN.';
    if (galleryStrings(
      access['allowedEmails'],
    ).any((v) => !validGalleryEmail(v)))
      return 'Enter valid allowed email addresses.';
  }
  if (changedGroups.contains('download')) {
    final d = group('download');
    if (galleryBool(d['downloadPin']) &&
        d['downloadPinCode'].toString().trim().isEmpty)
      return 'Enter a download PIN.';
    final count = d['limitPinUsage'].toString().trim();
    if (galleryBool(d['limitDownloads']) && (int.tryParse(count) ?? 0) <= 0)
      return 'Enter a positive download limit.';
  }
  if (changedGroups.contains('favorite')) {
    final f = group('favorite');
    if (galleryBool(f['autoShareToPrintShop']) &&
        !validGalleryEmail(f['printShopEmail'].toString()))
      return 'Enter a valid print-shop email.';
  }
  if (changedGroups.contains('store')) {
    final store = group('store');
    if (galleryBool(store['printRequestsEnabled']) &&
        galleryStrings(store['freePrintSizes']).isEmpty)
      return 'Add at least one print size.';
    if (galleryBool(store['printRequestsEnabled']) &&
        galleryStrings(store['freePrintPapers']).isEmpty)
      return 'Add at least one paper type.';
    if ((galleryBool(store['notifyPrintLabForFreeRequests']) ||
            galleryBool(store['notifyPrintLabForPaidOrders'])) &&
        !validGalleryEmail(store['printLabEmail'].toString()))
      return 'Enter a valid print-company email before enabling notifications.';
    final amount = double.tryParse(store['minimumOrderAmount'].toString());
    if (amount == null || !amount.isFinite || amount < 0)
      return 'Enter a valid minimum order amount.';
  }
  return null;
}
