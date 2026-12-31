// The kit this app is: theme and use case from kit.config.json, read from kit/catalog.json (the 22 Meet Hour dashboard
// themes and the use cases with their texts). Both files are written by the kit generator (scripts/create-kit.mjs) and
// bundled into the app. The bundled copy renders the first screen at once; the kit server's GET /api/kit/config
// replaces it when it answers, so the app always follows the backend's theme and use case (KIT_THEME / KIT_USE_CASE).
//
// Themes and use cases stay JSON dictionaries (the catalog's own shape, as in the React Native app's src/kit.ts).
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface MHKKit : NSObject
@property (nonatomic, copy, readonly) NSDictionary *theme;
@property (nonatomic, copy, readonly) NSDictionary *useCase;
@property (nonatomic, copy, readonly) NSString *appName;
+ (instancetype)kitWithTheme:(NSDictionary *)theme useCase:(NSDictionary *)useCase appName:(NSString *)appName;
@end

/// kit/catalog.json from the bundle (nil when it was not bundled).
NSDictionary *_Nullable MHKBundledCatalog(void);
/// kit.config.json from the bundle (@{} when it was not bundled).
NSDictionary *MHKBundledConfig(void);
/// The kit as bundled in the app (before the kit server has answered); nil without a bundled catalog.
MHKKit *_Nullable MHKBundledKit(void);

/// The theme: the customer's own brand ("my-brand" kits, over the corporate theme) or one of the 22 dashboard themes.
NSDictionary *MHKResolveTheme(NSDictionary *catalog, NSDictionary *config);
NSDictionary *MHKResolveUseCase(NSDictionary *catalog, NSDictionary *config, NSDictionary *theme);
NSString *MHKResolveAppName(NSDictionary *config, NSDictionary *theme);
MHKKit *MHKResolveKit(NSDictionary *catalog, NSDictionary *config);

/// The kit as the kit server describes it (GET /api/kit/config), or nil when the answer is not a usable kit.
MHKKit *_Nullable MHKKitFromServer(NSDictionary *_Nullable config);

/// The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
NSDictionary<NSString *, id> *MHKVars(NSDictionary *useCase);
/// fill() bound to a use case: MHKFill(u, @"Book a {noun}", nil) → "Book a visit".
NSString *MHKFill(NSDictionary *useCase, NSString *_Nullable text, NSDictionary<NSString *, id> *_Nullable extra);
/// Where "Book" leads: the booking screen, or the host screen for kits without public booking.
BOOL MHKHasBooking(NSDictionary *useCase);
/// The theme photo: served by the kit's web app (<api>/themes/<key>.jpg), or a full URL from a my-brand kit.
NSString *_Nullable MHKPhotoURL(NSDictionary *theme, NSString *apiBase);

// Use case shortcuts.
NSString *MHKFlow(NSDictionary *useCase);
NSString *MHKNoun(NSDictionary *useCase);
NSString *MHKNounPlural(NSDictionary *useCase);
NSDictionary *MHKCopy(NSDictionary *useCase, NSString *section);

NS_ASSUME_NONNULL_END
