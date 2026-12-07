import 'package:flutter/material.dart';
import 'package:gallerista/gallery/account_settings_api.dart';
import 'package:gallerista/gallery/gallery_fonts.dart';

Future<GalleryFontChoice?> pickGalleryFont(
  BuildContext context, {
  required GalleryFontChoice selected,
  required bool cover,
  required TextStyle base,
  required Future<List<SettingRecord>> Function() loadFonts,
}) => showModalBottomSheet<GalleryFontChoice>(
  context: context,
  useSafeArea: true,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => _GalleryFontPicker(
    selected: selected,
    cover: cover,
    base: base,
    loadFonts: loadFonts,
  ),
);

class _GalleryFontPicker extends StatefulWidget {
  const _GalleryFontPicker({
    required this.selected,
    required this.cover,
    required this.base,
    required this.loadFonts,
  });
  final GalleryFontChoice selected;
  final bool cover;
  final TextStyle base;
  final Future<List<SettingRecord>> Function() loadFonts;
  @override
  State<_GalleryFontPicker> createState() => _GalleryFontPickerState();
}

class _GalleryFontPickerState extends State<_GalleryFontPicker> {
  String _category = 'All', _search = '';
  late Future<List<SettingRecord>> _future = widget.loadFonts();
  List<GalleryFontOption> _uploaded(List<SettingRecord> records) => [
    for (final record in records)
      if (record.localId.startsWith('font:') &&
          (record.data['url']?.toString().trim().isNotEmpty ?? false))
        GalleryFontOption(
          record.data['name']?.toString() ?? record.name,
          '',
          [record.data['category']?.toString() ?? 'English'],
          url: record.data['url'].toString(),
          saved: true,
        ),
  ];

  @override
  Widget build(BuildContext context) => SizedBox(
    height: MediaQuery.sizeOf(context).height * .82,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
          child: Text(
            widget.cover ? 'Cover photo font' : 'Gallery font',
            style: Theme.of(context).textTheme.titleLarge,
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Text(
            widget.cover
                ? 'Choose the font for the title, studio name, date and button.'
                : 'Choose the font for the gallery text.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 4),
          child: TextField(
            onChanged: (value) =>
                setState(() => _search = value.trim().toLowerCase()),
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'Search fonts',
              isDense: true,
            ),
          ),
        ),
        SizedBox(
          height: 52,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            children: [
              for (final category in galleryFontCategories)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(category),
                    selected: _category == category,
                    onSelected: (_) => setState(() => _category = category),
                  ),
                ),
            ],
          ),
        ),
        if (widget.cover)
          ListTile(
            leading: const Icon(Icons.text_fields),
            title: const Text('Use gallery font'),
            trailing: widget.selected.name.isEmpty
                ? const Icon(Icons.check_circle_outline)
                : null,
            onTap: () =>
                Navigator.pop(context, const GalleryFontChoice('', '')),
          ),
        const Divider(height: 1),
        Expanded(
          child: FutureBuilder<List<SettingRecord>>(
            future: _future,
            builder: (context, snapshot) {
              final rows =
                  [...galleryFontOptions, ..._uploaded(snapshot.data ?? [])]
                      .where(
                        (o) =>
                            o.matches(_category, cover: widget.cover) &&
                            o.name.toLowerCase().contains(_search),
                      )
                      .toList();
              return ListView.builder(
                padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
                itemCount: rows.length + 1,
                itemBuilder: (context, index) {
                  if (index == rows.length) {
                    if (snapshot.connectionState != ConnectionState.done)
                      return const Padding(
                        padding: EdgeInsets.all(18),
                        child: LinearProgressIndicator(),
                      );
                    if (snapshot.hasError)
                      return ListTile(
                        title: const Text('Could not load My Fonts'),
                        trailing: TextButton(
                          onPressed: () =>
                              setState(() => _future = widget.loadFonts()),
                          child: const Text('Retry'),
                        ),
                      );
                    if (rows.isEmpty)
                      return const Padding(
                        padding: EdgeInsets.all(18),
                        child: Text(
                          'No fonts in this category. Upload your own fonts from the web dashboard.',
                        ),
                      );
                    return const Padding(
                      padding: EdgeInsets.all(14),
                      child: Text(
                        'My Fonts uses your uploaded web font library. TTF, OTF and WOFF fonts can be used natively; WOFF2-only files need a TTF/OTF version.',
                        style: TextStyle(fontSize: 12),
                      ),
                    );
                  }
                  final font = rows[index],
                      choice = GalleryFontChoice(font.name, font.url);
                  final sample = galleryFontSample(
                    _category == 'All' || _category == 'My Fonts'
                        ? font.categories.first
                        : _category,
                  );
                  final active =
                      choice.name == widget.selected.name &&
                      choice.url == widget.selected.url;
                  return Card(
                    elevation: 0,
                    child: InkWell(
                      onTap: () => Navigator.pop(context, choice),
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            GalleryFontScope(
                              choice: choice,
                              base: widget.base,
                              text: sample,
                              builder: (_, style, unavailable) => Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    sample,
                                    style: style.copyWith(
                                      fontSize: 24,
                                      height: 1.25,
                                    ),
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    textDirection: containsArabic(sample)
                                        ? TextDirection.rtl
                                        : null,
                                  ),
                                  if (unavailable)
                                    const Text(
                                      'Native fallback preview',
                                      style: TextStyle(fontSize: 11),
                                    ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    font.name,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                                if (active)
                                  Icon(
                                    Icons.check_circle,
                                    color: Theme.of(
                                      context,
                                    ).colorScheme.primary,
                                  ),
                              ],
                            ),
                            Text(
                              font.saved
                                  ? 'My font - ${font.categories.join(', ')}'
                                  : font.systemAlias
                                  ? 'Mobile equivalent - ${font.categories.join(', ')}'
                                  : font.categories.join(', '),
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ],
    ),
  );
}
