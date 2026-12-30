// Where the kit server is. In order: `--dart-define=KIT_API_URL=...`, kit.config.json `apiUrl`, then the computer
// running the simulator: localhost on the iOS Simulator, 10.0.2.2 (the host's loopback) on the Android emulator, on the
// web stack's port (kit.config.json `apiPort`, written by the kit generator; else Next.js 3000, Laravel 8000). On a
// phone, set apiUrl to your computer's address or your deployed app.
import 'package:flutter/foundation.dart';

import '../kit/kit.dart';

const _dartDefine = String.fromEnvironment('KIT_API_URL');

const webStackPorts = {'nextjs': 3000, 'laravel': 8000};

String resolveApiBase(KitConfig config, {TargetPlatform? platform, String dartDefine = _dartDefine}) {
  final explicit = dartDefine.trim().isNotEmpty ? dartDefine.trim() : config.apiUrl;
  if (explicit != null && explicit.isNotEmpty) return explicit.replaceFirst(RegExp(r'/+$'), '');
  final port = config.apiPort ?? webStackPorts[config.webStack] ?? 3000;
  final host = (platform ?? defaultTargetPlatform) == TargetPlatform.android ? '10.0.2.2' : 'localhost';
  return 'http://$host:$port';
}
