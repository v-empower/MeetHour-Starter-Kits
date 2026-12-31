// App-wide state: the kit (theme, use case, name), the kit API client, what the kit server said about itself
// (GET /api/kit/config) and the host's sign-in. Screens listen for MHKStateDidChangeNotification and render again.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// bundled in the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
#import <UIKit/UIKit.h>
#import "MHKClient.h"
#import "MHKKit.h"
#import "MHKStore.h"
#import "MHKTheme.h"

NS_ASSUME_NONNULL_BEGIN

extern NSNotificationName const MHKStateDidChangeNotification;

@interface MHKAppState : NSObject
+ (instancetype)shared;
/// A state for a kit (tests): no server call until refreshServer.
- (instancetype)initWithKit:(MHKKit *)kit config:(NSDictionary *)config store:(MHKStore *)store transport:(nullable MHKTransport)transport NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

@property (nonatomic, strong, readonly) MHKKit *kit;
@property (nonatomic, copy, readonly) NSDictionary *theme;
@property (nonatomic, copy, readonly) NSDictionary *useCase;
@property (nonatomic, copy, readonly) NSString *appName;
@property (nonatomic, strong, readonly) MHKThemeTokens *tokens;

@property (nonatomic, strong, readonly) MHKClient *client;
@property (nonatomic, copy, readonly) NSString *apiBase;
/// The address from kit.config.json / apiPort, before any Settings override.
@property (nonatomic, copy, readonly) NSString *defaultApiBase;
@property (nonatomic, strong, readonly) MHKStore *store;

/// @"server" once the kit server answered with a usable kit, else @"bundled".
@property (nonatomic, copy, readonly) NSString *source;
/// @"demo" / @"live" once the server answered, else nil.
@property (nonatomic, copy, readonly, nullable) NSString *mode;
@property (nonatomic, copy, readonly, nullable) NSString *hostCodeHint;
/// @"loading", @"ok", @"unreachable" (no answer) or @"error" (an answer that is not a kit).
@property (nonatomic, copy, readonly) NSString *server;
@property (nonatomic, strong, readonly, nullable) MHKApiError *serverError;
/// How this kit takes payments (see MHKResolvePayments), nil when it takes none.
@property (nonatomic, copy, readonly, nullable) NSDictionary *payments;

/// The signed-in host code (keychain), nil when signed out.
@property (nonatomic, copy, readonly, nullable) NSString *hostCode;

/// Tokens for a trait collection (light or dark).
- (MHKTokens *)tokensFor:(UITraitCollection *)traits;
/// fill() for the current use case.
- (NSString *)fill:(nullable NSString *)text;
- (NSString *)fill:(nullable NSString *)text extra:(nullable NSDictionary *)extra;

/// Asks the kit server for its mode, theme, use case and app name (GET /api/kit/config).
- (void)refreshServer:(nullable void (^)(void))done;
/// Checks the code with POST /host/login, then keeps it in the keychain.
- (void)signIn:(NSString *)code done:(void (^)(MHKApiError *_Nullable error))done;
- (void)signOut;
/// A new kit server address from Settings (nil or empty: back to kit.config.json), then asks the server again.
- (void)setServerAddress:(nullable NSString *)address;

/// Tests: what the server would have said.
- (void)applyServerConfig:(NSDictionary *)config;
@end

NS_ASSUME_NONNULL_END
