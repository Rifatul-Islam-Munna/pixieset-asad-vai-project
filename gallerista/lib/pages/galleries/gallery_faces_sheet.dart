import 'package:flutter/material.dart';
import 'package:gallerista/core/utils/app_network_image.dart';
import 'package:gallerista/core/network/api_error.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';

class GalleryFacesSheet extends StatefulWidget {
  const GalleryFacesSheet({
    super.key,
    required this.link,
    required this.collectionId,
  });
  final GalleryLink link;
  final String collectionId;
  @override
  State<GalleryFacesSheet> createState() => _GalleryFacesSheetState();
}

class _GalleryFacesSheetState extends State<GalleryFacesSheet> {
  final _faces = <Map<String, dynamic>>[];
  String? _cursor, _error;
  bool _loading = false, _ready = true;
  int _minimum = 2;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool next = false}) async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await PublicGalleryApi.faceList(
        widget.link,
        widget.collectionId,
        cursor: next ? _cursor : null,
      );
      if (!mounted) return;
      if ('${data['collectionId']}' != widget.collectionId)
        throw const FormatException('Face list belongs to another gallery.');
      final minimum = int.tryParse('${data['minPhotos']}') ?? 2;
      final rows = data['faces'];
      final selected = rows is List
          ? rows
                .whereType<Map>()
                .map(galleryMap)
                .where(
                  (f) =>
                      f['id'] is String &&
                      f['reference'] is String &&
                      '${f['reference']}'.isNotEmpty &&
                      f['imageUrl'] is String &&
                      f['box'] is Map &&
                      (num.tryParse('${f['photoCount']}') ?? 0) >=
                          (minimum < 2 ? 2 : minimum),
                )
                .toList()
          : <Map<String, dynamic>>[];
      setState(() {
        _minimum = minimum < 2 ? 2 : minimum;
        _ready = data['ready'] != false;
        if (!next) _faces.clear();
        final ids = _faces.map((f) => f['id']).toSet();
        _faces.addAll(selected.where((f) => ids.add(f['id'])));
        _faces.sort(
          (a, b) => (num.tryParse('${b['photoCount']}') ?? 0).compareTo(
            num.tryParse('${a['photoCount']}') ?? 0,
          ),
        );
        _cursor = data['nextCursor'] is String
            ? data['nextCursor'] as String
            : null;
      });
    } catch (e) {
      if (mounted)
        setState(() => _error = galleryActionError(e, ApiError.message(e)));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SizedBox(
      height: MediaQuery.sizeOf(context).height * .76,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 12, 8),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Find photos by face',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      Text(
                        'Select a face to see matching photos. At least $_minimum photos per face.',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Refresh faces',
                  onPressed: _loading ? null : () => _load(),
                  icon: const Icon(Icons.refresh),
                ),
                IconButton(
                  tooltip: 'Close',
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(_error!, textAlign: TextAlign.center),
            ),
          if (!_ready && _faces.isEmpty)
            const Padding(
              padding: EdgeInsets.all(20),
              child: Text(
                'Faces are still being indexed. Refresh again when processing finishes.',
              ),
            ),
          Expanded(
            child: _faces.isEmpty && !_loading && _ready && _error == null
                ? const Center(
                    child: Text('No grouped faces are available yet.'),
                  )
                : GridView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: _faces.length,
                    gridDelegate:
                        const SliverGridDelegateWithMaxCrossAxisExtent(
                          maxCrossAxisExtent: 126,
                          mainAxisExtent: 130,
                          crossAxisSpacing: 8,
                          mainAxisSpacing: 8,
                        ),
                    itemBuilder: (_, i) {
                      final f = _faces[i];
                      final box = galleryMap(f['box']);
                      double n(String key) =>
                          (num.tryParse('${box[key]}') ?? 0).toDouble();
                      final x = (n('x') + n('width') / 2)
                          .clamp(0, 100)
                          .toDouble();
                      final y = (n('y') + n('height') / 2)
                          .clamp(0, 100)
                          .toDouble();
                      final verified = f['verifiedPhotoCount'];
                      return InkWell(
                        borderRadius: BorderRadius.circular(12),
                        onTap: () => Navigator.pop(context, f),
                        child: Column(
                          children: [
                            SizedBox(
                              width: 82,
                              height: 82,
                              child: ClipOval(
                                child: AppNetworkImage(
                                  url: resolveImageUrl(f['imageUrl'] as String),
                                  alignment: Alignment(x / 50 - 1, y / 50 - 1),
                                  fit: BoxFit.cover,
                                ),
                              ),
                            ),
                            const SizedBox(height: 5),
                            Text(
                              '${verified ?? f['photoCount']} photos',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
          if (_cursor != null)
            Padding(
              padding: const EdgeInsets.all(12),
              child: OutlinedButton(
                onPressed: _loading ? null : () => _load(next: true),
                child: const Text('Load more faces'),
              ),
            ),
        ],
      ),
    ),
  );
}
