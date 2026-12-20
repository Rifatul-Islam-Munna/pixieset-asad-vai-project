import 'package:flutter_test/flutter_test.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';

void main() {
  test(
    'an assigned gallery copies its enabled tenant subdomain and scans back',
    () {
      final gallery = Collection.fromJson({
        '_id': '123',
        'slug': 'spring-wedding',
        'homepageSiteIds': ['paused', 'weddings'],
      });
      final site = GalleryLink.assignedSite({
        'slug': 'studio',
        'enabled': true,
        'sites': [
          {'id': 'paused', 'slug': 'paused', 'enabled': false},
          {'id': 'weddings', 'slug': 'wedding-studio', 'enabled': true},
        ],
      }, gallery.homepageSiteIds);
      expect(site, 'wedding-studio');
      final link = GalleryLink.build(
        'https://www.gallerista.app',
        site!,
        gallery.slug!,
        key: 'legacy code',
        preferSubdomain: true,
      );
      expect(
        link,
        'https://wedding-studio.gallerista.app/spring-wedding#gallerista-key=legacy%20code',
      );
      final parsed = GalleryLink.tryParse(link);
      expect(parsed?.site, 'wedding-studio');
      expect(parsed?.slug, 'spring-wedding');
      expect(parsed?.key, 'legacy code');
    },
  );

  test(
    'old gallery links still parse, and foreign or reserved hosts do not',
    () {
      final link = GalleryLink.tryParse(
        'http://localhost:3000/collection/studio/portraits',
      );
      expect(link?.site, 'studio');
      expect(link?.slug, 'portraits');
      expect(
        GalleryLink.tryParse('https://api.gallerista.app/portraits'),
        isNull,
      );
      expect(
        GalleryLink.tryParse('https://studio.gallerista.app.test/portraits'),
        isNull,
      );
      expect(GalleryLink.assignedSite({'slug': 'studio'}, []), 'studio');
      expect(GalleryLink.assignedSite({'slug': 'studio'}, ['deleted']), isNull);
    },
  );
}
