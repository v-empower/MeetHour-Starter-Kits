// Meet Hour starter kit: the mobile app. Reads the kit's theme and use case (kit/catalog.json, kit.config.json), talks
// to the kit's web backend over the kit API, and joins meetings with the Meet Hour Flutter SDK.
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'api/api_base.dart';
import 'api/kit_api.dart';
import 'app.dart';
import 'app_state.dart';
import 'kit/kit.dart';
import 'meeting/meeting_launcher.dart';
import 'storage/kit_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final Kit kit;
  try {
    kit = await Kit.load(rootBundle);
  } catch (e) {
    runApp(SetupProblemApp(error: e));
    return;
  }
  final services = KitServices(
    kit: kit,
    api: KitApi(resolveApiBase(kit.config)),
    store: SecureKitStore(),
    meetings: MeetHourLauncher(),
  );
  // The server decides the theme and use case: give it a moment before the first frame (the launch screen stays up),
  // so a theme set in the kit's .env does not flash the bundled one. Slower or no answer: start with the bundled kit.
  await services.connect().timeout(const Duration(seconds: 3), onTimeout: () {});
  runApp(KitApp(services: services));
}

/// kit/catalog.json or kit.config.json is missing or broken.
class SetupProblemApp extends StatelessWidget {
  const SetupProblemApp({super.key, required this.error});

  final Object error;

  @override
  Widget build(BuildContext context) => MaterialApp(
        debugShowCheckedModeBanner: false,
        home: Scaffold(
          body: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('This app is not set up yet', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  const Text(
                    'kit/catalog.json and kit.config.json could not be read. The kit generator writes them: in the starter kits '
                    'repository run "node scripts/create-kit.mjs --in-place", then build the app again.',
                    style: TextStyle(fontSize: 16, height: 1.4),
                  ),
                  const SizedBox(height: 12),
                  SelectableText('$error', style: const TextStyle(fontFamily: 'Menlo', fontSize: 12)),
                ],
              ),
            ),
          ),
        ),
      );
}
