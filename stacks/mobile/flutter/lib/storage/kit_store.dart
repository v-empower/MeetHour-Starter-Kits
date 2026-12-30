// What the app keeps on the phone: each booking's private token (the web kit keeps it in the link and localStorage)
// and the host code. Both are secrets, so they live in the Keychain (iOS) / encrypted storage (Android).
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract class KitStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureKitStore implements KitStore {
  SecureKitStore([FlutterSecureStorage? storage])
      : _storage = storage ??
            const FlutterSecureStorage(
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
            );

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// For tests (and as a fallback when the secure store fails).
class MemoryKitStore implements KitStore {
  MemoryKitStore([Map<String, String>? initial]) : values = {...?initial};

  final Map<String, String> values;

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);
}

/// A booking made on this phone.
class SavedBooking {
  const SavedBooking({required this.id, required this.token, required this.title, required this.startsAt, required this.name});

  final String id;
  final String token;
  final String title;
  final DateTime startsAt;
  final String name;

  Map<String, dynamic> toJson() => {'id': id, 'token': token, 'title': title, 'startsAt': startsAt.toUtc().toIso8601String(), 'name': name};

  static SavedBooking? fromJson(Object? j) {
    if (j is! Map || j['id'] is! String || j['token'] is! String) return null;
    return SavedBooking(
      id: j['id'] as String,
      token: j['token'] as String,
      title: j['title']?.toString() ?? '',
      startsAt: DateTime.tryParse(j['startsAt']?.toString() ?? '')?.toLocal() ?? DateTime.now(),
      name: j['name']?.toString() ?? '',
    );
  }
}

/// Bookings made on this phone, so guests can come back to their waiting room. Tells listeners when the list changes.
class SavedBookings extends ChangeNotifier {
  SavedBookings(this._store);

  static const _key = 'kit-bookings';
  final KitStore _store;

  Future<List<SavedBooking>> all() async {
    try {
      final raw = await _store.read(_key);
      if (raw == null) return [];
      final list = jsonDecode(raw);
      if (list is! List) return [];
      return [for (final j in list) ?SavedBooking.fromJson(j)]..sort((a, b) => a.startsAt.compareTo(b.startsAt));
    } catch (_) {
      return [];
    }
  }

  /// Bookings that are not over yet (kept until three hours after the start, to cover long sessions).
  Future<List<SavedBooking>> upcoming({DateTime? now}) async {
    final cutoff = (now ?? DateTime.now()).subtract(const Duration(hours: 3));
    return [for (final b in await all()) if (b.startsAt.isAfter(cutoff)) b];
  }

  Future<String?> token(String id) async {
    for (final b in await all()) {
      if (b.id == id) return b.token;
    }
    return null;
  }

  Future<void> save(SavedBooking booking) async {
    final cutoff = DateTime.now().subtract(const Duration(days: 30));
    final list = [for (final b in await all()) if (b.id != booking.id && b.startsAt.isAfter(cutoff)) b, booking];
    await _store.write(_key, jsonEncode([for (final b in list) b.toJson()]));
    notifyListeners();
  }

  Future<void> remove(String id) async {
    final list = [for (final b in await all()) if (b.id != id) b];
    await _store.write(_key, jsonEncode([for (final b in list) b.toJson()]));
    notifyListeners();
  }
}

/// The host code (HOST_ACCESS_CODE), kept after signing in.
class HostSession {
  HostSession(this._store);

  static const _key = 'kit-host-code';
  final KitStore _store;

  Future<String?> code() async {
    try {
      return await _store.read(_key);
    } catch (_) {
      return null;
    }
  }

  Future<void> save(String code) => _store.write(_key, code);

  Future<void> clear() => _store.delete(_key);
}
