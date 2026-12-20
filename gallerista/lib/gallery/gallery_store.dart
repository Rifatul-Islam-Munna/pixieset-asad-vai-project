import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:intl/intl.dart';

List<Map<String, dynamic>> storeRows(Object? value) =>
    value is List ? value.whereType<Map>().map(galleryMap).toList() : [];
String storeText(Object? value) => value?.toString().trim() ?? '';
double storeNumber(Object? value) => double.tryParse(storeText(value)) ?? 0;
String storeMoney(Object? value, String currency) =>
    NumberFormat.simpleCurrency(name: currency).format(storeNumber(value));
String storeDescription(Object? value) => storeText(value)
    .replaceAll(RegExp(r'<[^>]*>'), ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll(RegExp(r'\s+'), ' ')
    .trim();
String storeCategory(Map<String, dynamic> p) => switch (p['type']) {
  'digital-download' => 'Digital Downloads',
  'package' => 'Packages',
  _ => storeText(p['category']).isEmpty ? 'Other' : storeText(p['category']),
};
List<Map<String, dynamic>> storeVariants(Map<String, dynamic> p) =>
    storeRows(p['variants']).where((v) => v['hidden'] != true).toList()..sort(
      (a, b) =>
          storeNumber(a['sortOrder']).compareTo(storeNumber(b['sortOrder'])),
    );
bool storeRequiresPhoto(Map<String, dynamic> p) =>
    p['requiresPhoto'] != false && p['noImageRequired'] != true;
bool storeCanUsePhoto(Map<String, dynamic> p, CollectionImage image) =>
    !image.isVideo || p['type'] == 'digital-download';
double storeStartingPrice(Map<String, dynamic> p) {
  final variants = storeVariants(p);
  if (variants.isEmpty) return storeNumber(p['price']);
  return variants
      .map((v) => storeNumber(v['price']))
      .reduce((a, b) => a < b ? a : b);
}

String storeAspect(Object? label) {
  final match = RegExp(
    r'(\d+(?:\.\d+)?)\s*[xX\u00D7]\s*(\d+(?:\.\d+)?)',
  ).firstMatch(storeText(label));
  if (match == null || storeNumber(match[1]) <= 0 || storeNumber(match[2]) <= 0)
    return '4:3';
  return '${match[1]}:${match[2]}';
}

Map<String, dynamic> storeDefaultCrop(String aspect) => {
  'x': 0.0,
  'y': 0.0,
  'width': 100,
  'height': 100,
  'zoom': 1.0,
  'rotation': 0.0,
  'aspectRatio': aspect,
  'fit': 'contain',
};
bool storeShippingApplies(Map<String, dynamic> method, String country) {
  final region = storeText(method['region']).toLowerCase();
  final destination = country.trim().toLowerCase();
  return region.isEmpty ||
      region == 'all' ||
      region == 'worldwide' ||
      (destination.isNotEmpty && region == destination) ||
      galleryBool(method['shipInternational']);
}

class GalleryCartItem {
  GalleryCartItem({
    required this.product,
    this.variant,
    this.image,
    this.crop,
    this.quantity = 1,
  });
  final Map<String, dynamic> product;
  final Map<String, dynamic>? variant;
  final CollectionImage? image;
  Map<String, dynamic>? crop;
  int quantity;
  bool get limited => product['limitOnePerCheckout'] == true;
  bool get digital => product['type'] == 'digital-download';
  double get price => storeNumber(variant?['price'] ?? product['price']);
  String get productId => storeText(product['_id']);
  Map<String, dynamic> toRequest() => {
    'productId': productId,
    if (variant != null) 'variantId': variant!['id'],
    if (image != null) 'imageId': image!.id,
    if (crop != null) 'crop': crop,
    'quantity': limited ? 1 : quantity.clamp(1, 99),
  };
}

/// Scoped to the open native gallery: catalog, cart and pending checkout.
class GalleryStoreSession {
  GalleryStoreSession({
    required this.link,
    required this.collectionId,
    Future<Map<String, dynamic>> Function(GalleryLink)? catalogLoader,
  }) : _catalogLoader = catalogLoader ?? PublicGalleryApi.storeCatalog;

  final Future<Map<String, dynamic>> Function(GalleryLink) _catalogLoader;
  final GalleryLink link;
  final String collectionId;
  Map<String, dynamic>? data;
  Future<Map<String, dynamic>>? _loading;
  final cart = <GalleryCartItem>[];
  Map<String, dynamic>? pending;
  String get currency => storeText(settings['currency']).isEmpty
      ? 'EUR'
      : storeText(settings['currency']);
  Map<String, dynamic> get settings => galleryMap(data?['store']);
  List<Map<String, dynamic>> get products =>
      storeRows(data?['products']).where((p) => p['active'] != false).toList();
  int get count => cart.fold(0, (sum, item) => sum + item.quantity);
  Future<Map<String, dynamic>> load({bool refresh = false}) async {
    if (_loading != null) return _loading!;
    if (!refresh && data != null) return data!;
    final request = _catalogLoader(link).then((result) {
      if (storeText(galleryMap(result['collection'])['_id']) != collectionId) {
        throw const FormatException('The store belongs to another gallery.');
      }
      // Do not keep photo URLs returned by older servers. Use the authorized gallery API instead.
      result['collection'] = {
        ...galleryMap(result['collection']),
        'images': [],
      };
      return data = result;
    });
    _loading = request;
    try {
      return await request;
    } finally {
      _loading = null;
    }
  }

  void add(List<GalleryCartItem> entries) {
    if (pending != null)
      throw const FormatException(
        'Finish checking your pending payment first.',
      );
    if (cart.length + entries.length > 100)
      throw const FormatException('The cart supports up to 100 items.');
    final limited = cart
        .where((i) => i.limited)
        .map((i) => i.productId)
        .toSet();
    for (final item in entries) {
      if (item.limited && !limited.add(item.productId)) {
        throw const FormatException(
          'This product can only be ordered once per checkout.',
        );
      }
    }
    cart.addAll(entries);
  }
}
