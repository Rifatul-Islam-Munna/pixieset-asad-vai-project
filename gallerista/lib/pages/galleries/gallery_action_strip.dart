import 'package:flutter/material.dart';
import 'package:gallerista/gallery/collection_models.dart';

/// One swipeable row, independent of the gallery's vertical scroll.
class GalleryActionStrip extends StatelessWidget {
  const GalleryActionStrip({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    if (children.isEmpty) return const SizedBox.shrink();
    return DecoratedBox(
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(color: Theme.of(context).dividerColor),
        ),
      ),
      child: SizedBox(
        height: 56,
        child: ListView.separated(
          key: const PageStorageKey('gallery-action-scroll'),
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          itemCount: children.length,
          separatorBuilder: (_, _) => const SizedBox(width: 6),
          itemBuilder: (_, i) => children[i],
        ),
      ),
    );
  }
}

class GalleryActionButton extends StatelessWidget {
  const GalleryActionButton({
    super.key,
    required this.icon,
    required this.label,
    this.onPressed,
  });
  final IconData icon;
  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => TextButton.icon(
    onPressed: onPressed,
    icon: Icon(icon, size: 19),
    label: Text(label, maxLines: 1, softWrap: false),
    style: TextButton.styleFrom(
      foregroundColor: Theme.of(context).colorScheme.onSurface,
      backgroundColor: Theme.of(
        context,
      ).colorScheme.surfaceContainerHighest.withValues(alpha: .42),
      minimumSize: const Size(0, 44),
      padding: const EdgeInsets.symmetric(horizontal: 12),
      textStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
    ),
  );
}

/// Category tabs stay in their own single horizontal row directly below actions.
class GalleryCategoryStrip extends StatelessWidget {
  const GalleryCategoryStrip({
    super.key,
    required this.sets,
    required this.selected,
    required this.onSelect,
  });
  final List<CollectionSet> sets;
  final String? selected;
  final ValueChanged<String>? onSelect;

  @override
  Widget build(BuildContext context) {
    final color = Theme.of(context).colorScheme;
    final tabs = [
      const CollectionSet(id: '__all__', name: 'All photos'),
      ...sets,
    ];
    return DecoratedBox(
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(color: Theme.of(context).dividerColor),
        ),
      ),
      child: SizedBox(
        height: 50,
        child: ListView.separated(
          key: const PageStorageKey('gallery-category-scroll'),
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          itemCount: tabs.length,
          separatorBuilder: (_, _) => const SizedBox(width: 10),
          itemBuilder: (_, i) {
            final tab = tabs[i];
            final active = tab.id == selected;
            return Semantics(
              selected: active,
              button: true,
              child: InkWell(
                onTap: onSelect == null ? null : () => onSelect!(tab.id),
                child: Container(
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(
                        color: active ? color.secondary : Colors.transparent,
                        width: 3,
                      ),
                    ),
                  ),
                  child: Text(
                    tab.name,
                    maxLines: 1,
                    softWrap: false,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      color: active ? color.secondary : color.onSurfaceVariant,
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
