import 'package:gallerista/core/utils/frame_actions.dart';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:gallerista/core/network/api_error.dart';
import 'package:gallerista/core/utils/app_network_image.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/gallery_store.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';

String storeError(Object e) => galleryActionError(e, ApiError.message(e));

class StorePhotoPicker extends StatefulWidget {
  const StorePhotoPicker({
    super.key,
    required this.link,
    required this.collection,
    required this.product,
    required this.allowBulk,
    this.email,
    this.pin,
    this.selected = const [],
  });
  final GalleryLink link;
  final Collection collection;
  final Map<String, dynamic> product;
  final bool allowBulk;
  final String? email, pin;
  final List<CollectionImage> selected;
  @override
  State<StorePhotoPicker> createState() => _StorePhotoPickerState();
}

class _StorePhotoPickerState extends State<StorePhotoPicker> {
  final _rows = <CollectionImage>[];
  late final _selected = {for (final p in widget.selected) p.id: p};
  final _scroll = ScrollController();
  final _paginationFrame = FrameActionGate();
  String _set = '__all__';
  int _offset = 0, _revision = 0;
  bool _busy = false, _more = true;
  String? _error;
  @override
  void initState() {
    super.initState();
    _scroll.addListener(_nearEnd);
    _load();
  }

  @override
  void dispose() {
    _revision++;
    _paginationFrame.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _nearEnd() {
    _paginationFrame.schedule(() {
      if (mounted && _scroll.hasClients && _scroll.position.extentAfter < 500)
        _load();
    });
  }

  Future<void> _load() async {
    if (!mounted || _busy || !_more) return;
    final revision = _revision;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final page = await PublicGalleryApi.images(
        widget.link,
        offset: _offset,
        setId: _set,
        email: widget.email,
        pin: widget.pin,
      );
      if (!mounted || revision != _revision) return;
      final seen = _rows.map((p) => p.id).toSet();
      setState(() {
        _offset += page.items.length;
        _rows.addAll(
          page.items.where(
            (p) => storeCanUsePhoto(widget.product, p) && seen.add(p.id),
          ),
        );
        _more = page.hasMore && page.items.isNotEmpty;
      });
    } catch (e) {
      if (mounted && revision == _revision)
        setState(() => _error = storeError(e));
    } finally {
      if (mounted && revision == _revision) setState(() => _busy = false);
    }
  }

  void _change(String value) {
    if (_set == value) return;
    setState(() {
      _revision++;
      _set = value;
      _offset = 0;
      _rows.clear();
      _more = true;
      _busy = false;
    });
    _load();
  }

  void _toggle(CollectionImage p) => setState(() {
    if (_selected.containsKey(p.id)) {
      _selected.remove(p.id);
      return;
    }
    if (!widget.allowBulk) _selected.clear();
    if (_selected.length < 100) _selected[p.id] = p;
  });
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Choose photos')),
    body: Column(
      children: [
        if (widget.collection.sets.isNotEmpty)
          SizedBox(
            height: 56,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.all(8),
              children: [
                for (final item in [
                  const CollectionSet(id: '__all__', name: 'All photos'),
                  ...widget.collection.sets,
                ])
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(item.name),
                      selected: _set == item.id,
                      onSelected: (_) => _change(item.id),
                    ),
                  ),
              ],
            ),
          ),
        Expanded(
          child: GridView.builder(
            controller: _scroll,
            padding: const EdgeInsets.all(8),
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
              maxCrossAxisExtent: 150,
              crossAxisSpacing: 6,
              mainAxisSpacing: 6,
            ),
            itemCount: _rows.length,
            itemBuilder: (_, i) {
              final p = _rows[i], selected = _selected.containsKey(_rows[i].id);
              return InkWell(
                onTap: () => _toggle(p),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (p.isVideo && !p.hasPoster)
                      const ColoredBox(
                        color: Colors.black,
                        child: Icon(Icons.play_circle, color: Colors.white),
                      )
                    else
                      AppNetworkImage(
                        url: p.gridUrl,
                        memCacheWidth: 360,
                        allowSampleFallback: false,
                      ),
                    if (selected)
                      Container(
                        decoration: BoxDecoration(
                          border: Border.all(
                            color: Theme.of(context).colorScheme.primary,
                            width: 3,
                          ),
                        ),
                        alignment: Alignment.topRight,
                        child: const Icon(
                          Icons.check_circle,
                          color: Colors.white,
                          shadows: [Shadow(blurRadius: 6, color: Colors.black)],
                        ),
                      ),
                  ],
                ),
              );
            },
          ),
        ),
        if (_busy) const LinearProgressIndicator(),
        if (_error != null) Text(_error!),
        if (!_busy && _more)
          TextButton(onPressed: _load, child: const Text('Load more photos')),
        if (!_busy && !_more && _rows.isEmpty)
          const Padding(
            padding: EdgeInsets.all(12),
            child: Text('No eligible photos in this set.'),
          ),
      ],
    ),
    bottomNavigationBar: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: FilledButton(
          onPressed: _selected.isEmpty
              ? null
              : () => Navigator.pop(context, _selected.values.toList()),
          child: Text('Use ${_selected.length} selected photos'),
        ),
      ),
    ),
  );
}

class StoreCropPage extends StatefulWidget {
  const StoreCropPage({super.key, required this.image, required this.initial});
  final CollectionImage image;
  final Map<String, dynamic> initial;
  @override
  State<StoreCropPage> createState() => _StoreCropPageState();
}

class _StoreCropPageState extends State<StoreCropPage> {
  late final _crop = Map<String, dynamic>.of(widget.initial);
  double get aspect {
    final parts = storeText(_crop['aspectRatio']).split(':');
    return parts.length == 2 &&
            storeNumber(parts[0]) > 0 &&
            storeNumber(parts[1]) > 0
        ? storeNumber(parts[0]) / storeNumber(parts[1])
        : 4 / 3;
  }

  void _set(String key, Object value) => setState(() => _crop[key] = value);
  Widget _slider(String label, String key, double min, double max) => Row(
    children: [
      SizedBox(width: 75, child: Text(label)),
      Expanded(
        child: Slider(
          value: storeNumber(_crop[key]).clamp(min, max).toDouble(),
          min: min,
          max: max,
          onChanged: (v) => _set(key, v),
        ),
      ),
    ],
  );
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Customize photo')),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Text(
            widget.image.displayName,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 18),
          LayoutBuilder(
            builder: (_, constraints) {
              final width = math
                      .min(constraints.maxWidth, 320 * aspect)
                      .toDouble(),
                  height = width / aspect;
              return Center(
                child: SizedBox(
                  width: width,
                  height: height,
                  child: ClipRect(
                    child: ColoredBox(
                      color: Colors.white,
                      child: GestureDetector(
                        onPanUpdate: (event) => setState(() {
                          _crop['x'] =
                              (storeNumber(_crop['x']) +
                                      event.delta.dx / width * 100)
                                  .clamp(-100, 100);
                          _crop['y'] =
                              (storeNumber(_crop['y']) +
                                      event.delta.dy / height * 100)
                                  .clamp(-100, 100);
                        }),
                        child: Transform.translate(
                          offset: Offset(
                            storeNumber(_crop['x']) * width / 100,
                            storeNumber(_crop['y']) * height / 100,
                          ),
                          child: Transform.scale(
                            scale: storeNumber(_crop['zoom']),
                            child: Transform.rotate(
                              angle:
                                  storeNumber(_crop['rotation']) *
                                  math.pi /
                                  180,
                              child: AppNetworkImage(
                                url: widget.image.viewerUrl,
                                previewUrl: widget.image.gridUrl,
                                fit: _crop['fit'] == 'cover'
                                    ? BoxFit.cover
                                    : BoxFit.contain,
                                allowSampleFallback: false,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              );
            },
          ),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 12),
            child: Text('Drag the photo to adjust its position.'),
          ),
          Wrap(
            spacing: 8,
            children: [
              for (final fit in ['contain', 'cover'])
                ChoiceChip(
                  label: Text(fit == 'contain' ? 'Fit' : 'Fill'),
                  selected: _crop['fit'] == fit,
                  onSelected: (_) => _set('fit', fit),
                ),
              OutlinedButton.icon(
                onPressed: () => _set(
                  'rotation',
                  (storeNumber(_crop['rotation']) + 90) % 360,
                ),
                icon: const Icon(Icons.rotate_right),
                label: const Text('Rotate'),
              ),
              TextButton(
                onPressed: () => setState(
                  () => _crop.addAll(
                    storeDefaultCrop(storeText(_crop['aspectRatio'])),
                  ),
                ),
                child: const Text('Reset'),
              ),
            ],
          ),
          _slider('Zoom', 'zoom', 1, 3),
          _slider('Horizontal', 'x', -100, 100),
          _slider('Vertical', 'y', -100, 100),
          FilledButton(
            onPressed: () =>
                Navigator.pop(context, Map<String, dynamic>.of(_crop)),
            child: const Text('Save crop'),
          ),
        ],
      ),
    ),
  );
}

class StoreProductPage extends StatefulWidget {
  const StoreProductPage({
    super.key,
    required this.session,
    required this.collection,
    required this.product,
    this.initialPhoto,
    this.email,
    this.pin,
  });
  final GalleryStoreSession session;
  final Collection collection;
  final Map<String, dynamic> product;
  final CollectionImage? initialPhoto;
  final String? email, pin;
  @override
  State<StoreProductPage> createState() => _StoreProductPageState();
}

class _StoreProductPageState extends State<StoreProductPage> {
  late final _variants = storeVariants(widget.product);
  late final _optionGroups = _resolveOptionGroups();
  bool _useMultipleVariations = false;
  late final _quantities = <String, int>{
    if (_variants.isNotEmpty)
      storeText(
        (_variants.where((v) => v['isDefault'] == true).firstOrNull ??
            _variants.first)['id'],
      ): 1,
  };
  late List<CollectionImage> _photos = [
    if (widget.initialPhoto != null &&
        storeCanUsePhoto(widget.product, widget.initialPhoto!))
      widget.initialPhoto!,
  ];
  int _quantity = 1;
  bool _busy = false;
  String? _error;
  bool get _limited => widget.product['limitOnePerCheckout'] == true;
  bool get _canChooseMultiple =>
      _variants.length > 1 &&
      !_limited &&
      widget.product['type'] != 'digital-download';
  bool get _multi =>
      _canChooseMultiple && (_optionGroups.isEmpty || _useMultipleVariations);

  List<({String name, List<String> values, bool dropdown})>
  _resolveOptionGroups() {
    if (_variants.isEmpty) return [];
    final groups = <({String name, List<String> values, bool dropdown})>[];
    final names = <String>{};
    final rawGroups = storeRows(widget.product['options']);
    if (!rawGroups.any(
      (group) =>
          group['displayLayout'] == 'radio' ||
          group['displayLayout'] == 'dropdown',
    ))
      return [];
    for (final raw in rawGroups) {
      final name = storeText(raw['name']);
      final values = raw['values'] is List
          ? (raw['values'] as List)
                .map(storeText)
                .where((value) => value.isNotEmpty)
                .toSet()
                .toList()
          : <String>[];
      if (name.isEmpty || values.isEmpty || !names.add(name)) return [];
      groups.add((
        name: name,
        values: values,
        dropdown: raw['displayLayout'] == 'dropdown',
      ));
    }
    if (groups.isEmpty) return [];
    // Some older catalogs declare extra groups without pricing those
    // choices as variants. Keep their existing selector instead of
    // promising options that checkout cannot fulfill.
    final seen = <String>{};
    for (final variant in _variants) {
      final options = galleryMap(variant['options']);
      if (groups.any(
        (group) => !group.values.contains(storeText(options[group.name])),
      ))
        return [];
      final signature = groups
          .map((group) => group.values.indexOf(storeText(options[group.name])))
          .join(',');
      if (!seen.add(signature)) return [];
    }
    return groups;
  }

  Map<String, dynamic> get _chosenVariant => _variants.firstWhere(
    (variant) => _quantities.containsKey(storeText(variant['id'])),
    orElse: () => _variants.first,
  );

  Iterable<Map<String, dynamic>> _matchingPrefix(
    int count,
    Map<String, dynamic> current,
  ) => _variants.where((variant) {
    final options = galleryMap(variant['options']);
    for (var i = 0; i < count; i++) {
      final name = _optionGroups[i].name;
      if (storeText(options[name]) != storeText(current[name])) return false;
    }
    return true;
  });

  Widget _optionPicker(BuildContext context, int index) {
    final group = _optionGroups[index];
    final current = galleryMap(_chosenVariant['options']);
    final selected = storeText(current[group.name]);
    final compatible = _matchingPrefix(index, current).toList();
    final values = group.values
        .where(
          (value) => compatible.any(
            (variant) =>
                storeText(galleryMap(variant['options'])[group.name]) == value,
          ),
        )
        .toList();
    void choose(String value) {
      final candidates = compatible.where(
        (variant) =>
            storeText(galleryMap(variant['options'])[group.name]) == value,
      );
      // Prefer to keep the later choices when that combination exists.
      final next = candidates.firstWhere((variant) {
        final options = galleryMap(variant['options']);
        return _optionGroups
            .skip(index + 1)
            .every(
              (later) =>
                  storeText(options[later.name]) ==
                  storeText(current[later.name]),
            );
      }, orElse: () => candidates.first);
      _variantQuantity(storeText(next['id']), 1);
    }

    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(group.name, style: Theme.of(context).textTheme.titleSmall),
          if (group.dropdown)
            DropdownButton<String>(
              isExpanded: true,
              value: selected,
              items: [
                for (final value in values)
                  DropdownMenuItem(value: value, child: Text(value)),
              ],
              onChanged: _busy
                  ? null
                  : (value) {
                      if (value != null) choose(value);
                    },
            )
          else
            RadioGroup<String>(
              groupValue: selected,
              onChanged: (value) {
                if (!_busy && value != null) choose(value);
              },
              child: Column(
                children: [
                  for (final value in values)
                    RadioListTile<String>(
                      contentPadding: EdgeInsets.zero,
                      enabled: !_busy,
                      title: Text(value),
                      value: value,
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  void _toggleMultipleVariations() {
    final variantId = storeText(_chosenVariant['id']);
    setState(() {
      _useMultipleVariations = !_useMultipleVariations;
      _quantities
        ..clear()
        ..[variantId] = 1;
    });
  }

  bool get _bulk =>
      !_limited &&
      widget.product['allowBulkPurchase'] == true &&
      widget.session.settings['allowBulkBuy'] != false;
  bool get _requiresPhoto => storeRequiresPhoto(widget.product);
  Future<void> _pick() async {
    final selected = await Navigator.push<List<CollectionImage>>(
      context,
      MaterialPageRoute(
        builder: (_) => StorePhotoPicker(
          link: widget.session.link,
          collection: widget.collection,
          product: widget.product,
          allowBulk: _bulk,
          email: widget.email,
          pin: widget.pin,
          selected: _photos,
        ),
      ),
    );
    if (selected != null && mounted) setState(() => _photos = selected);
  }

  void _variantQuantity(String id, int value) => setState(() {
    if (!_multi) _quantities.clear();
    if (value == 0)
      _quantities.remove(id);
    else
      _quantities[id] = value;
  });
  List<GalleryCartItem> _entries() {
    final variants = _variants.isEmpty
        ? <Map<String, dynamic>?>[null]
        : _variants
              .where((v) => (_quantities[storeText(v['id'])] ?? 0) > 0)
              .toList();
    final targets = _requiresPhoto ? _photos : <CollectionImage?>[null];
    return [
      for (final image in targets)
        for (final v in variants)
          GalleryCartItem(
            product: widget.product,
            variant: v,
            image: image,
            quantity: _limited
                ? 1
                : v != null && _multi
                ? _quantities[storeText(v['id'])]!
                : _quantity,
          ),
    ];
  }

  Future<void> _add() async {
    if (_busy) return;
    if (_requiresPhoto && _photos.isEmpty) {
      await _pick();
      if (!mounted || _photos.isEmpty) return;
    }
    final entries = _entries();
    if (entries.isEmpty) {
      setState(() => _error = 'Choose a product option and photo.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (entries.length > 100)
        throw const FormatException(
          'Choose fewer than 101 photo and variation combinations.',
        );
      if (widget.product['allowCrop'] != false) {
        // One crop per photo, matching the web builder. Each selected size gets
        // its own aspect ratio in the server payload.
        final crops = <String, Map<String, dynamic>>{};
        for (final item in entries) {
          final image = item.image;
          if (image == null || image.isVideo) continue;
          final size = storeText(galleryMap(item.variant?['options'])['Size']);
          final aspect = storeAspect(
            size.isEmpty ? (item.variant?['label']) : size,
          );
          if (!crops.containsKey(image.id)) {
            final crop = await Navigator.push<Map<String, dynamic>>(
              context,
              MaterialPageRoute(
                builder: (_) => StoreCropPage(
                  image: image,
                  initial: storeDefaultCrop(aspect),
                ),
              ),
            );
            if (!mounted || crop == null) return;
            crops[image.id] = crop;
          }
          item.crop = {...crops[image.id]!, 'aspectRatio': aspect};
        }
      }
      widget.session.add(entries);
      for (final item in entries) {
        PublicGalleryApi.action(widget.session.link, 'store/activity', {
          'type': 'add_to_cart',
          'metadata': {
            'productId': item.productId,
            'productName': item.product['name'],
            'imageId': item.image?.id,
            'source': widget.initialPhoto == null
                ? 'public-store'
                : 'buy-photo',
            'amount': item.price * item.quantity,
            'currency': widget.session.currency,
          },
        }).then<void>((_) {}, onError: (_) {});
      }
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final product = widget.product, currency = widget.session.currency;
    final images =
        product['previewImages'] is List &&
            (product['previewImages'] as List).isNotEmpty
        ? product['previewImages'] as List
        : product['images'] is List
        ? product['images'] as List
        : const [];
    final entries = _entries();
    return Scaffold(
      appBar: AppBar(title: Text(storeText(product['name']))),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          if (images.isNotEmpty)
            SizedBox(
              height: 220,
              child: PageView(
                children: [
                  for (final url in images)
                    AppNetworkImage(
                      url: resolveImageUrl(storeText(url)),
                      fit: BoxFit.contain,
                      allowSampleFallback: false,
                    ),
                ],
              ),
            ),
          const SizedBox(height: 12),
          Text(
            storeText(product['name']),
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          Text(
            'From ${storeMoney(storeStartingPrice(product), currency)}',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          for (final key in ['description', 'productInfo', 'productionNote'])
            if (storeDescription(product[key]).isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(storeDescription(product[key])),
              ),
          if (storeRows(product['packageItems']).isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Package includes',
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
            for (final item in storeRows(product['packageItems']))
              Text(
                '${item['quantity']} x ${item['name']} ${item['variantLabel'] ?? ''}',
              ),
          ],
          if (_optionGroups.isNotEmpty && !_multi) ...[
            const SizedBox(height: 18),
            for (var index = 0; index < _optionGroups.length; index++)
              _optionPicker(context, index),
            const SizedBox(height: 8),
            Text(
              'Price: ${storeMoney(_chosenVariant['price'], currency)}',
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ] else if (_variants.isNotEmpty) ...[
            const SizedBox(height: 18),
            Text(
              _multi ? 'Select variations and quantities' : 'Choose variation',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            for (final v in _variants)
              Builder(
                builder: (_) {
                  final id = storeText(v['id']),
                      quantity = _quantities[storeText(v['id'])] ?? 0;
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(storeText(v['label'])),
                    subtitle: Text(storeMoney(v['price'], currency)),
                    leading: Icon(
                      quantity > 0
                          ? Icons.check_circle
                          : Icons.radio_button_unchecked,
                      color: quantity > 0
                          ? Theme.of(context).colorScheme.primary
                          : null,
                    ),
                    onTap: _busy
                        ? null
                        : () => _variantQuantity(
                            id,
                            _multi && quantity > 0 ? 0 : 1,
                          ),
                    trailing: _multi
                        ? StoreQuantity(
                            value: quantity,
                            min: 0,
                            onChanged: _busy
                                ? null
                                : (value) => _variantQuantity(id, value),
                          )
                        : null,
                  );
                },
              ),
          ],
          if (_optionGroups.isNotEmpty && _canChooseMultiple)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: _busy ? null : _toggleMultipleVariations,
                child: Text(
                  _multi ? 'Choose one variation' : 'Order multiple variations',
                ),
              ),
            ),
          if (!_limited && !_multi)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Quantity'),
              trailing: StoreQuantity(
                value: _quantity,
                onChanged: _busy
                    ? null
                    : (value) => setState(() => _quantity = value),
              ),
            ),
          if (_requiresPhoto) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: _busy ? null : _pick,
              icon: const Icon(Icons.photo_library_outlined),
              label: Text(
                _photos.isEmpty
                    ? 'Choose photo'
                    : 'Change ${_photos.length} selected photo(s)',
              ),
            ),
            if (_photos.isNotEmpty)
              SizedBox(
                height: 100,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  children: [
                    for (final photo in _photos)
                      Padding(
                        padding: const EdgeInsets.all(4),
                        child: SizedBox(
                          width: 90,
                          child: photo.isVideo && !photo.hasPoster
                              ? const Icon(Icons.play_circle)
                              : AppNetworkImage(
                                  url: photo.gridUrl,
                                  allowSampleFallback: false,
                                ),
                        ),
                      ),
                  ],
                ),
              ),
          ],
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(10),
              child: Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          const SizedBox(height: 16),
          if (entries.isNotEmpty)
            Text(
              'Subtotal: ${storeMoney(entries.fold<double>(0, (sum, item) => sum + item.price * item.quantity), currency)}',
            ),
          FilledButton(
            onPressed: _busy ? null : _add,
            child: Text(_busy ? 'Preparing...' : 'Add to cart'),
          ),
        ],
      ),
    );
  }
}

class StoreQuantity extends StatelessWidget {
  const StoreQuantity({
    super.key,
    required this.value,
    required this.onChanged,
    this.min = 1,
    this.max = 99,
  });
  final int value, min, max;
  final ValueChanged<int>? onChanged;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      IconButton(
        tooltip: 'Decrease quantity',
        onPressed: onChanged == null || value <= min
            ? null
            : () => onChanged!(value - 1),
        icon: const Icon(Icons.remove_circle_outline),
      ),
      Text('$value'),
      IconButton(
        tooltip: 'Increase quantity',
        onPressed: onChanged == null || value >= max
            ? null
            : () => onChanged!(value + 1),
        icon: const Icon(Icons.add_circle_outline),
      ),
    ],
  );
}
