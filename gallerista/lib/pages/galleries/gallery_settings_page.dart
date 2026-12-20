import 'package:gallerista/core/utils/frame_actions.dart';
import 'package:gallerista/gallery/gallery_settings_fields.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/gallery/account_settings_api.dart';
import 'package:gallerista/pages/galleries/gallery_index_settings.dart';
import 'package:auto_route/auto_route.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gallerista/api-hooks/dio_helper.dart';
import 'package:gallerista/core/network/api_error.dart';
import 'package:gallerista/core/utils/app_network_image.dart';
import 'package:gallerista/core/utils/app_toast.dart';
import 'package:gallerista/pages/galleries/gallery_dialogs.dart';
import 'package:gallerista/theme/app_theme.dart';

/// Gallery settings, mirroring the web settings panels:
/// General, Privacy, Download, Favorites and Store.
@RoutePage()
class GallerySettingsPage extends StatefulWidget {
  const GallerySettingsPage({
    super.key,
    @PathParam('collectionId') required this.collectionId,
  });

  final String collectionId;

  @override
  State<GallerySettingsPage> createState() => _GallerySettingsPageState();
}

class _GallerySettingsPageState extends State<GallerySettingsPage> {
  Map<String, dynamic>? _raw;
  final _top = <String, dynamic>{}; // changed top-level fields
  final _changed = <String, Map<String, dynamic>>{}; // changed settings keys
  var _saving = false;
  String? _error;
  Map<String, dynamic> _preferences = {}, _plan = {};
  List<Map<String, dynamic>>? _sites, _sheets;
  List<SettingRecord>? _watermarks;
  final _optionErrors = <String>{};
  bool _optionsLoading = false;
  bool _discardDialogOpen = false;

  bool get _dirty => _top.isNotEmpty || _changed.isNotEmpty;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final res = await DioHelper.dio.get(
        '/collections/${widget.collectionId}',
        queryParameters: {'limit': 1, 'offset': 0},
      );
      final data = Map<String, dynamic>.from((res.data as Map)['data'] as Map);
      if (mounted) {
        setState(() => _raw = data);
        _loadOptions();
      }
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.message(e));
    }
  }

  Future<void> _loadOptions() async {
    if (_optionsLoading) return;
    setState(() {
      _optionsLoading = true;
      _optionErrors.clear();
    });
    Future<void> load(String key, Future<void> Function() action) async {
      try {
        await action();
      } catch (_) {
        if (mounted) setState(() => _optionErrors.add(key));
      }
    }

    await Future.wait([
      load('homepages', () async {
        final res = await DioHelper.dio.get('/homepages/me');
        final rows = galleryMap(galleryMap(res.data)['data'])['sites'];
        if (mounted)
          setState(
            () => _sites = rows is List
                ? rows.whereType<Map>().map(galleryMap).toList()
                : [],
          );
      }),
      load('price sheets', () async {
        final res = await DioHelper.dio.get('/store/catalog/price-sheets');
        final rows = galleryMap(res.data)['data'];
        if (mounted)
          setState(
            () => _sheets = rows is List
                ? rows.whereType<Map>().map(galleryMap).toList()
                : [],
          );
      }),
      load('watermarks', () async {
        final rows = await AccountSettingsApi.list('watermark');
        if (mounted) setState(() => _watermarks = rows);
      }),
      load('preferences', () async {
        final prefs = await AccountSettingsApi.single('preference');
        if (mounted) setState(() => _preferences = prefs ?? {});
      }),
      load('plan features', () async {
        final res = await DioHelper.dio.get('/billing/capabilities');
        if (mounted)
          setState(
            () => _plan = galleryMap(
              galleryMap(galleryMap(res.data)['data'])['features'],
            ),
          );
      }),
    ]);
    if (mounted) setState(() => _optionsLoading = false);
  }

  Map<String, dynamic> _stored(String group) =>
      galleryMap(galleryMap(_raw?['settings'])[group]);
  dynamic _get(String group, String key) {
    if (_changed[group]?.containsKey(key) == true) return _changed[group]![key];
    if (group == 'store' && (key == 'enabled' || key == 'storeStatus')) {
      final stored = _stored(group);
      return galleryBool(stored['enabled']) ||
          galleryBool(stored['storeStatus']);
    }
    final stored = _stored(group);
    if (group == 'store' && key == 'priceSheetId') {
      return _currentPriceSheet(stored);
    }
    if (stored.containsKey(key) && stored[key] != null) return stored[key];
    if (group == 'preferences') {
      if (key == 'filenameDisplay' &&
          _stored('general')['filenameDisplay'] != null)
        return _stored('general')['filenameDisplay'];
      if (_preferences[key] != null) return _preferences[key];
    }
    if (group == 'general' &&
        key == 'language' &&
        _preferences['defaultLanguage'] != null)
      return _preferences['defaultLanguage'];
    if (group == 'general' && key == 'collectionTags')
      return galleryStrings(_raw?['tags']).join(', ');
    if (group == 'store') {
      if (key == 'freePrintSizes' || key == 'freePrintPapers') {
        final sheets = _sheets ?? const <Map<String, dynamic>>[];
        final assigned = _get('store', 'priceSheetId').toString();
        final sheet =
            sheets.where((v) => v['_id']?.toString() == assigned).firstOrNull ??
            sheets
                .where(
                  (v) => galleryStrings(
                    v['collectionIds'],
                  ).contains(widget.collectionId),
                )
                .firstOrNull ??
            sheets.where((v) => v['isDefault'] == true).firstOrNull ??
            sheets.firstOrNull;
        if (galleryStrings(sheet?[key]).isNotEmpty) return sheet![key];
      }
    }
    return gallerySettingsDefaults[group]?[key];
  }

  static final _sheetIdPattern = RegExp(
    r'^[a-f0-9]{24}$',
    caseSensitive: false,
  );

  String _currentPriceSheet(Map<String, dynamic> store) {
    if (store.containsKey('priceSheetId')) {
      return store['priceSheetId']?.toString() ?? '';
    }
    final legacy = store['priceSheet']?.toString() ?? '';
    if (_sheetIdPattern.hasMatch(legacy)) return legacy;
    final sheets = _sheets ?? const <Map<String, dynamic>>[];
    final linked = sheets
        .where(
          (sheet) => galleryStrings(
            sheet['collectionIds'],
          ).contains(widget.collectionId),
        )
        .firstOrNull;
    if (linked != null) return linked['_id']?.toString() ?? '';
    if (galleryBool(store['enabled']) || galleryBool(store['storeStatus'])) {
      return sheets
              .where((sheet) => sheet['isDefault'] == true)
              .firstOrNull?['_id']
              ?.toString() ??
          '';
    }
    return '';
  }

  bool _bool(String group, String key) => galleryBool(_get(group, key));
  bool _enabled(String key) => _plan[key] == true;
  String _str(String group, String key) => '${_get(group, key) ?? ''}';
  void _set(String group, String key, dynamic value) =>
      setState(() => (_changed[group] ??= {})[key] = value);
  dynamic _topValue(String key) =>
      _top.containsKey(key) ? _top[key] : _raw?[key];
  void _setTop(String key, dynamic value) => setState(() => _top[key] = value);
  List<String> get _homepageIds {
    final ids = galleryStrings(_topValue('homepageSiteIds'));
    return ids.isEmpty ? ['main'] : ids;
  }

  bool get _storeOn =>
      _bool('store', 'enabled') || _bool('store', 'storeStatus');
  void _setStore(bool value) => setState(() {
    final patch = _changed['store'] ??= {};
    patch['enabled'] = value;
    patch['storeStatus'] = value;
  });
  void _setCategory(String value) => setState(() {
    (_changed['general'] ??= {})['collectionTags'] = value;
    _top['tags'] = _list(value);
  });
  void _setWatermark(String id) => setState(() {
    _top['watermarkId'] = id;
    (_changed['general'] ??= {})['defaultWatermark'] = id.isEmpty
        ? 'No watermark'
        : id;
  });
  Future<void> _save() async {
    if (_raw == null || _saving || !_dirty) return;
    FocusScope.of(context).unfocus();
    setState(() => _saving = true);
    try {
      // The server still accepts its original full settings object. Re-read the
      // latest values before merging so new settings from the web are preserved.
      final response = await DioHelper.dio.get(
        '/collections/${widget.collectionId}',
        queryParameters: {'limit': 1, 'offset': 0},
      );
      final latest = galleryMap(galleryMap(response.data)['data']);
      if (latest['_id']?.toString() != widget.collectionId &&
          latest['id']?.toString() != widget.collectionId)
        throw const FormatException('Could not verify gallery settings.');
      if (!mounted) return;
      final changes = _changed.map(
        (k, v) => MapEntry(k, Map<String, dynamic>.of(v)),
      );
      if (changes.containsKey('store')) {
        final store = changes['store']!;
        final effective = {
          ...galleryMap(galleryMap(latest['settings'])['store']),
          ...store,
        };
        final editedPaidStore =
            store['enabled'] == true || store.containsKey('priceSheetId');
        if (editedPaidStore &&
            (galleryBool(effective['enabled']) ||
                galleryBool(effective['storeStatus'])) &&
            !_sheetIdPattern.hasMatch(_currentPriceSheet(effective))) {
          throw const FormatException(
            'Choose a price sheet before turning on paid sales.',
          );
        }
        if (galleryBool(effective['printRequestsEnabled'])) {
          for (final key in ['freePrintSizes', 'freePrintPapers']) {
            if (!effective.containsKey(key))
              store[key] = cleanGalleryOptions(
                galleryStrings(_get('store', key)),
              );
          }
        }
        if (store.containsKey('minimumOrderAmount')) {
          final amount = double.tryParse(
            store['minimumOrderAmount'].toString(),
          );
          if (amount != null && amount.isFinite)
            store['minimumOrderAmount'] = amount;
        }
        if (store.containsKey('priceSheetId'))
          store['priceSheet'] = store['priceSheetId'];
      }
      final settings = mergeGallerySettings(latest, changes);
      final error = validateGallerySettings(
        settings,
        _top,
        changes.keys.toSet(),
      );
      if (error != null) throw FormatException(error);
      final res = await DioHelper.dio.patch(
        '/collections/${widget.collectionId}',
        data: {..._top, if (changes.isNotEmpty) 'settings': settings},
      );
      final data = galleryMap(galleryMap(res.data)['data']);
      if (!mounted) return;
      setState(() {
        _raw = data.isNotEmpty ? data : latest;
        _top.clear();
        _changed.clear();
      });
      AppToast.success('Settings saved');
    } catch (e) {
      if (mounted) AppToast.error(galleryActionError(e, ApiError.message(e)));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _optionNotice() => _optionsLoading
      ? const LinearProgressIndicator(minHeight: 2)
      : _optionErrors.isEmpty
      ? const SizedBox.shrink()
      : ListTile(
          title: Text('Could not load ${_optionErrors.join(', ')}'),
          subtitle: const Text('Your existing settings remain available.'),
          trailing: IconButton(
            tooltip: 'Retry settings options',
            onPressed: _loadOptions,
            icon: const Icon(Icons.refresh),
          ),
        );

  Widget _dropdown(
    String label,
    String value,
    Map<String, String> options,
    ValueChanged<String> onChanged, {
    bool enabled = true,
  }) {
    final choices = {...options};
    if (!choices.containsKey(value))
      choices[value] = value.isEmpty ? 'Not set' : '$value (current)';
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
      child: DropdownButtonFormField<String>(
        key: ValueKey('$label:$value'),
        initialValue: value,
        isExpanded: true,
        decoration: InputDecoration(labelText: label),
        items: [
          for (final e in choices.entries)
            DropdownMenuItem(
              value: e.key,
              child: Text(
                e.value,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
        ],
        onChanged: enabled
            ? (v) {
                if (v != null) onChanged(v);
              }
            : null,
      ),
    );
  }

  Widget _planNote(String text) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 6, 20, 10),
    child: Text(
      text,
      style: TextStyle(
        color: Theme.of(context).colorScheme.error,
        fontSize: 12,
      ),
    ),
  );

  Future<void> _pickDate(String key) async {
    final current = DateTime.tryParse('${_topValue(key) ?? ''}');
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: current ?? now,
      firstDate: DateTime(now.year - 30),
      lastDate: DateTime(now.year + 10),
    );
    if (picked != null && mounted) {
      _setTop(key, picked.toIso8601String().split('T').first);
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_dirty && !_saving,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _saving || _discardDialogOpen) return;
        _discardDialogOpen = true;
        final leave = await confirmAction(
          context,
          title: 'Discard changes?',
          message: 'You have unsaved gallery settings.',
          confirmLabel: 'Discard',
        );
        _discardDialogOpen = false;
        if (leave && context.mounted) {
          setState(() {
            _top.clear();
            _changed.clear();
          });
          Navigator.of(context).pop();
        }
      },
      child: DefaultTabController(
        length: 5,
        child: Scaffold(
          appBar: AppBar(
            title: const Text('Gallery Settings'),
            actions: [
              Padding(
                padding: const EdgeInsetsDirectional.only(end: 12),
                child: FilledButton(
                  onPressed: _dirty && !_saving ? _save : null,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(72, 38),
                  ),
                  child: Text(_saving ? 'Saving…' : 'Save'),
                ),
              ),
            ],
            bottom: const TabBar(
              isScrollable: true,
              tabAlignment: TabAlignment.start,
              tabs: [
                Tab(text: 'General'),
                Tab(text: 'Privacy'),
                Tab(text: 'Download'),
                Tab(text: 'Favorites'),
                Tab(text: 'Store'),
              ],
            ),
          ),
          body: _raw == null
              ? Center(
                  child: _error == null
                      ? const CircularProgressIndicator()
                      : Text(_error!),
                )
              : AbsorbPointer(
                  absorbing: _saving,
                  child: TabBarView(
                    children: [
                      _general(),
                      _privacy(),
                      _download(),
                      _favorites(),
                      _store(),
                    ],
                  ),
                ),
        ),
      ),
    );
  }

  Widget _general() {
    final expires = DateTime.tryParse('${_topValue('expiresAt') ?? ''}');
    final event = DateTime.tryParse('${_topValue('eventDate') ?? ''}');
    final emails = _topValue('clientEmails');
    return _Tab(
      children: [
        _Section('Gallery'),
        _optionNotice(),
        _TextRow(
          label: 'Gallery name',
          initial: '${_topValue('name') ?? ''}',
          onChanged: (v) => _setTop('name', v.trim()),
        ),
        _TextRow(
          label: 'Gallery URL',
          hint: 'jessica-and-michael',
          initial: '${_topValue('slug') ?? ''}',
          onChanged: (v) => _setTop('slug', v.trim()),
        ),
        _TapRow(
          label: 'Event date',
          value: event == null ? 'Not set' : formatDate(event),
          onTap: () => _pickDate('eventDate'),
        ),
        _TapRow(
          label: 'Expiry date',
          value: expires == null ? 'Never expires' : formatDate(expires),
          onTap: () => _pickDate('expiresAt'),
          onClear: expires == null ? null : () => _setTop('expiresAt', null),
        ),
        _dropdown(
          'Gallery category',
          galleryCategories.contains(_str('general', 'collectionTags'))
              ? _str('general', 'collectionTags')
              : 'Custom label',
          {for (final category in galleryCategories) category: category},
          (v) => _setCategory(v == 'Custom label' ? '' : v),
        ),
        if (!galleryCategories.contains(_str('general', 'collectionTags')) ||
            _str('general', 'collectionTags') == 'Custom label')
          _TextRow(
            label: 'Custom category',
            initial: _str('general', 'collectionTags') == 'Custom label'
                ? ''
                : _str('general', 'collectionTags'),
            onChanged: _setCategory,
          ),
        _dropdown('Gallery language', _str('general', 'language'), {
          for (final language in galleryLanguages) language: language,
        }, (v) => _set('general', 'language', v)),
        _dropdown(
          'Default watermark',
          (_topValue('watermarkId') ?? '').toString(),
          {
            '': 'No watermark',
            for (final w in _watermarks ?? <SettingRecord>[]) w.localId: w.name,
          },
          _setWatermark,
          enabled: _watermarks != null,
        ),
        _TextRow(
          label: 'Client emails',
          hint: 'client@example.com, partner@example.com',
          initial: emails is List ? emails.join(', ') : '',
          keyboardType: TextInputType.emailAddress,
          onChanged: (v) => _setTop('clientEmails', galleryEmails(v)),
        ),
        _SwitchRow(
          title: 'Show on homepage',
          value: _topValue('showOnHomepage') != false,
          onChanged: (v) => _setTop('showOnHomepage', v),
        ),
        if (_topValue('showOnHomepage') != false) ...[
          const _Section('Show this gallery on'),
          if (_sites == null)
            const Padding(
              padding: EdgeInsets.all(20),
              child: Text('Loading homepage options...'),
            ),
          for (final site in _sites ?? <Map<String, dynamic>>[])
            if (site['enabled'] != false)
              CheckboxListTile(
                title: Text(site['name']?.toString() ?? 'Main'),
                subtitle: Text(site['slug']?.toString() ?? ''),
                value: _homepageIds.contains(site['id']?.toString()),
                onChanged: (value) {
                  final ids = _homepageIds.toSet(), id = site['id'].toString();
                  if (value == true) {
                    ids.add(id);
                  } else {
                    ids.remove(id);
                  }
                  if (ids.isEmpty) {
                    AppToast.error('Choose at least one subdomain');
                    return;
                  }
                  _setTop('homepageSiteIds', ids.toList());
                },
              ),
        ],
        GalleryIndexSettings(
          collectionId: widget.collectionId,
          canReindex: _enabled('advancedFaceSearch'),
          cacheStatus: _raw?['imageCacheStatus']?.toString() ?? '',
          cacheReadyAt: _raw?['imageCacheReadyAt']?.toString(),
        ),
        _SwitchRow(
          title: 'Mobile only',
          subtitle:
              'Clients can only open this gallery in the Gallerista app '
              'by scanning its QR code. The website will not show it, and '
              'the app blocks screenshots and screen recording.',
          value: _bool('general', 'mobileOnly'),
          onChanged: (v) => _set('general', 'mobileOnly', v),
        ),
        _Section('Gallery experience'),
        _SwitchRow(
          title: 'Slideshow',
          subtitle: 'Let clients play the gallery as a slideshow.',
          value: _bool('general', 'slideshow'),
          onChanged: (v) => _set('general', 'slideshow', v),
        ),
        if (_bool('general', 'slideshow')) ...[
          _ChoiceRow(
            label: 'Slideshow speed',
            value: _str('general', 'slideshowSpeed'),
            options: const {
              'slow': 'Slow',
              'regular': 'Regular',
              'fast': 'Fast',
            },
            onChanged: (v) => _set('general', 'slideshowSpeed', v),
          ),
          _SwitchRow(
            title: 'Auto loop slideshow',
            value: _bool('general', 'slideshowAutoLoop'),
            onChanged: (v) => _set('general', 'slideshowAutoLoop', v),
          ),
        ],
        _SwitchRow(
          title: 'Social sharing',
          subtitle: 'Show share buttons to visitors.',
          value: _bool('general', 'socialSharing'),
          onChanged: (v) => _set('general', 'socialSharing', v),
        ),
        _SwitchRow(
          title: 'Show filenames',
          value: _str('preferences', 'filenameDisplay') == 'show',
          onChanged: (v) =>
              _set('preferences', 'filenameDisplay', v ? 'show' : 'hide'),
        ),
        _SwitchRow(
          title: 'Gallery assist',
          subtitle: 'Guide clients through favorites and downloads.',
          value: _bool('general', 'galleryAssist'),
          onChanged: (v) => _set('general', 'galleryAssist', v),
        ),
      ],
    );
  }

  Widget _privacy() {
    final pinOn = _bool('access', 'pinEnabled');
    final emailOn = _bool('general', 'emailRegistration');
    return _Tab(
      children: [
        _Section('Gallery access'),
        _dropdown(
          'Gallery status',
          _topValue('status')?.toString() ?? 'draft',
          const {'draft': 'Draft', 'published': 'Published'},
          (v) => _setTop('status', v),
        ),
        _SwitchRow(
          title: 'Gallery PIN',
          subtitle: 'Visitors must enter a PIN to open the gallery.',
          value: pinOn,
          onChanged: (v) {
            if (v && !_enabled('passwordProtection')) {
              AppToast.error('Password protection requires an eligible plan.');
              return;
            }
            _set('access', 'pinEnabled', v);
            if (v) _set('general', 'emailRegistration', false);
          },
        ),
        if (pinOn)
          _TextRow(
            label: 'PIN code',
            hint: '4–6 digits',
            initial: _str('access', 'pinCode'),
            keyboardType: TextInputType.number,
            digitsOnly: true,
            onChanged: (v) => _set('access', 'pinCode', v),
          ),
        _SwitchRow(
          title: 'Email registration',
          subtitle: 'Ask visitors for their email before viewing.',
          value: emailOn,
          onChanged: (v) {
            // Same rule as the web: email access turns the PIN off.
            _set('general', 'emailRegistration', v);
            if (v) _set('access', 'pinEnabled', false);
          },
        ),
        _SwitchRow(
          title: 'Marketing subscription',
          subtitle: 'Offer an opt-in to your marketing emails.',
          value: _bool('general', 'marketingSubscription'),
          onChanged: (v) => _set('general', 'marketingSubscription', v),
        ),
        if (emailOn)
          _TextRow(
            label: 'Allowed email addresses',
            initial: galleryStrings(_get('access', 'allowedEmails')).join(', '),
            keyboardType: TextInputType.emailAddress,
            maxLines: 3,
            onChanged: (v) => _set('access', 'allowedEmails', galleryEmails(v)),
          ),
        _Section('Gallery preferences'),
        _dropdown(
          'Filename display',
          _str('preferences', 'filenameDisplay'),
          const {'show': 'Show', 'hide': 'Hide'},
          (v) => _set('preferences', 'filenameDisplay', v),
        ),
        _dropdown(
          'Search engine visibility',
          _str('preferences', 'searchEngineVisibility'),
          const {
            'homepage': 'Homepage only',
            'all': 'All public pages',
            'hidden': 'Hidden',
          },
          (v) => _set('preferences', 'searchEngineVisibility', v),
        ),
        _dropdown(
          'Sharpening level',
          _str('preferences', 'sharpeningLevel'),
          const {'optimal': 'Optimal', 'low': 'Low', 'high': 'High'},
          (v) => _set('preferences', 'sharpeningLevel', v),
        ),
        _SwitchRow(
          title: 'RAW photo support',
          value: _bool('preferences', 'rawPhotoSupport'),
          onChanged: (v) => _set('preferences', 'rawPhotoSupport', v),
        ),
        _TextRow(
          label: 'Terms of service',
          initial: _str('preferences', 'termsOfService'),
          maxLines: 5,
          onChanged: (v) => _set('preferences', 'termsOfService', v),
        ),
        _TextRow(
          label: 'Privacy policy',
          initial: _str('preferences', 'privacyPolicy'),
          maxLines: 5,
          onChanged: (v) => _set('preferences', 'privacyPolicy', v),
        ),
      ],
    );
  }

  Widget _download() {
    final on = _bool('download', 'photoDownload');
    return _Tab(
      children: [
        _Section('Downloads'),
        if (!_enabled('downloads'))
          _planNote('Downloads require an eligible plan.'),
        _SwitchRow(
          title: 'Photo download',
          subtitle: 'Allow clients to download photos.',
          value: on,
          onChanged: (v) {
            if (v && !_enabled('downloads')) {
              AppToast.error('Downloads require an eligible plan.');
              return;
            }
            _set('download', 'photoDownload', v);
          },
        ),
        if (on) ...[
          _SwitchRow(
            title: 'Download all',
            subtitle: 'Let clients download the whole gallery.',
            value: _bool('download', 'galleryDownload'),
            onChanged: (v) => _set('download', 'galleryDownload', v),
          ),
          _SwitchRow(
            title: 'Single photo download',
            value: _bool('download', 'singlePhotoDownload'),
            onChanged: (v) => _set('download', 'singlePhotoDownload', v),
          ),
          if (_bool('download', 'singlePhotoDownload')) ...[
            _SwitchRow(
              title: 'Single photo download email tracking',
              subtitle:
                  'Track an email when already provided; open galleries do not require email for single photos.',
              value: _bool('download', 'singlePhotoDownloadEmailTracking'),
              onChanged: (v) =>
                  _set('download', 'singlePhotoDownloadEmailTracking', v),
            ),
            _SwitchRow(
              title: 'Restricted single photo download size',
              value: _bool('download', 'restrictedSinglePhotoDownloadSize'),
              onChanged: (v) =>
                  _set('download', 'restrictedSinglePhotoDownloadSize', v),
            ),
          ],
          _SwitchRow(
            title: 'High resolution',
            value: _bool('download', 'highResolution'),
            onChanged: (v) => _set('download', 'highResolution', v),
          ),
          if (_bool('download', 'highResolution'))
            _ChoiceRow(
              label: 'High resolution size',
              value: _str('download', 'highResolutionSize'),
              options: const {'Original': 'Original', '3600px': '3600px'},
              onChanged: (v) => _set('download', 'highResolutionSize', v),
            ),
          _SwitchRow(
            title: 'Web size',
            value: _bool('download', 'webSize'),
            onChanged: (v) => _set('download', 'webSize', v),
          ),
          if (_bool('download', 'webSize'))
            _ChoiceRow(
              label: 'Web size',
              value: _str('download', 'webSizePx'),
              options: const {
                '2048px': '2048px',
                '1024px': '1024px',
                '640px': '640px',
              },
              onChanged: (v) => _set('download', 'webSizePx', v),
            ),
        ],
        _SwitchRow(
          title: 'Video download',
          value: _bool('download', 'videoDownload'),
          onChanged: (v) {
            if (v && !_enabled('downloads')) {
              AppToast.error('Downloads require an eligible plan.');
              return;
            }
            _set('download', 'videoDownload', v);
          },
        ),
        _SwitchRow(
          title: 'Download PIN',
          subtitle: 'Require a PIN before downloading.',
          value: _bool('download', 'downloadPin'),
          onChanged: (v) {
            if (v && !_enabled('pinSet')) {
              AppToast.error('Download PIN requires an eligible plan.');
              return;
            }
            _set('download', 'downloadPin', v);
          },
        ),
        if (_bool('download', 'downloadPin'))
          _TextRow(
            label: 'Download PIN code',
            initial: _str('download', 'downloadPinCode'),
            keyboardType: TextInputType.number,
            digitsOnly: true,
            onChanged: (v) => _set('download', 'downloadPinCode', v),
          ),
        _Section('Advanced download settings'),
        _SwitchRow(
          title: 'Restrict downloads to gallery contacts',
          subtitle: 'Only assigned gallery contacts may download.',
          value: _bool('download', 'restrictDownloads'),
          onChanged: (v) {
            if (v && !_enabled('downloadLimit')) {
              AppToast.error('Download limits require an eligible plan.');
              return;
            }
            _set('download', 'restrictDownloads', v);
          },
        ),
        _SwitchRow(
          title: 'Limit photo downloads',
          value: _bool('download', 'limitDownloads'),
          onChanged: (v) {
            if (v && !_enabled('downloadLimit')) {
              AppToast.error('Download limits require an eligible plan.');
              return;
            }
            _set('download', 'limitDownloads', v);
          },
        ),
        if (_bool('download', 'limitDownloads'))
          _TextRow(
            label: 'Number of downloads',
            hint: 'e.g. 5',
            initial: _str('download', 'limitPinUsage'),
            keyboardType: TextInputType.number,
            digitsOnly: true,
            onChanged: (v) => _set('download', 'limitPinUsage', v),
          ),
      ],
    );
  }

  Widget _favorites() {
    return _Tab(
      children: [
        _Section('Favorites'),
        _SwitchRow(
          title: 'Favorite photos',
          subtitle: 'Clients can heart photos and build favorite lists.',
          value: _bool('favorite', 'favoritePhotos'),
          onChanged: (v) => _set('favorite', 'favoritePhotos', v),
        ),
        if (_bool('favorite', 'favoritePhotos')) ...[
          _SwitchRow(
            title: 'Favorite notes',
            subtitle: 'Clients can add a note to each favorite.',
            value: _bool('favorite', 'favoriteNotes'),
            onChanged: (v) => _set('favorite', 'favoriteNotes', v),
          ),
          _TextRow(
            label: 'Maximum favorites',
            hint: 'Leave empty for unlimited',
            initial: _str('favorite', 'maxFavorites'),
            keyboardType: TextInputType.number,
            digitsOnly: true,
            onChanged: (v) => _set('favorite', 'maxFavorites', v),
          ),
          _TextRow(
            label: 'Instructions for clients',
            hint: 'e.g. Choose your 40 favorite photos for the album.',
            initial: _str('favorite', 'description'),
            maxLines: 3,
            onChanged: (v) => _set('favorite', 'description', v),
          ),
          _Section('Print shop handoff'),
          _SwitchRow(
            title: 'Send favorites to print shop',
            subtitle:
                'Send the selected photo numbers and available files to the print shop.',
            value: _bool('favorite', 'autoShareToPrintShop'),
            onChanged: (v) => _set('favorite', 'autoShareToPrintShop', v),
          ),
          if (_bool('favorite', 'autoShareToPrintShop'))
            _TextRow(
              label: 'Print shop email',
              initial: _str('favorite', 'printShopEmail'),
              keyboardType: TextInputType.emailAddress,
              onChanged: (v) => _set('favorite', 'printShopEmail', v.trim()),
            ),
        ],
      ],
    );
  }

  Widget _store() => _Tab(
    children: [
      _Section('Print store'),
      if (!_enabled('store'))
        _planNote(
          'Paid store requires an eligible plan. Free print requests are separate.',
        ),
      if (_plan['multipleGalleryStores'] == false)
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 20),
          child: Text('Your plan supports one active gallery store.'),
        ),
      _SwitchRow(
        title: 'Store status',
        subtitle: 'Sell prints and digital downloads from this gallery.',
        value: _storeOn,
        onChanged: (v) {
          if (v && !_enabled('store')) {
            AppToast.error('Store requires an eligible plan.');
            return;
          }
          _setStore(v);
        },
      ),
      _Section('Free print requests'),
      _SwitchRow(
        title: 'Enable free print requests',
        subtitle: 'Let clients request prints without payment.',
        value: _bool('store', 'printRequestsEnabled'),
        onChanged: (v) => _set('store', 'printRequestsEnabled', v),
      ),
      if (_bool('store', 'printRequestsEnabled')) ...[
        GalleryPrintOptions(
          label: 'Print sizes',
          values: galleryStrings(_get('store', 'freePrintSizes')),
          onChanged: (v) => _set('store', 'freePrintSizes', v),
        ),
        GalleryPrintOptions(
          label: 'Paper types',
          values: galleryStrings(_get('store', 'freePrintPapers')),
          onChanged: (v) => _set('store', 'freePrintPapers', v),
        ),
      ],
      _Section('Print fulfillment company'),
      _TextRow(
        label: 'Print-company email',
        hint: 'orders@example.com',
        initial: _str('store', 'printLabEmail'),
        keyboardType: TextInputType.emailAddress,
        onChanged: (v) => _set('store', 'printLabEmail', v.trim()),
      ),
      _SwitchRow(
        title: 'Notify for free print requests',
        value: _bool('store', 'notifyPrintLabForFreeRequests'),
        onChanged: (v) => _set('store', 'notifyPrintLabForFreeRequests', v),
      ),
      _SwitchRow(
        title: 'Notify for paid orders',
        value: _bool('store', 'notifyPrintLabForPaidOrders'),
        onChanged: (v) => _set('store', 'notifyPrintLabForPaidOrders', v),
      ),
      _Section('Products and pricing'),
      _dropdown(
        'Price sheet',
        _str('store', 'priceSheetId'),
        {
          '': 'Choose a price sheet',
          for (final sheet in _sheets ?? <Map<String, dynamic>>[])
            sheet['_id'].toString():
                '${sheet['name']} (${sheet['productCount'] ?? 0} products)',
        },
        (v) => _set('store', 'priceSheetId', v),
        enabled: _sheets != null,
      ),
      if (_sheets == null) _optionNotice(),
      _SwitchRow(
        title: 'Show Print Store navigation',
        value: _bool('store', 'showPrintStoreNav'),
        onChanged: (v) => _set('store', 'showPrintStoreNav', v),
      ),
      _SwitchRow(
        title: 'Buy this photo',
        value: _bool('store', 'showBuyPhotoButton'),
        onChanged: (v) => _set('store', 'showBuyPhotoButton', v),
      ),
      _SwitchRow(
        title: 'Personalized product preview / bulk purchases',
        value: _bool('store', 'allowBulkBuy'),
        onChanged: (v) => setState(() {
          final patch = _changed['store'] ??= {};
          patch['allowBulkBuy'] = v;
          patch['productPreview'] = v;
        }),
      ),
      _TextRow(
        label: 'Minimum order (EUR)',
        hint: '0 = no minimum',
        initial: _str('store', 'minimumOrderAmount'),
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        onChanged: (v) => _set(
          'store',
          'minimumOrderAmount',
          v.trim().isEmpty ? '0' : v.trim(),
        ),
      ),
      _SwitchRow(
        title: 'Require professional information',
        value: _bool('store', 'requireProfessionalInfo'),
        onChanged: (v) => _set('store', 'requireProfessionalInfo', v),
      ),
    ],
  );

  static List<String> _list(String value) =>
      value.split(',').map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
}

class _Tab extends StatelessWidget {
  const _Tab({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) =>
      ListView(padding: const EdgeInsets.only(bottom: 48), children: children);
}

class _Section extends StatelessWidget {
  const _Section(this.title);

  final String title;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 8),
      child: Text(
        title.toUpperCase(),
        style: const TextStyle(
          fontSize: 12,
          letterSpacing: 1.2,
          fontWeight: FontWeight.w700,
          color: AppColors.galleryMeta,
        ),
      ),
    );
  }
}

class _SwitchRow extends StatelessWidget {
  const _SwitchRow({
    required this.title,
    required this.value,
    required this.onChanged,
    this.subtitle,
  });

  final String title;
  final String? subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    return SwitchListTile(
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.w500)),
      subtitle: subtitle == null
          ? null
          : Text(
              subtitle!,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.galleryMeta,
              ),
            ),
      value: value,
      activeThumbColor: AppColors.white,
      activeTrackColor: AppColors.galleryPurple,
      contentPadding: const EdgeInsets.symmetric(horizontal: 20),
      onChanged: onChanged,
    );
  }
}

class _TextRow extends StatefulWidget {
  _TextRow({
    required this.label,
    required this.initial,
    required this.onChanged,
    this.hint,
    this.keyboardType,
    this.digitsOnly = false,
    this.maxLines = 1,
  }) : super(key: ValueKey(label));

  final String label;
  final String initial;
  final String? hint;
  final ValueChanged<String> onChanged;
  final TextInputType? keyboardType;
  final bool digitsOnly;
  final int maxLines;

  @override
  State<_TextRow> createState() => _TextRowState();
}

class _TextRowState extends State<_TextRow> {
  late final _controller = TextEditingController(text: widget.initial);
  final _focus = FocusNode();
  final _syncFrame = FrameActionGate();
  @override
  void didUpdateWidget(covariant _TextRow oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initial != widget.initial && !_focus.hasFocus) {
      _syncFrame.schedule(() {
        if (mounted && !_focus.hasFocus && _controller.text != widget.initial)
          _controller.text = widget.initial;
      });
    }
  }

  @override
  void dispose() {
    _syncFrame.dispose();
    _controller.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
    child: TextFormField(
      controller: _controller,
      focusNode: _focus,
      onChanged: widget.onChanged,
      keyboardType: widget.keyboardType,
      maxLines: widget.maxLines,
      inputFormatters: [
        if (widget.digitsOnly) FilteringTextInputFormatter.digitsOnly,
      ],
      decoration: InputDecoration(
        labelText: widget.label,
        hintText: widget.hint,
      ),
    ),
  );
}

class _TapRow extends StatelessWidget {
  const _TapRow({
    required this.label,
    required this.value,
    required this.onTap,
    this.onClear,
  });

  final String label;
  final String value;
  final VoidCallback onTap;
  final VoidCallback? onClear;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 20),
      title: Text(label, style: const TextStyle(fontWeight: FontWeight.w500)),
      subtitle: Text(value),
      onTap: onTap,
      trailing: onClear == null
          ? const Icon(Icons.event_outlined)
          : IconButton(
              tooltip: 'Clear',
              onPressed: onClear,
              icon: const Icon(Icons.close_rounded),
            ),
    );
  }
}

class _ChoiceRow extends StatelessWidget {
  const _ChoiceRow({
    required this.label,
    required this.value,
    required this.options,
    required this.onChanged,
  });

  final String label;
  final String value;
  final Map<String, String> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 13, color: AppColors.galleryMeta),
          ),
          const SizedBox(height: 8),
          SegmentedButton<String>(
            segments: [
              for (final e in options.entries)
                ButtonSegment(value: e.key, label: Text(e.value)),
            ],
            selected: {options.containsKey(value) ? value : options.keys.first},
            showSelectedIcon: false,
            onSelectionChanged: (v) => onChanged(v.first),
          ),
        ],
      ),
    );
  }
}

class GalleryPrintOptions extends StatelessWidget {
  const GalleryPrintOptions({
    super.key,
    required this.label,
    required this.values,
    required this.onChanged,
  });
  final String label;
  final List<String> values;
  final ValueChanged<List<String>> onChanged;
  Future<void> _add(BuildContext context) async {
    String draft = '';
    final result = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Add $label'),
        content: TextField(
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'Separate multiple options with commas',
          ),
          onChanged: (v) => draft = v,
          onSubmitted: (v) => Navigator.pop(ctx, v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, draft),
            child: const Text('Add'),
          ),
        ],
      ),
    );
    if (result != null && context.mounted)
      onChanged(
        cleanGalleryOptions([...values, ...result.split(RegExp(r'[,;\n]+'))]),
      );
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.titleSmall),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final v in values)
              InputChip(
                label: Text(v),
                onDeleted: () =>
                    onChanged(values.where((item) => item != v).toList()),
              ),
            ActionChip(
              avatar: const Icon(Icons.add, size: 18),
              label: const Text('Add'),
              onPressed: () => _add(context),
            ),
          ],
        ),
      ],
    ),
  );
}
