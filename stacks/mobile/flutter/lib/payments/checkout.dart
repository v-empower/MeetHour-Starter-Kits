// Stripe Checkout opens in the phone's browser (the kit API answers its checkoutUrl). Back in the app, the screens ask
// the kit API again: the booking or order is paid once Stripe says so. Screens use the CheckoutOpener interface, so
// widget tests can use a fake.
import 'package:url_launcher/url_launcher.dart';

abstract class CheckoutOpener {
  /// Opens [url] outside the app. False when nothing could open it.
  Future<bool> open(Uri url);
}

class SystemBrowser implements CheckoutOpener {
  const SystemBrowser();

  @override
  Future<bool> open(Uri url) async {
    try {
      return await launchUrl(url, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }
}
