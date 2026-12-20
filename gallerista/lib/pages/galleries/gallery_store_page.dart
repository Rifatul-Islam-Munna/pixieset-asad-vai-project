import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:gallerista/core/utils/app_network_image.dart';
import 'package:gallerista/core/utils/app_toast.dart';
import 'package:gallerista/gallery/collection_models.dart';
import 'package:gallerista/gallery/gallery_store.dart';
import 'package:gallerista/gallery/public_gallery_api.dart';
import 'package:gallerista/gallery/public_gallery_features.dart';
import 'package:gallerista/pages/galleries/gallery_store_product_page.dart';

class GalleryStorePage extends StatefulWidget {
  const GalleryStorePage({
    super.key,
    required this.session,
    required this.collection,
    this.photo,
    this.email,
    this.pin,
    this.openCart = false,
  });
  final GalleryStoreSession session;
  final Collection collection;
  final CollectionImage? photo;
  final String? email, pin;
  final bool openCart;
  @override
  State<GalleryStorePage> createState() => _GalleryStorePageState();
}

class _GalleryStorePageState extends State<GalleryStorePage> {
  late bool _cart = widget.openCart;
  bool _loading = true;
  String? _error, _category;
  GalleryStoreSession get session => widget.session;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool refresh = true}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await session.load(refresh: refresh);
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _product(Map<String, dynamic> product) async {
    if (session.pending != null) {
      setState(() => _cart = true);
      return;
    }
    final added = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => StoreProductPage(
          session: session,
          collection: widget.collection,
          product: product,
          initialPhoto: widget.photo,
          email: widget.email,
          pin: widget.pin,
        ),
      ),
    );
    if (mounted && added == true) {
      setState(() => _cart = true);
      AppToast.success('Added to cart');
    }
  }

  Future<void> _checkout() async {
    await Navigator.push<void>(
      context,
      MaterialPageRoute(
        builder: (_) =>
            GalleryCheckoutPage(session: session, email: widget.email),
      ),
    );
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final products = session.products
        .where(
          (p) => widget.photo == null || storeCanUsePhoto(p, widget.photo!),
        )
        .toList();
    final categories = products.map(storeCategory).toSet().toList();
    final visible = products
        .where((p) => _category == null || storeCategory(p) == _category)
        .toList();
    return Scaffold(
      appBar: AppBar(
        title: Text(
          _cart
              ? 'Shopping cart'
              : widget.photo == null
              ? 'Print Store'
              : 'Buy photo',
        ),
        actions: [
          IconButton(
            tooltip: _cart ? 'Continue shopping' : 'Open cart',
            onPressed: () => setState(() => _cart = !_cart),
            icon: Badge(
              isLabelVisible: !_cart && session.count > 0,
              label: Text('${session.count}'),
              child: Icon(
                _cart ? Icons.storefront_outlined : Icons.shopping_bag_outlined,
              ),
            ),
          ),
          if (!_cart)
            IconButton(
              tooltip: 'Refresh catalog',
              onPressed: _loading ? null : () => _load(refresh: true),
              icon: const Icon(Icons.refresh),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(_error!),
                    OutlinedButton(
                      onPressed: () => _load(refresh: true),
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          : _cart
          ? _cartBody()
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (widget.photo != null)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 64,
                          height: 64,
                          child:
                              widget.photo!.isVideo && !widget.photo!.hasPoster
                              ? const Icon(Icons.play_circle)
                              : AppNetworkImage(
                                  url: widget.photo!.gridUrl,
                                  allowSampleFallback: false,
                                ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            widget.photo!.displayName,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 4),
                  child: Text(
                    widget.collection.name,
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                SizedBox(
                  height: 54,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 6,
                    ),
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(
                          label: const Text('All products'),
                          selected: _category == null,
                          onSelected: (_) => setState(() => _category = null),
                        ),
                      ),
                      for (final category in categories)
                        Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ChoiceChip(
                            label: Text(category),
                            selected: _category == category,
                            onSelected: (_) =>
                                setState(() => _category = category),
                          ),
                        ),
                    ],
                  ),
                ),
                Expanded(
                  child: visible.isEmpty
                      ? const Center(child: Text('No products available.'))
                      : GridView.builder(
                          padding: const EdgeInsets.all(12),
                          gridDelegate:
                              const SliverGridDelegateWithMaxCrossAxisExtent(
                                maxCrossAxisExtent: 240,
                                mainAxisExtent: 240,
                                crossAxisSpacing: 10,
                                mainAxisSpacing: 10,
                              ),
                          itemCount: visible.length,
                          itemBuilder: (_, i) {
                            final p = visible[i];
                            final photos =
                                p['previewImages'] is List &&
                                    (p['previewImages'] as List).isNotEmpty
                                ? p['previewImages'] as List
                                : p['images'] is List
                                ? p['images'] as List
                                : const [];
                            return Card(
                              clipBehavior: Clip.antiAlias,
                              child: InkWell(
                                onTap: () => _product(p),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Expanded(
                                      child: SizedBox(
                                        width: double.infinity,
                                        child: photos.isEmpty
                                            ? const ColoredBox(
                                                color: Color(0xfff0f0f0),
                                                child: Icon(
                                                  Icons.shopping_bag_outlined,
                                                  size: 40,
                                                ),
                                              )
                                            : AppNetworkImage(
                                                url: resolveImageUrl(
                                                  storeText(photos.first),
                                                ),
                                                allowSampleFallback: false,
                                              ),
                                      ),
                                    ),
                                    Padding(
                                      padding: const EdgeInsets.all(10),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            storeText(p['name']),
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                          const SizedBox(height: 4),
                                          Text(
                                            'From ${storeMoney(storeStartingPrice(p), session.currency)}',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
    );
  }

  Widget _cartBody() {
    if (session.cart.isEmpty && session.pending == null)
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.shopping_bag_outlined, size: 54),
            const Text('Your cart is empty'),
            TextButton(
              onPressed: () => setState(() => _cart = false),
              child: const Text('Continue shopping'),
            ),
          ],
        ),
      );
    final pending = session.pending != null;
    final subtotal = session.cart.fold<double>(
      0,
      (sum, item) => sum + item.price * item.quantity,
    );
    return Column(
      children: [
        if (pending)
          const Padding(
            padding: EdgeInsets.all(12),
            child: Text(
              'A payment is pending. Check its status before starting another checkout.',
            ),
          ),
        Expanded(
          child: ListView.separated(
            padding: const EdgeInsets.all(12),
            itemCount: session.cart.length,
            separatorBuilder: (_, i) => const Divider(),
            itemBuilder: (_, i) {
              final item = session.cart[i], photo = item.image;
              return Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 76,
                    height: 76,
                    child: photo == null
                        ? const Icon(Icons.shopping_bag_outlined)
                        : photo.isVideo && !photo.hasPoster
                        ? const Icon(Icons.play_circle)
                        : AppNetworkImage(
                            url: photo.gridUrl,
                            allowSampleFallback: false,
                          ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          storeText(item.product['name']),
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        if (item.variant != null)
                          Text(storeText(item.variant!['label'])),
                        if (photo != null)
                          Text(
                            photo.displayName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        Text(
                          storeMoney(
                            item.price * item.quantity,
                            session.currency,
                          ),
                        ),
                        if (!pending && !item.limited)
                          StoreQuantity(
                            value: item.quantity,
                            onChanged: (q) => setState(() => item.quantity = q),
                          ),
                        if (!pending && item.crop != null && photo != null)
                          TextButton(
                            onPressed: () async {
                              final crop =
                                  await Navigator.push<Map<String, dynamic>>(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => StoreCropPage(
                                        image: photo,
                                        initial: item.crop!,
                                      ),
                                    ),
                                  );
                              if (crop != null && mounted)
                                setState(() => item.crop = crop);
                            },
                            child: const Text('Edit crop'),
                          ),
                      ],
                    ),
                  ),
                  if (!pending)
                    IconButton(
                      tooltip: 'Remove item',
                      onPressed: () => setState(() => session.cart.removeAt(i)),
                      icon: const Icon(Icons.close),
                    ),
                ],
              );
            },
          ),
        ),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Subtotal: ${storeMoney(subtotal, session.currency)}',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const Text(
                  'Shipping, tax and discounts are calculated at checkout.',
                ),
                const SizedBox(height: 10),
                FilledButton(
                  onPressed: _checkout,
                  child: Text(pending ? 'Check payment' : 'Checkout'),
                ),
                if (!pending)
                  TextButton(
                    onPressed: () => setState(() => _cart = false),
                    child: const Text('Continue shopping'),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class GalleryCheckoutPage extends StatefulWidget {
  const GalleryCheckoutPage({super.key, required this.session, this.email});
  final GalleryStoreSession session;
  final String? email;
  @override
  State<GalleryCheckoutPage> createState() => _GalleryCheckoutPageState();
}

class _GalleryCheckoutPageState extends State<GalleryCheckoutPage> {
  late final _fields = {
    for (final key in [
      'name',
      'email',
      'phone',
      'country',
      'line1',
      'line2',
      'city',
      'state',
      'postalCode',
      'company',
      'taxId',
      'invoiceNote',
      'buyerNote',
      'couponCode',
    ])
      key: TextEditingController(
        text: key == 'email' ? widget.email ?? '' : '',
      ),
  };
  GalleryStoreSession get session => widget.session;
  bool get physical => session.cart.any((i) => !i.digital);
  Map<String, dynamic> get settings => session.settings;
  List<String> get providers => ['stripe', 'paypal']
      .where(
        (p) =>
            galleryMap(galleryMap(settings['paymentMethods'])[p])['enabled'] ==
            true,
      )
      .toList();
  late String? _provider = providers.firstOrNull;
  String? _shipping;
  bool _busy = false, _marketing = false, _paid = false;
  Map<String, dynamic>? _totals;
  String? _error;
  String _text(String key) => _fields[key]!.text.trim();
  List<Map<String, dynamic>> get _shippingChoices => storeRows(
    session.data?['shipping'],
  ).where((m) => storeShippingApplies(m, _text('country'))).toList();
  @override
  void dispose() {
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  void _invalidate() {
    if (_busy) return;
    setState(() {
      _totals = null;
      _error = null;
      if (!_shippingChoices.any((m) => storeText(m['_id']) == _shipping))
        _shipping = null;
    });
  }

  Map<String, dynamic> _body() => {
    'checkoutSource': 'public-store',
    'paymentProvider': _provider,
    'customer': {
      'name': _text('name'),
      'email': _text('email'),
      'phone': _text('phone'),
      'address': {
        for (final key in [
          'country',
          'line1',
          'line2',
          'city',
          'state',
          'postalCode',
        ])
          key: _text(key),
      },
    },
    'professionalInfo': {
      for (final key in ['company', 'taxId', 'invoiceNote']) key: _text(key),
    },
    'marketingOptIn': _marketing,
    if (physical && _shipping != null) 'shippingMethodId': _shipping,
    'couponCode': _text('couponCode').toUpperCase(),
    'items': session.cart.map((i) => i.toRequest()).toList(),
  };
  String? _validation() {
    if (_text('name').isEmpty ||
        !RegExp(r'^\S+@\S+\.\S+$').hasMatch(_text('email')))
      return 'Enter your name and a valid email address.';
    if (physical &&
        [
          'country',
          'line1',
          'city',
          'postalCode',
        ].any((key) => _text(key).isEmpty))
      return 'Enter a complete shipping address.';
    if (physical && _shippingChoices.isNotEmpty && _shipping == null)
      return 'Choose a shipping method.';
    if (physical &&
        storeRows(session.data?['shipping']).isNotEmpty &&
        _shippingChoices.isEmpty)
      return 'No shipping method is available for this destination.';
    if (settings['requireProfessionalInfo'] == true && _text('company').isEmpty)
      return 'Company or professional information is required.';
    return null;
  }

  Future<void> _price() async {
    if (_busy) return;
    final validation = _validation();
    if (validation != null) {
      setState(() => _error = validation);
      return;
    }
    setState(() {
      _busy = true;
      _totals = null;
      _error = null;
    });
    try {
      final totals = await PublicGalleryApi.action(
        session.link,
        'store/cart/price',
        _body(),
      );
      if (mounted) setState(() => _totals = totals);
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openPayment() async {
    final url = Uri.tryParse(storeText(session.pending?['checkoutUrl']));
    if (url == null ||
        url.scheme != 'https' ||
        url.host.isEmpty ||
        url.userInfo.isNotEmpty)
      throw const FormatException('Invalid secure payment URL.');
    if (!await launchUrl(url, mode: LaunchMode.inAppBrowserView)) {
      if (!await launchUrl(url, mode: LaunchMode.externalApplication))
        throw const FormatException('Could not open secure payment.');
    }
  }

  Future<void> _pay() async {
    if (_busy ||
        session.pending != null ||
        _totals == null ||
        _provider == null ||
        settings['canCheckout'] != true)
      return;
    final validation = _validation();
    if (validation != null) {
      setState(() => _error = validation);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final base = GalleryLink.build(
        dotenv.get('WEB_URL', fallback: 'https://gallerista.app').trim(),
        session.link.site,
        session.link.slug,
      );
      final result = await PublicGalleryApi.action(
        session.link,
        'store/checkout',
        {
          ..._body(),
          'note': _text('buyerNote'),
          'successUrl': '$base/store/success?session_id={CHECKOUT_SESSION_ID}',
          'paypalSuccessUrl': '$base/store/success?provider=paypal',
          'cancelUrl': '$base/checkout',
        },
      );
      // The order is not paid merely because a checkout URL was returned.
      if (storeText(result['checkoutUrl']).isEmpty)
        throw const FormatException('Checkout was not created.');
      session.pending = result;
      if (!mounted) return;
      setState(() {});
      await _openPayment();
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verify() async {
    if (_busy || session.pending == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final pending = session.pending!;
      final provider = storeText(pending['paymentProvider']);
      final id = storeText(
        provider == 'paypal' ? pending['paypalOrderId'] : pending['sessionId'],
      );
      if (id.isEmpty)
        throw const FormatException('Payment reference is missing.');
      final result = await PublicGalleryApi.verifyStorePayment(provider, id);
      if (!mounted) return;
      if (result['success'] == true) {
        session.pending = null;
        session.cart.clear();
        setState(() => _paid = true);
      } else if (result['status'] == 'expired') {
        session.pending = null;
        setState(() {
          _totals = null;
          _error = 'Checkout expired. You may calculate totals and try again.';
        });
      } else {
        setState(
          () => _error =
              'Payment has not been confirmed. Complete payment or check again.',
        );
      }
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reopen() async {
    try {
      await _openPayment();
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    }
  }

  Widget _field(String key, String label, {TextInputType? keyboard}) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextField(
      controller: _fields[key],
      enabled: !_busy,
      keyboardType: keyboard,
      onChanged: (_) => _invalidate(),
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
      ),
    ),
  );
  Widget _priceLine(String label, String key) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label),
        Text(
          storeMoney(_totals?[key], session.currency),
          style: key == 'total'
              ? const TextStyle(fontWeight: FontWeight.bold)
              : null,
        ),
      ],
    ),
  );
  @override
  Widget build(BuildContext context) {
    final pending = session.pending != null;
    return Scaffold(
      appBar: AppBar(title: const Text('Checkout')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (_paid) ...[
              const Icon(
                Icons.check_circle_outline,
                size: 70,
                color: Colors.green,
              ),
              const SizedBox(height: 18),
              const Center(
                child: Text(
                  'Payment successful',
                  style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
                ),
              ),
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  'Your order is confirmed by the payment provider. Order confirmation and tracking are handled by the existing store.',
                  textAlign: TextAlign.center,
                ),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Back to store'),
              ),
            ] else if (pending) ...[
              const Icon(Icons.payment, size: 54),
              const SizedBox(height: 14),
              Text(
                'Complete secure payment',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  'Return here after paying with Stripe or PayPal. Your cart will only be cleared after the server verifies your payment.',
                ),
              ),
              FilledButton(
                onPressed: _busy ? null : _verify,
                child: const Text('Check payment status'),
              ),
              OutlinedButton(
                onPressed: _busy ? null : _reopen,
                child: const Text('Resume secure payment'),
              ),
            ] else ...[
              Text(
                'Contact details',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 12),
              _field('name', 'Full name'),
              _field(
                'email',
                'Email address',
                keyboard: TextInputType.emailAddress,
              ),
              _field('phone', 'Phone', keyboard: TextInputType.phone),
              Text(
                physical ? 'Shipping address' : 'Billing country',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 12),
              _field('country', 'Country'),
              if (physical) ...[
                _field('line1', 'Address line 1'),
                _field('line2', 'Address line 2 (optional)'),
                _field('city', 'City'),
                _field('state', 'State / region'),
                _field('postalCode', 'Postal code'),
                Text(
                  'Shipping method',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (_shippingChoices.isEmpty)
                  const Text(
                    'No configured shipping options match your country.',
                  ),
                for (final method in _shippingChoices)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      _shipping == storeText(method['_id'])
                          ? Icons.radio_button_checked
                          : Icons.radio_button_off,
                    ),
                    title: Text(storeText(method['name'])),
                    subtitle: Text(
                      storeMoney(method['price'], session.currency),
                    ),
                    onTap: _busy
                        ? null
                        : () {
                            setState(
                              () => _shipping = storeText(method['_id']),
                            );
                            _invalidate();
                          },
                  ),
              ],
              if (settings['requireProfessionalInfo'] == true) ...[
                const SizedBox(height: 14),
                Text(
                  'Professional information',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 12),
                _field('company', 'Company'),
                _field('taxId', 'Tax ID'),
                _field('invoiceNote', 'Invoice note'),
              ],
              const SizedBox(height: 12),
              TextField(
                controller: _fields['buyerNote'],
                enabled: !_busy,
                maxLength: 1000,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Note for the seller (optional)',
                  helperText: 'Do not include payment details.',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              _field('couponCode', 'Coupon code'),
              if (galleryMap(
                    galleryMap(session.data?['marketing'])['optIn'],
                  )['storeCheckout'] ==
                  true)
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _marketing,
                  title: const Text('Send me updates and special offers'),
                  onChanged: _busy
                      ? null
                      : (v) {
                          setState(() => _marketing = v == true);
                        },
                ),
              Text(
                'Payment method',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              for (final provider in providers)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    _provider == provider
                        ? Icons.radio_button_checked
                        : Icons.radio_button_off,
                  ),
                  title: Text(provider == 'paypal' ? 'PayPal' : 'Stripe'),
                  onTap: _busy
                      ? null
                      : () => setState(() => _provider = provider),
                ),
              if (providers.isEmpty || settings['canCheckout'] != true)
                Text(
                  storeText(settings['checkoutMessage']).isEmpty
                      ? 'Payment is not configured for this store.'
                      : storeText(settings['checkoutMessage']),
                ),
              const Divider(height: 30),
              if (_totals != null) ...[
                _priceLine('Subtotal', 'subtotal'),
                _priceLine('Shipping', 'shipping'),
                _priceLine('Tax', 'tax'),
                _priceLine('Discount', 'discount'),
                _priceLine('Total', 'total'),
              ] else
                const Text(
                  'Calculate the final price, including taxes, shipping and coupons, before paying.',
                ),
              const SizedBox(height: 12),
              OutlinedButton(
                onPressed: _busy ? null : _price,
                child: Text(
                  _totals == null ? 'Calculate total' : 'Refresh total',
                ),
              ),
              FilledButton(
                onPressed:
                    _busy ||
                        _totals == null ||
                        _provider == null ||
                        settings['canCheckout'] != true
                    ? null
                    : _pay,
                child: Text(
                  'Pay with ${_provider == 'paypal' ? 'PayPal' : 'Stripe'}',
                ),
              ),
            ],
            if (_busy)
              const Padding(
                padding: EdgeInsets.all(12),
                child: LinearProgressIndicator(),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class FreePrintRequestPage extends StatefulWidget {
  const FreePrintRequestPage({
    super.key,
    required this.session,
    required this.photo,
    this.email,
  });
  final GalleryStoreSession session;
  final CollectionImage photo;
  final String? email;
  @override
  State<FreePrintRequestPage> createState() => _FreePrintRequestPageState();
}

class _FreePrintRequestPageState extends State<FreePrintRequestPage> {
  late final _email = TextEditingController(text: widget.email ?? '');
  final _name = TextEditingController(), _note = TextEditingController();
  final _rows = <Map<String, dynamic>>[];
  bool _busy = true;
  String? _error, _order;
  List<String> get _sizes => (widget.session.settings['freePrintSizes'] is List
      ? (widget.session.settings['freePrintSizes'] as List)
            .map(storeText)
            .where((s) => s.isNotEmpty)
            .toList()
      : <String>[]);
  List<String> get _papers =>
      (widget.session.settings['freePrintPapers'] is List
      ? (widget.session.settings['freePrintPapers'] as List)
            .map(storeText)
            .where((s) => s.isNotEmpty)
            .toList()
      : <String>[]);
  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _email.dispose();
    _name.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.session.load(refresh: true);
      if (!mounted) return;
      if (widget.session.settings['printRequestsEnabled'] != true ||
          _sizes.isEmpty ||
          _papers.isEmpty)
        throw const FormatException(
          'Print requests are unavailable for this gallery.',
        );
      if (_rows.isEmpty) _add();
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  List<String> get _unused =>
      _sizes.where((size) => !_rows.any((r) => r['size'] == size)).toList();
  void _add() {
    if (_unused.isEmpty || _papers.isEmpty) return;
    setState(
      () => _rows.add({
        'size': _unused.first,
        'paper': _papers.first,
        'quantity': 1,
      }),
    );
  }

  Future<void> _submit() async {
    if (_busy || _rows.isEmpty || _order != null) return;
    if (_name.text.trim().isEmpty ||
        !RegExp(r'^\S+@\S+\.\S+$').hasMatch(_email.text.trim())) {
      setState(() => _error = 'Enter your name and a valid email address.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await PublicGalleryApi.action(
        widget.session.link,
        'store/checkout',
        {
          'printRequest': true,
          'checkoutSource': 'print-request',
          'customer': {'name': _name.text.trim(), 'email': _email.text.trim()},
          'note': _note.text.trim(),
          'items': [
            for (final row in _rows) {...row, 'imageId': widget.photo.id},
          ],
        },
      );
      if (result['completed'] != true)
        throw const FormatException('The print request was not confirmed.');
      if (mounted)
        setState(
          () => _order = storeText(galleryMap(result['order'])['orderNumber']),
        );
    } catch (e) {
      if (mounted) setState(() => _error = storeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Free print request')),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          if (_order != null) ...[
            const Icon(
              Icons.check_circle_outline,
              size: 64,
              color: Colors.green,
            ),
            const Center(
              child: Text(
                'Print request sent',
                style: TextStyle(fontSize: 23, fontWeight: FontWeight.bold),
              ),
            ),
            Text(
              'Request $_order. No payment charged.',
              textAlign: TextAlign.center,
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Back to gallery'),
            ),
          ] else ...[
            SizedBox(
              height: 200,
              child: AppNetworkImage(
                url: widget.photo.viewerUrl,
                fit: BoxFit.contain,
                allowSampleFallback: false,
              ),
            ),
            const SizedBox(height: 12),
            const Text(
              'Choose one or more sizes, paper types and quantities. No payment required.',
            ),
            for (final row in _rows)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    children: [
                      DropdownButtonFormField<String>(
                        initialValue: row['size'] as String,
                        decoration: const InputDecoration(labelText: 'Size'),
                        items: [
                          for (final size in _sizes)
                            DropdownMenuItem(
                              value: size,
                              enabled:
                                  row['size'] == size || _unused.contains(size),
                              child: Text(size),
                            ),
                        ],
                        onChanged: _busy
                            ? null
                            : (v) {
                                if (v != null) setState(() => row['size'] = v);
                              },
                      ),
                      DropdownButtonFormField<String>(
                        initialValue: row['paper'] as String,
                        decoration: const InputDecoration(labelText: 'Paper'),
                        items: [
                          for (final p in _papers)
                            DropdownMenuItem(value: p, child: Text(p)),
                        ],
                        onChanged: _busy
                            ? null
                            : (v) {
                                if (v != null) setState(() => row['paper'] = v);
                              },
                      ),
                      Row(
                        children: [
                          const Expanded(child: Text('Quantity')),
                          StoreQuantity(
                            value: row['quantity'] as int,
                            max: 100,
                            onChanged: _busy
                                ? null
                                : (v) => setState(() => row['quantity'] = v),
                          ),
                          if (_rows.length > 1)
                            IconButton(
                              onPressed: _busy
                                  ? null
                                  : () => setState(() => _rows.remove(row)),
                              icon: const Icon(Icons.delete_outline),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            OutlinedButton(
              onPressed: _busy || _unused.isEmpty ? null : _add,
              child: const Text('Add size'),
            ),
            TextField(
              controller: _name,
              enabled: !_busy,
              decoration: const InputDecoration(labelText: 'Your name'),
            ),
            TextField(
              controller: _email,
              enabled: !_busy,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Email address'),
            ),
            TextField(
              controller: _note,
              enabled: !_busy,
              maxLength: 1000,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'Notes for photographer',
              ),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy || _rows.isEmpty ? null : _submit,
              child: const Text('Request prints for free'),
            ),
          ],
          if (_busy)
            const Padding(
              padding: EdgeInsets.all(12),
              child: LinearProgressIndicator(),
            ),
          if (_error != null) ...[
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
            if (_rows.isEmpty)
              TextButton(
                onPressed: _busy ? null : _load,
                child: const Text('Retry'),
              ),
          ],
        ],
      ),
    ),
  );
}
