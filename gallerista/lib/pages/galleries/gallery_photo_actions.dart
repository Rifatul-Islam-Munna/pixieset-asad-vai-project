import 'package:flutter/material.dart';

/// One consistent native action sheet in the grid and photo viewer.
enum GalleryPhotoAction { buy, print, share, hide }

Future<GalleryPhotoAction?> showGalleryPhotoActions(
  BuildContext context, {
  required String photoName,
  bool buy = false,
  bool print = false,
  bool share = false,
  bool hide = true,
  bool hidePending = false,
  bool hideApproved = false,
}) => showModalBottomSheet<GalleryPhotoAction>(
  context: context,
  useSafeArea: true,
  showDragHandle: true,
  isScrollControlled: true,
  builder: (sheetContext) => SafeArea(
    child: SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Photo options',
                  style: Theme.of(sheetContext).textTheme.titleLarge,
                ),
                Text(
                  photoName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(sheetContext).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          if (buy)
            ListTile(
              leading: const Icon(Icons.shopping_bag_outlined),
              title: const Text('Buy photo'),
              subtitle: const Text('Shop prints and products'),
              onTap: () => Navigator.pop(sheetContext, GalleryPhotoAction.buy),
            ),
          if (print)
            ListTile(
              leading: const Icon(Icons.print_outlined),
              title: const Text('Request prints for free'),
              onTap: () =>
                  Navigator.pop(sheetContext, GalleryPhotoAction.print),
            ),
          if (share)
            ListTile(
              leading: const Icon(Icons.share_outlined),
              title: const Text('Share photo'),
              onTap: () =>
                  Navigator.pop(sheetContext, GalleryPhotoAction.share),
            ),
          if (hide) ...[
            if (buy || print || share) const Divider(),
            ListTile(
              leading: Icon(
                hideApproved
                    ? Icons.check_circle_outline
                    : hidePending
                    ? Icons.undo_rounded
                    : Icons.visibility_off_outlined,
              ),
              title: Text(
                hideApproved
                    ? 'Hide request approved'
                    : hidePending
                    ? 'Cancel hide request'
                    : 'Request hide',
              ),
              subtitle: Text(
                hideApproved
                    ? 'The photographer has approved this request.'
                    : hidePending
                    ? 'Waiting for photographer approval'
                    : 'Ask the photographer to hide this photo',
              ),
              enabled: !hideApproved,
              onTap: hideApproved
                  ? null
                  : () => Navigator.pop(sheetContext, GalleryPhotoAction.hide),
            ),
          ],
          const SizedBox(height: 6),
          TextButton(
            onPressed: () => Navigator.pop(sheetContext),
            child: const Text('Close'),
          ),
        ],
      ),
    ),
  ),
);
