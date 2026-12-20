import 'package:gallerista/pages/galleries/gallery_dialogs.dart';
import 'package:gallerista/core/utils/frame_actions.dart';
import 'package:gallerista/gallery/gallery_fonts.dart';
import 'package:gallerista/pages/galleries/gallery_action_strip.dart';
import 'package:gallerista/gallery/gallery_store.dart';
import 'package:gallerista/pages/galleries/gallery_store_page.dart';
import 'package:flutter/foundation.dart' show ValueNotifier;
import 'package:gallerista/core/utils/app_network_image.dart' show formatDate;
import 'dart:async';
import 'dart:io';
import 'package:flutter/services.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:gallerista/core/utils/share_origin.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/gallery/gallery_download_files.dart';
import 'package:gallerista/pages/galleries/gallery_faces_sheet.dart';
import 'package:gallerista/pages/galleries/public_photo_viewer.dart';
import 'package:flutter/material.dart';
import 'package:gallerista/core/network/api_error.dart';
import 'package:gallerista/core/utils/app_toast.dart';
import 'package:gallerista/core/utils/screen_guard.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/gallery_design.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/gallery/scan_history.dart';
import 'package:gallerista/pages/auth/auth_widgets.dart';
import 'package:gallerista/pages/galleries/cover_preview.dart';
import 'package:gallerista/pages/galleries/gallery_masonry_grid.dart';
import 'package:gallerista/theme/app_theme.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

// ─────────────────────────── Scanner ───────────────────────────

/// Scans a gallery QR code and opens the gallery in the app. Works without
/// an account, so clients can use it straight from the login screen.
class ScanGalleryPage extends StatefulWidget {
  const ScanGalleryPage({super.key});

  @override
  State<ScanGalleryPage> createState() => _ScanGalleryPageState();
}

class _ScanGalleryPageState extends State<ScanGalleryPage> {
  final _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );
  var _handled = false;
  var _readingPhoto = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  /// Reads a gallery QR code from a photo or screenshot already on the
  /// phone, for when the code was sent rather than shown in person.
  Future<void> _scanFromPhoto() async {
    final XFile? photo;
    try {
      photo = await ImagePicker().pickImage(source: ImageSource.gallery);
    } catch (_) {
      AppToast.error('Could not open your photos. Check photo access.');
      return;
    }
    if (photo == null || !mounted) return;
    setState(() => _readingPhoto = true);
    try {
      final capture = await _controller.analyzeImage(photo.path);
      final raw = capture?.barcodes
          .map((code) => code.rawValue)
          .nonNulls
          .firstOrNull;
      if (!mounted) return;
      if (raw == null) {
        AppToast.error('No QR code found in that photo. Try a clearer one.');
        return;
      }
      _open(raw);
    } catch (_) {
      AppToast.error('Could not read that photo. Try another one.');
    } finally {
      if (mounted) setState(() => _readingPhoto = false);
    }
  }

  void _open(String? raw) {
    if (!mounted || _handled) return;
    final link = GalleryLink.tryParse(raw);
    if (link == null) {
      AppToast.error('This QR code is not a Gallerista gallery.');
      return;
    }
    _handled = true;
    Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(builder: (_) => PublicGalleryPage(link: link)),
    );
  }

  Future<void> _enterLink() async {
    final value = await promptText(
      context,
      title: 'Enter gallery link',
      hint: 'https://.../collection/...',
      keyboardType: TextInputType.url,
      confirmLabel: 'Open',
    );
    if (value != null && mounted) _open(value);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('Scan gallery QR'),
        actions: [
          IconButton(
            tooltip: 'Flashlight',
            onPressed: _controller.toggleTorch,
            icon: const Icon(Icons.flashlight_on_outlined),
          ),
        ],
      ),
      body: Stack(
        children: [
          MobileScanner(
            controller: _controller,
            onDetect: (capture) {
              for (final code in capture.barcodes) {
                if (code.rawValue != null) return _open(code.rawValue);
              }
            },
          ),
          Center(
            child: Container(
              width: 240,
              height: 240,
              decoration: BoxDecoration(
                border: Border.all(color: Colors.white, width: 2),
                borderRadius: BorderRadius.circular(16),
              ),
            ),
          ),
          Positioned(
            left: 24,
            right: 24,
            bottom: 32,
            child: SafeArea(
              child: Column(
                children: [
                  const Text(
                    'Point your camera at the gallery QR code from your '
                    'photographer.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white, height: 1.4),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: _readingPhoto ? null : _scanFromPhoto,
                    style: FilledButton.styleFrom(
                      backgroundColor: Colors.white,
                      foregroundColor: Colors.black,
                      disabledBackgroundColor: Colors.white70,
                      disabledForegroundColor: Colors.black54,
                      minimumSize: const Size(0, 46),
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                    ),
                    icon: _readingPhoto
                        ? const SizedBox.square(
                            dimension: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.photo_library_outlined, size: 18),
                    label: Text(
                      _readingPhoto ? 'Reading photo…' : 'Choose from gallery',
                    ),
                  ),
                  TextButton(
                    onPressed: _enterLink,
                    child: const Text(
                      'Enter link instead',
                      style: TextStyle(color: AppColors.galleryLavender),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// ─────────────────────────── Client gallery ───────────────────────────

/// A gallery as the client sees it: cover, sets, photo grid and viewer.
/// Handles PIN / email access and "Mobile only" galleries.
class PublicGalleryPage extends StatefulWidget {
  const PublicGalleryPage({super.key, required this.link, this.ownerPreviewId});
  final GalleryLink link;
  final String? ownerPreviewId;
  @override
  State<PublicGalleryPage> createState() => _PublicGalleryPageState();
}

class _PublicGalleryPageState extends State<PublicGalleryPage> {
  PublicGallery? _gallery;
  final _images = <CollectionImage>[];
  final _scroll = ScrollController();
  final _paginationFrame = FrameActionGate();
  final _accessInput = TextEditingController();
  final _favoriteIds = ValueNotifier<Set<String>>({});
  String? _pin, _email, _setId, _favoriteEmail, _downloadEmail, _downloadPin;
  List<CollectionImage>? _faceResults, _favoriteResults;
  String? _faceNotice, _error, _pageError;
  bool _hasMore = false,
      _loading = true,
      _loadingMore = false,
      _blocked = false;
  bool _faceBusy = false, _favoriteBusy = false, _downloadBusy = false;
  int _generation = 0, _offset = 0;
  Future<List<CollectionImage>>? _pageInFlight;
  bool _viewerOpen = false;
  GalleryStoreSession? _storeSession;
  final _hideRequested = <String>{};
  final _hideApproved = <String>{};
  String? _hideEmail;
  bool _hideBusy = false, _printFavoritesBusy = false;

  bool get _filtered => _faceResults != null || _favoriteResults != null;
  List<CollectionImage> get _visible {
    if (_favoriteResults != null)
      return _favoriteResults!
          .where((p) => _favoriteIds.value.contains(p.id))
          .toList();
    if (_faceResults != null)
      return _setId == null || _setId == '__all__'
          ? _faceResults!
          : _faceResults!
                .where((p) => (p.setId ?? 'highlights') == _setId)
                .toList();
    return _images;
  }

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      _paginationFrame.schedule(() {
        if (mounted &&
            !_viewerOpen &&
            _scroll.hasClients &&
            _scroll.position.extentAfter < 650)
          unawaited(_loadMore());
      });
    });
    _load();
  }

  @override
  void dispose() {
    _generation++;
    _paginationFrame.dispose();
    _scroll.dispose();
    _accessInput.dispose();
    _favoriteIds.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (_faceBusy || _favoriteBusy) return;
    final generation = ++_generation;
    _pageInFlight = null;
    setState(() {
      _loading = true;
      _loadingMore = false;
      _blocked = false;
      _error = null;
      _pageError = null;
      _faceResults = null;
      _favoriteResults = null;
      _faceNotice = null;
      _images.clear();
      _offset = 0;
      _hasMore = false;
    });
    try {
      final gallery = await PublicGalleryApi.load(
        widget.link,
        pin: _pin,
        email: _email,
        setId: _setId,
        ownerPreviewId: widget.ownerPreviewId,
      );
      if (!mounted || generation != _generation) return;
      setState(() {
        _gallery = gallery;
        _images.addAll(gallery.images);
        _offset = gallery.images.length;
        _hasMore = gallery.hasMore;
        _setId ??= gallery.collection.sets.firstOrNull?.id ?? 'highlights';
      });
      if (!gallery.locked && !gallery.ownerPreview) {
        unawaited(ScanHistory.record(widget.link, gallery.collection));
        unawaited(_restoreFavorites(gallery.collection.id, generation));
        unawaited(_restoreHideRequests(gallery.collection.id, generation));
      }
    } on MobileOnlyException {
      if (mounted && generation == _generation)
        setState(() {
          _blocked = true;
          _gallery = null;
        });
    } catch (e) {
      if (mounted && generation == _generation)
        setState(() {
          _error = _message(e);
          _gallery = null;
        });
    } finally {
      if (mounted && generation == _generation)
        setState(() => _loading = false);
    }
  }

  Future<List<CollectionImage>> _loadMore() {
    if (_pageInFlight != null) return _pageInFlight!;
    late final Future<List<CollectionImage>> request;
    request = _loadMorePage().whenComplete(() {
      if (identical(_pageInFlight, request)) _pageInFlight = null;
    });
    return _pageInFlight = request;
  }

  Future<List<CollectionImage>> _loadMorePage() async {
    if (!mounted ||
        _loading ||
        _loadingMore ||
        !_hasMore ||
        _filtered ||
        _gallery?.locked != false)
      return [];
    final generation = _generation;
    setState(() {
      _loadingMore = true;
      _pageError = null;
    });
    try {
      final page = await PublicGalleryApi.images(
        widget.link,
        offset: _offset,
        pin: _pin,
        email: _email,
        setId: _setId,
        ownerPreviewId: widget.ownerPreviewId,
      );
      if (!mounted || generation != _generation) return [];
      final seen = _images.map((p) => p.id).toSet();
      final next = page.items.where((p) => seen.add(p.id)).toList();
      setState(() {
        _images.addAll(next);
        _offset += page.items.length;
        _hasMore = page.hasMore && page.items.isNotEmpty;
      });
      return next;
    } catch (e) {
      if (mounted && generation == _generation)
        setState(() => _pageError = _message(e));
      return [];
    } finally {
      if (mounted && generation == _generation)
        setState(() => _loadingMore = false);
    }
  }

  void _selectSet(String id) {
    if (_faceBusy ||
        _favoriteBusy ||
        _loading ||
        (id == _setId && _favoriteResults == null))
      return;
    _setId = id;
    if (_faceResults != null) {
      setState(() {});
      return;
    }
    _load();
  }

  String _message(Object e) => galleryActionError(e, ApiError.message(e));

  Future<String?> _prompt(String title, String label, {bool pin = false}) =>
      promptText(
        context,
        title: title,
        label: label,
        confirmLabel: 'Continue',
        obscureText: pin,
        keyboardType: pin ? TextInputType.number : TextInputType.emailAddress,
        validate: (text) => pin
            ? (text.isEmpty ? 'Enter the download PIN' : null)
            : (!RegExp(r'^\S+@\S+\.\S+$').hasMatch(text)
                  ? 'Enter a valid email address'
                  : null),
      );

  Future<void> _clientView() async {
    if (_gallery?.collection.isPublished != true) {
      AppToast.error('Publish this gallery before opening the client view.');
      return;
    }
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => PublicGalleryPage(link: widget.link),
      ),
    );
  }

  Future<void> _clientAction(String label) async {
    final published = _gallery?.collection.isPublished == true;
    final open = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(label),
        content: Text(
          published
              ? 'You are in owner preview. Open the client view to complete this action with the normal visitor permissions.'
              : 'Publish this gallery to use this client action.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Close'),
          ),
          if (published)
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('View as client'),
            ),
        ],
      ),
    );
    if (open == true && mounted) await _clientView();
  }

  Future<void> _share([CollectionImage? photo]) async {
    if (_gallery?.displayFeatures.share != true) return;
    if (_gallery?.ownerPreview == true &&
        _gallery?.collection.isPublished != true) {
      await _clientAction('Share gallery');
      return;
    }
    var url = GalleryLink.build(
      dotenv.get('WEB_URL', fallback: 'https://gallerista.app').trim(),
      widget.link.site,
      widget.link.slug,
      key: widget.link.key,
      preferSubdomain: true,
    );
    // Preserve the mobile-only key rather than replacing its fragment.
    if (photo != null && widget.link.key == null) {
      url = '$url#photo-' + Uri.encodeComponent(photo.id);
    }
    await SharePlus.instance.share(
      ShareParams(
        text: '${_gallery!.collection.name}\n$url',
        sharePositionOrigin: shareOrigin(context),
      ),
    );
  }

  String _favoriteKey(String id, String email) =>
      'public_favorites:$id:${email.toLowerCase()}';
  Future<void> _restoreFavorites(String id, int generation) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final email =
          _email ??
          _favoriteEmail ??
          prefs.getString('public_favorite_email:$id');
      if (!mounted ||
          generation != _generation ||
          email == null ||
          _favoriteBusy)
        return;
      final ids = prefs.getStringList(_favoriteKey(id, email)) ?? [];
      setState(() {
        _favoriteEmail = email;
        _favoriteIds.value = ids.toSet();
      });
    } catch (_) {}
  }

  Future<void> _favorite(CollectionImage photo) async {
    final gallery = _gallery;
    if (gallery == null ||
        gallery.locked ||
        !gallery.displayFeatures.favorites ||
        _favoriteBusy)
      return;
    if (gallery.ownerPreview) {
      final next = <String>{..._favoriteIds.value};
      if (!next.remove(photo.id)) {
        final max =
            int.tryParse(
              gallery.displayFeatures.favorite['maxFavorites']?.toString() ??
                  '',
            ) ??
            0;
        if (max > 0 && next.length >= max) {
          AppToast.error('Favorite limit reached ($max)');
          return;
        }
        next.add(photo.id);
      }
      setState(() => _favoriteIds.value = next);
      return;
    }
    setState(() => _favoriteBusy = true);
    try {
      final email =
          _email ??
          _favoriteEmail ??
          await _prompt('Save your favorites', 'Email address');
      if (email == null || !mounted) return;
      final clean = email.trim().toLowerCase();
      final prefs = await SharedPreferences.getInstance();
      if (!mounted) return;
      final current = _favoriteEmail == clean
          ? <String>{..._favoriteIds.value}
          : (prefs.getStringList(_favoriteKey(gallery.collection.id, clean)) ??
                    [])
                .toSet();
      final max =
          int.tryParse('${gallery.features.favorite['maxFavorites']}') ?? 0;
      if (!current.contains(photo.id) && max > 0 && current.length >= max) {
        AppToast.error('Favorite limit reached ($max)');
        return;
      }
      final result = await PublicGalleryApi.action(
        widget.link,
        'image-favorites/${Uri.encodeComponent(photo.id)}',
        {'email': clean},
      );
      if (!mounted) return;
      if (result['favorited'] == true) {
        current.add(photo.id);
      } else {
        current.remove(photo.id);
      }
      setState(() {
        _favoriteEmail = clean;
        _favoriteIds.value = current;
      });
      await prefs.setString(
        'public_favorite_email:${gallery.collection.id}',
        clean,
      );
      await prefs.setStringList(
        _favoriteKey(gallery.collection.id, clean),
        current.toList(),
      );
      AppToast.success(
        result['favorited'] == true
            ? 'Added to favorites'
            : 'Removed from favorites',
      );
    } catch (e) {
      if (mounted) AppToast.error(_message(e));
    } finally {
      if (mounted) setState(() => _favoriteBusy = false);
    }
  }

  Future<void> _showFavorites() async {
    if (_favoriteBusy ||
        _faceBusy ||
        _gallery?.displayFeatures.favorites != true)
      return;
    final ids = <String>{..._favoriteIds.value};
    final generation = _generation;
    setState(() {
      _favoriteBusy = true;
      _favoriteResults = [];
      _faceResults = null;
      _faceNotice = null;
    });
    try {
      final known = <String, CollectionImage>{
        for (final p in _images)
          if (ids.contains(p.id)) p.id: p,
      };
      int offset = 0;
      // Request only on demand; preserve access checks for every page.
      while (known.length < ids.length &&
          mounted &&
          generation == _generation) {
        final page = await PublicGalleryApi.images(
          widget.link,
          offset: offset,
          pin: _pin,
          email: _email,
          setId: '__all__',
          ownerPreviewId: widget.ownerPreviewId,
        );
        if (!mounted || generation != _generation) return;
        for (final p in page.items) {
          if (ids.contains(p.id)) known[p.id] = p;
        }
        offset += page.items.length;
        if (!page.hasMore || page.items.isEmpty) break;
      }
      if (mounted && generation == _generation)
        setState(() => _favoriteResults = known.values.toList());
    } catch (e) {
      if (mounted) AppToast.error(_message(e));
    } finally {
      if (mounted) setState(() => _favoriteBusy = false);
    }
  }

  Future<void> _findMe() async {
    if (_faceBusy ||
        _favoriteBusy ||
        _gallery?.displayFeatures.faceSearch != true)
      return;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(18),
              child: Text(
                'Find me',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
              ),
            ),
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 20),
              child: Text(
                'Use a clear photo of yourself to find matching pictures in this gallery.',
              ),
            ),
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined),
              title: const Text('Take a selfie'),
              onTap: () => Navigator.pop(context, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Choose a photo'),
              onTap: () => Navigator.pop(context, ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null || !mounted) return;
    try {
      final photo = await ImagePicker().pickImage(
        source: source,
        preferredCameraDevice: CameraDevice.front,
        maxWidth: 1800,
        maxHeight: 1800,
        imageQuality: 90,
      );
      if (photo == null || !mounted) return;
      await _search(
        () => PublicGalleryApi.findMe(
          widget.link,
          _gallery!.collection.id,
          photo.path,
        ),
      );
    } catch (e) {
      if (mounted) AppToast.error(_message(e));
    }
  }

  Future<void> _chooseFace() async {
    final gallery = _gallery;
    if (_faceBusy ||
        _favoriteBusy ||
        gallery == null ||
        !gallery.displayFeatures.faces)
      return;
    final face = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => GalleryFacesSheet(
        link: widget.link,
        collectionId: gallery.collection.id,
      ),
    );
    if (face == null || !mounted) return;
    await _search(
      () => PublicGalleryApi.findFace(
        widget.link,
        gallery.collection.id,
        face['id'] as String,
        face['reference'] as String,
      ),
    );
  }

  Future<void> _search(Future<Map<String, dynamic>> Function() action) async {
    if (_faceBusy || _gallery?.locked != false) return;
    final generation = ++_generation;
    final id = _gallery!.collection.id;
    setState(() {
      _faceBusy = true;
      _loadingMore = false;
      _faceResults = [];
      _favoriteResults = null;
      _setId = '__all__';
      _faceNotice = null;
    });
    try {
      final data = await action();
      final rows = verifiedFaceImages(data, id);
      if (!mounted || generation != _generation) return;
      setState(() {
        _faceResults = rows;
        _faceNotice = data['truncated'] == true
            ? 'The search reached its configured result limit.'
            : null;
      });
    } catch (e) {
      if (mounted && generation == _generation)
        setState(() => _faceNotice = _message(e));
    } finally {
      if (mounted && generation == _generation)
        setState(() => _faceBusy = false);
    }
  }

  Future<void> _chooseDownload() async {
    if (_gallery?.displayFeatures.bulk != true || _downloadBusy) return;
    if (_gallery?.ownerPreview == true) {
      await _clientAction('Gallery downloads');
      return;
    }
    final scope = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(18),
              child: Text(
                'Download photos',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
              ),
            ),
            ListTile(
              leading: const Icon(Icons.collections_outlined),
              title: const Text('Entire gallery'),
              onTap: () => Navigator.pop(context, 'all'),
            ),
            if (_setId != null && _setId != '__all__')
              ListTile(
                leading: const Icon(Icons.folder_outlined),
                title: const Text('Current set'),
                onTap: () => Navigator.pop(context, 'set'),
              ),
            if (_favoriteIds.value.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.star_outline),
                title: Text('Favorites (${_favoriteIds.value.length})'),
                onTap: () => Navigator.pop(context, 'favorites'),
              ),
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('A download link will also be sent to your email.'),
            ),
          ],
        ),
      ),
    );
    if (scope != null && mounted) await _download(scope);
  }

  Future<void> _download(String scope, [CollectionImage? photo]) async {
    final gallery = _gallery;
    if (gallery == null || gallery.locked || _downloadBusy) return;
    final features = gallery.features;
    if (scope == 'single'
        ? photo == null || !features.canDownload(photo)
        : !features.bulk)
      return;
    setState(() => _downloadBusy = true);
    String? readyLink;
    try {
      String? email = _email ?? _downloadEmail ?? _favoriteEmail;
      if (features.requiresDownloadEmail(scope) &&
          (email == null || !email.contains('@'))) {
        email = await _prompt('Download photos', 'Email address');
        if (email == null || !mounted) return;
        _downloadEmail = email;
      }
      if (features.downloadPin &&
          (_downloadPin == null || _downloadPin!.isEmpty)) {
        final entered = await _prompt(
          'Unlock downloads',
          'Download PIN',
          pin: true,
        );
        if (entered == null || !mounted) return;
        _downloadPin = entered;
      }
      final data = gallery.ownerPreview && photo != null
          ? await PublicGalleryApi.ownerDownload(
              gallery.collection.id,
              photo.id,
            )
          : await PublicGalleryApi.action(widget.link, 'download-request', {
              'scope': scope,
              if (email != null) 'email': email,
              if (_pin != null) 'pin': _pin,
              if (_downloadPin != null) 'downloadPin': _downloadPin,
              if (scope == 'single') 'imageIds': [photo!.id],
              if (scope == 'set') 'setId': _setId,
              if (scope == 'favorites') 'imageIds': _favoriteIds.value.toList(),
            });
      if (!mounted) return;
      readyLink = (data['downloadUrl'] ?? data['url'])?.toString();
      if (readyLink == null || readyLink.isEmpty)
        throw const FormatException(
          'The server did not return a download link.',
        );
      final isArchive =
          scope != 'single' ||
          (!gallery.ownerPreview && data['directDownload'] != true);
      final url = isArchive
          ? GalleryDownloadFiles.archiveUrl(readyLink)
          : readyLink;
      final filename = isArchive
          ? '${gallery.collection.name}.zip'
          : (data['filename'] ?? data['name'] ?? photo!.displayName).toString();
      String? downloadError;
      final file = await showDialog<File>(
        context: context,
        barrierDismissible: false,
        builder: (_) => GalleryDownloadDialog(
          url: url,
          filename: filename,
          onFailure: (message) => downloadError = message,
        ),
      );
      if (!mounted) return;
      if (downloadError != null) throw FormatException(downloadError!);
      if (file == null) return;
      if (!isArchive &&
          await GalleryDownloadFiles.saveMedia(
            file,
            video: photo?.isVideo == true,
          )) {
        AppToast.success('Saved to your photo library');
      } else if (mounted) {
        await GalleryDownloadFiles.exportFile(context, file);
      }
      if (isArchive && mounted)
        AppToast.success(
          data['emailStatus'] == 'sent'
              ? 'Download ready. Link also sent by email.'
              : 'Download ready.',
        );
    } catch (e) {
      if (!mounted) return;
      if (_message(e).toLowerCase().contains('pin')) _downloadPin = null;
      AppToast.error(_message(e));
      if (scope != 'single' && readyLink != null) {
        final link = readyLink;
        await showDialog<void>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Your download link is ready'),
            content: const Text(
              'The file could not be saved. Copy the same authorized download link to retry later.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Close'),
              ),
              FilledButton(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: link));
                  if (ctx.mounted) Navigator.pop(ctx);
                  AppToast.success('Link copied');
                },
                child: const Text('Copy link'),
              ),
            ],
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _downloadBusy = false);
    }
  }

  GalleryStoreSession _session(PublicGallery gallery) {
    if (_storeSession?.collectionId != gallery.collection.id ||
        _storeSession?.link.site != widget.link.site ||
        _storeSession?.link.slug != widget.link.slug) {
      _storeSession = GalleryStoreSession(
        link: widget.link,
        collectionId: gallery.collection.id,
      );
    }
    return _storeSession!;
  }

  Future<void> _openStore({CollectionImage? photo, bool cart = false}) async {
    final gallery = _gallery;
    if (gallery == null || gallery.locked || !gallery.displayFeatures.paidStore)
      return;
    if (photo != null && !gallery.displayFeatures.buyPhoto) return;
    if (gallery.ownerPreview) {
      await _clientAction(
        photo != null
            ? 'Buy photo'
            : cart
            ? 'Shopping cart'
            : 'Print Store',
      );
      return;
    }
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ProtectedScreen(
          child: GalleryStorePage(
            session: _session(gallery),
            collection: gallery.collection,
            photo: photo,
            email: _email,
            pin: _pin,
            openCart: cart,
          ),
        ),
      ),
    );
    if (mounted) setState(() {});
  }

  Future<void> _printRequest(CollectionImage photo) async {
    final gallery = _gallery;
    if (gallery == null ||
        gallery.locked ||
        !gallery.displayFeatures.printRequests ||
        photo.isVideo)
      return;
    if (gallery.ownerPreview) {
      await _clientAction('Free print request');
      return;
    }
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ProtectedScreen(
          child: FreePrintRequestPage(
            session: _session(gallery),
            photo: photo,
            email: _email ?? _favoriteEmail,
          ),
        ),
      ),
    );
    if (mounted) setState(() {});
  }

  String _hideKey(String id, String email) =>
      'gallery_hide_requests:$id:${email.toLowerCase()}';
  Future<void> _restoreHideRequests(String id, int generation) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final email =
          _email ?? _hideEmail ?? prefs.getString('gallery_hide_email:$id');
      if (!mounted || generation != _generation || _hideBusy || email == null)
        return;
      final key = _hideKey(id, email);
      setState(() {
        _hideEmail = email;
        _hideRequested
          ..clear()
          ..addAll(prefs.getStringList(key) ?? []);
        _hideApproved
          ..clear()
          ..addAll(prefs.getStringList('$key:approved') ?? []);
      });
    } catch (_) {}
  }

  Future<void> _requestHide(CollectionImage photo) async {
    final gallery = _gallery;
    if (gallery == null ||
        gallery.locked ||
        _hideBusy ||
        _hideApproved.contains(photo.id))
      return;
    if (gallery.ownerPreview) {
      await _clientAction('Request photo privacy');
      return;
    }
    setState(() => _hideBusy = true);
    try {
      final email =
          (_email ??
                  _hideEmail ??
                  _favoriteEmail ??
                  await _prompt('Request photo privacy', 'Email address'))
              ?.trim()
              .toLowerCase();
      if (email == null || !mounted) return;
      if (!RegExp(r'^\S+@\S+\.\S+$').hasMatch(email)) {
        AppToast.error('Enter a valid email address');
        return;
      }
      final cancel = _hideEmail == email && _hideRequested.contains(photo.id);
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          icon: Icon(
            cancel ? Icons.undo_rounded : Icons.visibility_off_outlined,
          ),
          title: Text(
            cancel ? 'Cancel hide request?' : 'Request to hide this photo?',
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                photo.displayName,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 12),
              Text(
                cancel
                    ? 'Your pending request will be withdrawn.'
                    : 'The photographer will review your request. This photo remains visible until it is approved.',
              ),
              const SizedBox(height: 12),
              Text(email, style: Theme.of(ctx).textTheme.bodySmall),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Back'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(cancel ? 'Cancel request' : 'Send request'),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
      final data = await PublicGalleryApi.action(
        widget.link,
        'private-images/${Uri.encodeComponent(photo.id)}',
        {'email': email, 'requested': !cancel},
      );
      if (!mounted) return;
      final status = data['status'];
      setState(() {
        if (_hideEmail != email) {
          _hideRequested.clear();
          _hideApproved.clear();
        }
        _hideEmail = email;
        if (data['requested'] == true) {
          _hideRequested.add(photo.id);
        } else {
          _hideRequested.remove(photo.id);
        }
        if (status == 'approved') {
          _hideApproved.add(photo.id);
        } else {
          _hideApproved.remove(photo.id);
        }
      });
      AppToast.success(
        status == 'approved'
            ? 'Hide request already approved'
            : data['requested'] == true
            ? 'Hide request sent - waiting for photographer approval'
            : 'Hide request cancelled',
      );
      try {
        final prefs = await SharedPreferences.getInstance();
        final key = _hideKey(gallery.collection.id, email);
        await prefs.setString(
          'gallery_hide_email:${gallery.collection.id}',
          email,
        );
        await prefs.setStringList(key, _hideRequested.toList());
        await prefs.setStringList('$key:approved', _hideApproved.toList());
      } catch (_) {}
    } catch (e) {
      if (mounted) AppToast.error(_message(e));
    } finally {
      if (mounted) setState(() => _hideBusy = false);
    }
  }

  Future<void> _sendFavoritesToPrintShop() async {
    final gallery = _gallery;
    if (gallery == null ||
        gallery.locked ||
        gallery.ownerPreview ||
        gallery.features.favorite['autoShareToPrintShop'] != true ||
        _favoriteIds.value.isEmpty ||
        _printFavoritesBusy)
      return;
    setState(() => _printFavoritesBusy = true);
    try {
      final email =
          _email ??
          _favoriteEmail ??
          await _prompt('Send favorites to print shop', 'Email address');
      if (email == null || !mounted) return;
      final accepted = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Send favorite selection?'),
          content: Text(
            'Send ${_favoriteIds.value.length} selected photos to the configured print shop.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Send'),
            ),
          ],
        ),
      );
      if (accepted != true || !mounted) return;
      final data = await PublicGalleryApi.action(
        widget.link,
        'favorite-submission',
        {'email': email, 'imageIds': _favoriteIds.value.toList()},
      );
      if (!mounted) return;
      if (data['sent'] == true) {
        AppToast.success('Favorite selection sent to print shop');
      } else {
        AppToast.error('The selection could not be sent.');
      }
    } catch (e) {
      if (mounted) AppToast.error(_message(e));
    } finally {
      if (mounted) setState(() => _printFavoritesBusy = false);
    }
  }

  Future<void> _viewer(int index, {bool slideshow = false}) async {
    if (_viewerOpen) return;
    _viewerOpen = true;
    try {
      await _pageInFlight;
      if (!mounted) return;
      final photos = _visible;
      if (photos.isEmpty || index >= photos.length) return;
      final features = _gallery!.displayFeatures;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => ProtectedScreen(
            child: PublicPhotoViewer(
              images: List.of(photos),
              initialIndex: index,
              favoriteIds: _favoriteIds,
              onFavorite: features.favorites ? _favorite : null,
              onDownload: (p) => _download('single', p),
              canDownload: features.canDownload,
              onShare: features.share ? _share : null,
              onBuy: features.buyPhoto ? (p) => _openStore(photo: p) : null,
              onPrintRequest: features.printRequests ? _printRequest : null,
              onHide: _requestHide,
              hideRequested: _hideRequested,
              hideApproved: _hideApproved,
              loadNext: !_filtered && _hasMore
                  ? () async {
                      final rows = await _loadMore();
                      if (_pageError != null)
                        throw FormatException(_pageError!);
                      return rows;
                    }
                  : null,
              slideDelay: slideshow ? features.slideshowDelay : null,
              loop: features.slideshowLoop,
            ),
          ),
        ),
      );
    } finally {
      _viewerOpen = false;
    }
  }

  void _scrollToPhotos() {
    if (!_scroll.hasClients) return;
    _scroll.animateTo(
      (MediaQuery.sizeOf(context).height * .62)
          .clamp(0.0, _scroll.position.maxScrollExtent)
          .toDouble(),
      duration: const Duration(milliseconds: 350),
      curve: Curves.easeOut,
    );
  }

  Widget _action(IconData icon, String label, VoidCallback? onTap) =>
      GalleryActionButton(icon: icon, label: label, onPressed: onTap);

  Widget _toolbar(PublicGallery gallery) {
    final features = gallery.displayFeatures;
    final busy = _faceBusy || _favoriteBusy || _loading;
    return GalleryActionStrip(
      children: [
        if (_filtered)
          _action(
            Icons.clear,
            'Show all',
            busy
                ? null
                : () {
                    _setId = '__all__';
                    _load();
                  },
          ),
        if (features.storeNav)
          _action(
            Icons.storefront_outlined,
            'Print Store',
            busy ? null : () => _openStore(),
          ),
        if (features.paidStore)
          _action(
            Icons.shopping_bag_outlined,
            'Cart (${_storeSession?.count ?? 0})',
            busy ? null : () => _openStore(cart: true),
          ),
        if (features.faceSearch)
          _action(
            Icons.face_retouching_natural,
            _faceBusy ? 'Searching...' : 'Find me',
            busy ? null : _findMe,
          ),
        if (features.faces)
          _action(Icons.people_outline, 'Faces', busy ? null : _chooseFace),
        if (features.favorites)
          _action(
            Icons.star_border,
            'Favorites (${_favoriteIds.value.length})',
            busy ? null : _showFavorites,
          ),
        if (features.bulk)
          _action(
            Icons.download,
            _downloadBusy ? 'Downloading...' : 'Download',
            _downloadBusy || _loading ? null : _chooseDownload,
          ),
        if (features.share) _action(Icons.share_outlined, 'Share', _share),
        if (features.slideshow)
          _action(
            Icons.play_arrow,
            'Slideshow',
            _visible.isEmpty ? null : () => _viewer(0, slideshow: true),
          ),
      ],
    );
  }

  Widget _toolbarDetails(PublicGallery gallery) {
    final features = gallery.displayFeatures;
    if (!(_favoriteResults != null &&
            !gallery.ownerPreview &&
            features.favorite["autoShareToPrintShop"] == true &&
            _favoriteIds.value.isNotEmpty) &&
        !features.galleryAssist &&
        !_faceBusy &&
        !_favoriteBusy &&
        !_filtered &&
        _faceNotice == null)
      return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!gallery.ownerPreview &&
              _favoriteResults != null &&
              features.favorite['autoShareToPrintShop'] == true &&
              _favoriteIds.value.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: _action(
                Icons.print_outlined,
                _printFavoritesBusy
                    ? 'Sending...'
                    : 'Send favorites to print shop',
                _printFavoritesBusy ? null : _sendFavoritesToPrintShop,
              ),
            ),
          if (features.galleryAssist)
            const Padding(
              padding: EdgeInsets.only(top: 12),
              child: Text(
                'Tap a photo to view it, or use the gallery tools to find, share, favorite, download or order photos when available.',
              ),
            ),
          if (_faceBusy || _favoriteBusy)
            const Padding(
              padding: EdgeInsets.only(top: 12),
              child: LinearProgressIndicator(minHeight: 2),
            ),
          if (_favoriteResults != null &&
              (features.favorite['description']?.toString().trim().isNotEmpty ??
                  false))
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(features.favorite['description'].toString()),
            ),
          if (_filtered)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(
                _faceResults != null
                    ? '${_visible.length} matching photos'
                    : '${_visible.length} favorite photos',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
            ),
          if (_faceNotice != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(_faceNotice!),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) =>
      ProtectedScreen(child: _content(context));
  Widget _content(BuildContext context) {
    if (_blocked)
      return const _Message(
        icon: Icons.phonelink_lock_outlined,
        title: 'This gallery could not be opened',
        text:
            'This gallery is mobile only. Update the Gallerista app and scan the QR code again.',
      );
    final gallery = _gallery;
    if (gallery == null)
      return _loading
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : _Message(
              icon: Icons.cloud_off_rounded,
              title: 'Gallery not available',
              text: _error ?? 'The gallery could not be opened.',
              onRetry: _load,
            );
    if (gallery.locked) return _accessGate(gallery);
    final c = gallery.collection,
        photos = List<CollectionImage>.of(_visible, growable: false);
    final width = MediaQuery.sizeOf(context).width;
    final columns = width >= 900
        ? 5
        : width >= 600
        ? 4
        : 2;
    final gap = gallery.design["gridStyle"] == "Custom"
        ? (double.tryParse(gallery.design["gridSpacingPx"]?.toString() ?? "") ??
                  4)
              .clamp(0.0, 40.0)
              .toDouble()
        : gallery.design["gridSpacing"] == "Large"
        ? 20.0
        : 4.0;
    final thumbPx =
        (((width - 8 - gap * (columns - 1)) / columns) *
                MediaQuery.devicePixelRatioOf(context))
            .round()
            .clamp(1, 4096);
    String coverValue(String key, String fallback) {
      final value = gallery.design[key]?.toString().trim() ?? '';
      return value.isEmpty || value == 'Avery Studio' ? fallback : value;
    }

    return GalleryTypography(
      design: gallery.design,
      text: [c.name, ...c.sets.map((set) => set.name)].join(" "),
      child: Scaffold(
        backgroundColor: GalleryDesign.paletteFor(
          '${gallery.design['color'] ?? 'White'}',
        ).$1,
        body: RefreshIndicator(
          onRefresh: _load,
          child: CustomScrollView(
            controller: _scroll,
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverAppBar(
                pinned: true,
                backgroundColor: AppColors.white,
                title: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(c.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                    if (gallery.ownerPreview)
                      Text(
                        c.isPublished
                            ? "Owner preview"
                            : "Owner preview - draft",
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                  ],
                ),
                actions: [
                  if (gallery.ownerPreview)
                    IconButton(
                      tooltip: "View as client",
                      onPressed: c.isPublished ? _clientView : null,
                      icon: const Icon(Icons.person_outline),
                    ),
                  if (gallery.displayFeatures.share)
                    IconButton(
                      tooltip: 'Share gallery',
                      onPressed: _share,
                      icon: const Icon(Icons.share_outlined),
                    ),
                  IconButton(
                    tooltip: 'View photos',
                    onPressed: _scrollToPhotos,
                    icon: const Icon(Icons.photo_library_outlined),
                  ),
                ],
              ),
              SliverToBoxAdapter(
                child: GestureDetector(
                  onTap: _scrollToPhotos,
                  child: SizedBox(
                    height: MediaQuery.sizeOf(context).height * .62,
                    child: CoverPreview(
                      design: gallery.design,
                      imageUrl: c.coverUrl,
                      title: coverValue('coverTitle', c.name),
                      smallTitle: coverValue(
                        'coverSmallTitle',
                        galleryMap(
                              gallery.raw['branding'],
                            )['brandText']?.toString() ??
                            '',
                      ),
                      date: coverValue('coverDate', formatDate(c.eventDate)),
                    ),
                  ),
                ),
              ),
              SliverToBoxAdapter(child: _toolbar(gallery)),
              if (c.sets.isNotEmpty && _favoriteResults == null)
                SliverToBoxAdapter(
                  child: GalleryCategoryStrip(
                    sets: c.sets,
                    selected: _setId,
                    onSelect: _loading || _faceBusy || _favoriteBusy
                        ? null
                        : _selectSet,
                  ),
                ),
              SliverToBoxAdapter(child: _toolbarDetails(gallery)),
              if (_loading)
                const SliverToBoxAdapter(
                  child: LinearProgressIndicator(minHeight: 2),
                ),
              if (!_loading && !_faceBusy && !_favoriteBusy && photos.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.all(32),
                    child: Center(
                      child: Text(
                        _faceResults != null
                            ? 'No matching photos found.'
                            : _favoriteResults != null
                            ? 'No saved favorites on this device.'
                            : 'No photos in this set yet.',
                      ),
                    ),
                  ),
                ),
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(4, 4, 4, 24),
                sliver: GalleryMasonryGrid(
                  columns: columns,
                  gap: gap,
                  photos: photos,
                  itemBuilder: (_, i) {
                    final photo = photos[i];
                    return GalleryPhotoTile(
                      photo: photo,
                      memCacheWidth: thumbPx,
                      showFilename: gallery.displayFeatures.showFilename,
                      onOpen: () => _viewer(i),
                    );
                  },
                ),
              ),
              if (_loadingMore)
                const SliverToBoxAdapter(
                  child: Padding(
                    padding: EdgeInsets.all(20),
                    child: Center(child: CircularProgressIndicator()),
                  ),
                ),
              if (_pageError != null)
                SliverToBoxAdapter(
                  child: Column(
                    children: [
                      Text(_pageError!),
                      TextButton(
                        onPressed: _loadMore,
                        child: const Text('Retry loading photos'),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _accessGate(PublicGallery gallery) {
    final isPin = gallery.pinRequired;
    return Scaffold(
      appBar: AppBar(title: Text(gallery.collection.name)),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 24),
          Icon(
            isPin ? Icons.lock_outline : Icons.mail_outline,
            size: 44,
            color: AppColors.galleryPurple,
          ),
          const SizedBox(height: 16),
          Text(
            isPin ? 'Enter the gallery PIN' : 'Enter your email to view',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 24),
          AuthField(
            label: isPin ? 'PIN' : 'Email',
            controller: _accessInput,
            icon: isPin ? Icons.pin_outlined : Icons.mail_outline,
            keyboardType: isPin
                ? TextInputType.number
                : TextInputType.emailAddress,
            digitsOnly: isPin,
          ),
          if ((isPin ? _pin : _email) != null && !_loading) ...[
            const SizedBox(height: 8),
            AuthErrorBox(
              message: isPin
                  ? 'That PIN is not correct.'
                  : 'This email does not have access yet.',
            ),
          ],
          const SizedBox(height: 20),
          AuthGradientButton(
            label: 'Open gallery',
            pending: _loading,
            onPressed: () {
              final value = _accessInput.text.trim();
              if (value.isEmpty) return;
              if (isPin) {
                _pin = value;
              } else {
                _email = value;
              }
              _load();
            },
          ),
          if (!isPin)
            TextButton(
              onPressed: _loading
                  ? null
                  : () async {
                      final email = _accessInput.text.trim();
                      if (!RegExp(r'^\S+@\S+\.\S+$').hasMatch(email)) {
                        AppToast.error('Enter a valid email address');
                        return;
                      }
                      try {
                        await PublicGalleryApi.action(
                          widget.link,
                          'access-request',
                          {'email': email},
                        );
                        AppToast.success('Access request sent');
                      } catch (e) {
                        AppToast.error(_message(e));
                      }
                    },
              child: const Text('Request access'),
            ),
        ],
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({
    required this.icon,
    required this.title,
    required this.text,
    this.onRetry,
  });

  final IconData icon;
  final String title;
  final String text;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 48, color: AppColors.galleryPurple),
              const SizedBox(height: 16),
              Text(
                title,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                text,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: AppColors.galleryMeta,
                  height: 1.5,
                ),
              ),
              if (onRetry != null) ...[
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: onRetry,
                  child: const Text('Try again'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
