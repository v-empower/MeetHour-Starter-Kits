// Use case features of kit API 1.1 (contract/kit-api.md "Use case features"): paid bookings, the shop (products and
// orders), the silent observer, white-label and plans. Plain functions, so the screens' decisions are unit-tested.
// Texts come from the catalog (copy.pay, copy.shop, copy.observer, copy.plan, copy.demo); the defaults below only fill
// gaps when the kit server or the bundled catalog is older than 1.1.
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

NSDictionary<NSString *, NSString *> *MHKPayCopy(NSDictionary *useCase);
NSDictionary<NSString *, NSString *> *MHKShopCopy(NSDictionary *useCase);
NSDictionary<NSString *, NSString *> *MHKObserverCopy(NSDictionary *useCase);
NSDictionary<NSString *, NSString *> *MHKPlanCopy(NSDictionary *useCase);
NSDictionary<NSString *, NSString *> *MHKDemoCopy(NSDictionary *useCase);

/// Demo mode has no Meet Hour account: nothing is scheduled ahead, the room is made at the first join (copy.demo.booked).
NSString *_Nullable MHKDemoBookedNote(NSDictionary *useCase, NSString *_Nullable mode);
/// Live mode: a session whose Meet Hour meeting is scheduled says so on the host dashboard (copy.demo.scheduled).
NSString *_Nullable MHKScheduledLabel(NSDictionary *useCase, NSString *_Nullable mode, NSDictionary *session);

/// How this kit takes payments: { provider: "stripe"|"test"|NSNull, mode: "booking"|"products", price, currency, label },
/// or nil when it takes none. `said` = the kit server's /api/kit/config answer has a "payments" field (fromServer may
/// then be nil for "null"); before it answers, or from a 1.0 server, it is worked out from the use case (provider NSNull).
NSDictionary *_Nullable MHKResolvePayments(NSDictionary *useCase, BOOL said, NSDictionary *_Nullable fromServer);
BOOL MHKSellsProducts(NSDictionary *_Nullable payments);
BOOL MHKSellsBookings(NSDictionary *_Nullable payments);
BOOL MHKIsTestPayments(NSDictionary *_Nullable payments);
BOOL MHKHasObserver(NSDictionary *useCase);
BOOL MHKIsWhiteLabel(NSDictionary *useCase);
/// The host dashboard's plan badge: only the Webinar plan is worth pointing out (live mode needs it).
NSString *_Nullable MHKPlanBadge(NSDictionary *useCase);

/// Digits after the decimal point for a currency (Stripe's zero- and three-decimal lists).
NSInteger MHKMinorDigits(NSString *_Nullable currency);
/// 2500, "usd" → "$25.00" (the locale decides the symbol and separators; nil = the device's).
NSString *MHKFormatMoney(double amount, NSString *_Nullable currency, NSLocale *_Nullable locale);

BOOL MHKNeedsPayment(NSDictionary *_Nullable booking);
BOOL MHKIsPaid(NSDictionary *_Nullable booking);
/// What the booking costs: its own amount, else the use case price from the kit server; nil when free.
NSDictionary *_Nullable MHKBookingPrice(NSDictionary *booking, NSDictionary *_Nullable payments);
/// "Pay $25.00" from copy.pay.button ("Pay {amount}").
NSString *MHKPayLabel(NSDictionary *payCopy, NSDictionary *_Nullable price, NSLocale *_Nullable locale);

typedef NS_ENUM(NSInteger, MHKOutcomeKind) { MHKOutcomePaid, MHKOutcomeCheckout, MHKOutcomePending };

@interface MHKOutcome : NSObject
@property (nonatomic, readonly) MHKOutcomeKind kind;
/// Stripe Checkout (kind MHKOutcomeCheckout).
@property (nonatomic, copy, readonly, nullable) NSString *url;
/// The booking or order from the answer.
@property (nonatomic, copy, readonly) NSDictionary *value;
@end

/// POST /bookings/{id}/pay → paid at once (test payments, or already paid), Stripe Checkout to open, or still unpaid.
MHKOutcome *MHKPayOutcome(NSDictionary *answer);
/// POST /orders → paid at once (test payments), Stripe Checkout to open, or unpaid.
MHKOutcome *MHKOrderOutcome(NSDictionary *answer);

extern const NSInteger MHKMaxQuantity;
NSInteger MHKClampQuantity(NSInteger quantity);
long MHKOrderTotal(double price, NSInteger quantity);
BOOL MHKValidEmail(NSString *_Nullable email);
/// The buyer's details as the kit API checks them: nil when fine, else what to fix.
NSString *_Nullable MHKBuyerProblem(NSString *name, NSString *email);
/// The orders that may still change (not paid).
NSArray<NSDictionary *> *MHKOrdersToRefresh(NSArray<NSDictionary *> *orders);

NS_ASSUME_NONNULL_END
