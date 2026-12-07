import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_staggered_grid_view/flutter_staggered_grid_view.dart';
import 'package:gallerista/core/utils/app_network_image.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/pages/galleries/collection_thumbnail.dart';

/// Same intrinsic image proportions as the public web gallery.
/// Unknown legacy dimensions are resolved by the thumbnail itself.
double? galleryPhotoAspect(CollectionImage photo) {
  final width = photo.width ?? 0;
  final height = photo.height ?? 0;
  if (width > 0 && height > 0) return width / height;
  return photo.isVideo ? 16 / 9 : null;
}

class GalleryMasonryGrid extends StatelessWidget {
  const GalleryMasonryGrid({
    super.key,
    required this.columns,
    required this.gap,
    required this.photos,
    required this.itemBuilder,
  });
  final int columns;
  final double gap;
  final List<CollectionImage> photos;
  final IndexedWidgetBuilder itemBuilder;

  @override
  Widget build(BuildContext context) {
    final indices = <String, int>{
      for (var i = 0; i < photos.length; i++) photos[i].id: i,
    };
    return SliverMasonryGrid(
      gridDelegate: SliverSimpleGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: columns,
      ),
      mainAxisSpacing: gap,
      crossAxisSpacing: gap,
      delegate: SliverChildBuilderDelegate(
        (context, i) => KeyedSubtree(
          key: ValueKey(photos[i].id),
          child: itemBuilder(context, i),
        ),
        childCount: photos.length,
        addAutomaticKeepAlives: false,
        findChildIndexCallback: (key) =>
            key is ValueKey<String> ? indices[key.value] : null,
      ),
    );
  }
}

class GalleryPhotoTile extends StatelessWidget {
  const GalleryPhotoTile({
    super.key,
    required this.photo,
    required this.memCacheWidth,
    required this.onOpen,
    this.showFilename = false,
  });
  final CollectionImage photo;
  final int memCacheWidth;
  final VoidCallback onOpen;
  final bool showFilename;

  Widget _image() {
    final aspect = galleryPhotoAspect(photo);
    if (photo.isVideo) {
      return AspectRatio(
        aspectRatio: aspect ?? 16 / 9,
        child: CollectionThumbnail(image: photo, memCacheWidth: memCacheWidth),
      );
    }
    if (aspect != null) {
      return AspectRatio(
        aspectRatio: aspect,
        child: AppNetworkImage(
          url: photo.gridUrl,
          memCacheWidth: memCacheWidth,
          fit: BoxFit.contain,
          allowSampleFallback: false,
        ),
      );
    }
    // Legacy images need no extra dimension request. The cached thumbnail
    // naturally sizes the tile on decode, rather than permanently cropping it.
    if (photo.gridUrl.isEmpty) return _placeholder();
    return CachedNetworkImage(
      imageUrl: photo.gridUrl,
      memCacheWidth: memCacheWidth,
      fit: BoxFit.fitWidth,
      width: double.infinity,
      fadeInDuration: const Duration(milliseconds: 180),
      imageBuilder: (_, provider) => Image(
        image: provider,
        width: double.infinity,
        fit: BoxFit.fitWidth,
        excludeFromSemantics: true,
      ),
      placeholder: (_, _) => _placeholder(),
      errorWidget: (_, _, _) => _placeholder(broken: true),
    );
  }

  Widget _placeholder({bool broken = false}) => AspectRatio(
    aspectRatio: 4 / 3,
    child: ColoredBox(
      color: const Color(0xffeeeeee),
      child: Center(
        child: broken
            ? const Icon(Icons.broken_image_outlined, color: Colors.black38)
            : const SizedBox.shrink(),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Stack(
        children: [
          Semantics(
            button: true,
            label: 'Open ${photo.displayName}',
            child: GestureDetector(
              onTap: onOpen,
              behavior: HitTestBehavior.opaque,
              child: _image(),
            ),
          ),
          if (photo.isVideo)
            const Positioned.fill(
              child: IgnorePointer(
                child: Center(
                  child: Icon(
                    Icons.play_circle_fill_rounded,
                    color: Colors.white,
                    size: 32,
                  ),
                ),
              ),
            ),
        ],
      ),
      if (showFilename)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
          child: Text(
            photo.displayName,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
    ],
  );
}
