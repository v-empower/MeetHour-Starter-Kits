// Kit API client (contract/kit-api.md, 1.1). The app talks to the kit's web backend only: guest calls carry the
// booking's private token (X-Booking-Token), order look-ups the order's token (X-Order-Token), host calls the host code
// (X-Host-Code). Every failure becomes an MHKApiError with a code the screens act on: the API's own `error`
// ("not_admitted", "payment_required", "plan_required", "demo_unavailable", "host_auth" ...), or "network" / "timeout"
// when the server could not be reached at all (with the URL that was tried). Answers arrive on the main queue.
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface MHKApiError : NSObject
/// The API's error code, "network" (no answer), "timeout", "bad_response" (not JSON) or "http_<status>".
@property (nonatomic, copy, readonly) NSString *code;
/// HTTP status; 0 when the server was not reached.
@property (nonatomic, readonly) NSInteger status;
/// The full URL that was requested.
@property (nonatomic, copy, readonly) NSString *url;
@property (nonatomic, copy, readonly) NSString *message;
/// The parsed error body (extra fields such as startsAt for "too_early", plan for "plan_required").
@property (nonatomic, copy, readonly) NSDictionary *body;
+ (instancetype)errorWithMessage:(NSString *)message code:(NSString *)code status:(NSInteger)status url:(NSString *)url body:(nullable NSDictionary *)body;
- (BOOL)isUnreachable;
- (BOOL)isDemoUnavailable;
- (BOOL)isHostAuth;
/// 402 payment_required: the booking must be paid before joining.
- (BOOL)isPaymentRequired;
/// 402 plan_required (live mode): the Meet Hour account lacks the plan this use case needs (body.plan).
- (BOOL)isPlanRequired;
@end

/// "Webinar" from "webinar": the plan's name as Meet Hour writes it.
NSString *MHKPlanName(id _Nullable plan);
/// A clear sentence for plan_required, whatever the server put in message.
NSString *MHKPlanRequiredMessage(MHKApiError *error);
/// The text to show for a failed call: plan_required and payment_required get clear sentences.
NSString *MHKErrorMessage(MHKApiError *_Nullable error);

/// No trailing slash, http:// added when no scheme is given.
NSString *MHKNormaliseBase(NSString *_Nullable url);
/// The kit API base URL: explicit setting, else the computer running the simulator / emulator on the web stack's port
/// (kit.config.json "apiPort": Next.js 3000, Laravel 8000 ...): localhost on iOS, 10.0.2.2 on the Android emulator.
NSString *MHKResolveApiBase(NSString *_Nullable explicitURL, NSString *os, NSInteger port);

typedef void (^MHKDone)(NSDictionary *_Nullable json, MHKApiError *_Nullable error);
typedef void (^MHKTransportDone)(NSData *_Nullable data, NSHTTPURLResponse *_Nullable response, NSError *_Nullable error);
/// Sends a request (NSURLSession by default; the tests answer from a table).
typedef void (^MHKTransport)(NSURLRequest *request, MHKTransportDone done);

@interface MHKClient : NSObject
@property (nonatomic, copy, readonly) NSString *baseURL;
@property (nonatomic) NSTimeInterval timeout;

- (instancetype)initWithBaseURL:(NSString *)baseURL;
- (instancetype)initWithBaseURL:(NSString *)baseURL transport:(nullable MHKTransport)transport NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

/// Any route: GET without a body, POST with a JSON body ({} when none). Headers: X-Booking-Token / X-Order-Token / X-Host-Code.
- (void)request:(NSString *)path method:(NSString *)method body:(nullable id)body headers:(nullable NSDictionary<NSString *, NSString *> *)headers done:(MHKDone)done;

// Public endpoints.
- (void)health:(MHKDone)done;
- (void)config:(MHKDone)done;
- (void)slotsForDate:(NSString *)ymd done:(MHKDone)done;
- (void)sessions:(MHKDone)done;
/// { name, email, notes?, startsAt? | sessionId? } → 201 { booking, session, guestToken }
- (void)book:(NSDictionary *)body done:(MHKDone)done;
- (void)booking:(NSString *)bookingId token:(nullable NSString *)token done:(MHKDone)done;
- (void)checkin:(NSString *)bookingId token:(nullable NSString *)token done:(MHKDone)done;
- (void)join:(NSString *)bookingId token:(nullable NSString *)token done:(MHKDone)done;
/// Stripe: { booking, checkoutUrl } (open it in the browser); test payments: { booking } paid at once.
- (void)pay:(NSString *)bookingId token:(nullable NSString *)token returnUrl:(nullable NSString *)returnUrl done:(MHKDone)done;
- (void)products:(MHKDone)done;
/// { productId, quantity?, name, email, returnUrl? } → 201 { order, orderToken, checkoutUrl? }: keep orderToken.
- (void)order:(NSDictionary *)body done:(MHKDone)done;
- (void)getOrder:(NSString *)orderId token:(nullable NSString *)orderToken done:(MHKDone)done;

// Host endpoints (X-Host-Code).
- (void)hostLogin:(NSString *)code done:(MHKDone)done;
- (void)hostLogout:(NSString *)code done:(MHKDone)done;
- (void)hostOverview:(NSString *)code done:(MHKDone)done;
- (void)hostAdmit:(NSString *)code booking:(NSString *)bookingId done:(MHKDone)done;
- (void)hostJoin:(NSString *)code session:(NSString *)sessionId name:(nullable NSString *)name done:(MHKDone)done;
/// Silent observer (use cases with observer: true, else 404): a join with role "observer".
- (void)hostObserve:(NSString *)code session:(NSString *)sessionId name:(nullable NSString *)name done:(MHKDone)done;
/// { title, startsAt, durationMin, capacity } → 201 { session }
- (void)hostCreateSession:(NSString *)code body:(NSDictionary *)body done:(MHKDone)done;
- (void)hostConference:(NSString *)code done:(MHKDone)done;
- (void)hostSaveConference:(NSString *)code body:(NSDictionary *)body done:(MHKDone)done;
- (void)hostResetConference:(NSString *)code done:(MHKDone)done;
- (void)hostWebhookTest:(NSString *)code done:(MHKDone)done;
- (void)hostContacts:(NSString *)code done:(MHKDone)done;
- (void)hostRecordings:(NSString *)code done:(MHKDone)done;
@end

NS_ASSUME_NONNULL_END
