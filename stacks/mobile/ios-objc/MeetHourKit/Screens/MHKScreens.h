// Every screen of the app, by the web kit's page paths: / (home), /book, /waiting/[id], /pay/[id], /visit/[id], /ended,
// /host, /host/session/[id], /host/contacts | recordings | webhooks, and /settings (the kit server address).
#import "MHKScreen.h"

NS_ASSUME_NONNULL_BEGIN

@interface MHKHomeScreen : MHKScreen
@end

@interface MHKBookScreen : MHKScreen
/// Tests: what the kit server would answer.
- (void)showSlots:(NSArray<NSDictionary *> *)slots timezone:(nullable NSString *)timezone;
- (void)showSessions:(NSArray<NSDictionary *> *)sessions;
@end

@interface MHKWaitingScreen : MHKScreen
- (instancetype)initWithState:(MHKAppState *)state bookingId:(NSString *)bookingId token:(nullable NSString *)token;
/// Tests: a booking and its session as GET /bookings/{id} answers.
- (void)showBooking:(NSDictionary *)booking session:(NSDictionary *)session;
@end

@interface MHKPayScreen : MHKScreen
- (instancetype)initWithState:(MHKAppState *)state bookingId:(NSString *)bookingId token:(nullable NSString *)token;
- (void)showBooking:(NSDictionary *)booking session:(NSDictionary *)session;
@end

/// The guest's meeting: POST /bookings/{id}/join, then the Meet Hour SDK full screen.
@interface MHKVisitScreen : MHKScreen
- (instancetype)initWithState:(MHKAppState *)state bookingId:(NSString *)bookingId token:(nullable NSString *)token;
/// Tests: NO keeps the SDK out (the bar only).
@property (nonatomic) BOOL startsSDK;
- (void)showJoin:(NSDictionary *)join;
@end

@interface MHKEndedScreen : MHKScreen
- (instancetype)initWithState:(MHKAppState *)state host:(BOOL)host bookingId:(nullable NSString *)bookingId token:(nullable NSString *)token;
@end

@interface MHKHostScreen : MHKScreen
/// Tests: an overview as GET /host/overview answers.
- (void)showOverview:(NSDictionary *)overview;
@end

/// The host's side of a session: joins as moderator, or (observe) as the silent observer.
@interface MHKHostSessionScreen : MHKScreen
- (instancetype)initWithState:(MHKAppState *)state sessionId:(NSString *)sessionId observe:(BOOL)observe;
@property (nonatomic) BOOL startsSDK;
- (void)showJoin:(NSDictionary *)join;
@end

/// Host dashboard › Contacts, Recordings or Webhooks.
@interface MHKHostListScreen : MHKScreen
- (instancetype)initWithState:(MHKAppState *)state kind:(NSString *)kind;
@end

@interface MHKSettingsScreen : MHKScreen
@end

NS_ASSUME_NONNULL_END
