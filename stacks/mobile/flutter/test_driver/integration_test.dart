// Runs integration_test/ on a device and saves its screenshots (build/screenshots, or KIT_SHOTS_DIR).
import 'dart:io';

import 'package:integration_test/integration_test_driver_extended.dart';

Future<void> main() => integrationDriver(
      onScreenshot: (name, bytes, [args]) async {
        final dir = Platform.environment['KIT_SHOTS_DIR'] ?? 'build/screenshots';
        final file = File('$dir/$name.png');
        await file.create(recursive: true);
        await file.writeAsBytes(bytes);
        return true;
      },
    );
