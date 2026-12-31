#import "MHKFeatures.h"
#import "MHKJSON.h"
#import "MHKKit.h"

static NSDictionary *defaults(NSString *section) {
    static NSDictionary *all;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        all = @{
            @"pay": @{
                @"title": @"Payment",
                @"button": @"Pay {amount}",
                @"test": @"Test payment: no money is taken.",
                @"paid": @"Paid",
                @"unpaid": @"Not paid yet",
                @"required": @"Please pay to join.",
                @"redirect": @"Opening the secure payment page…",
                @"back": @"Back from payment? Refresh to see it.",
            },
            @"shop": @{
                @"title": @"Shop",
                @"buy": @"Buy",
                @"quantity": @"Quantity",
                @"ordered": @"Thank you! Your order is paid.",
                @"orders": @"Orders",
                @"empty": @"No orders yet.",
            },
            @"observer": @{
                @"button": @"Observe silently",
                @"title": @"Observing",
                @"hint": @"You watch without being shown.",
                @"visible": @"Demo: the observer is visible to others.",
            },
            @"plan": @{
                @"webinar": @"Needs the Meet Hour Webinar plan in live mode",
                @"developer": @"Needs the Meet Hour Developer plan in live mode",
            },
            @"demo": @{
                @"booked": @"Demo mode: no Meet Hour account is connected, so nothing is scheduled ahead. The video room is created when the first person joins, and lasts 10 minutes. With your Meet Hour account, booking schedules the meeting on Meet Hour right away.",
                @"scheduled": @"Scheduled on Meet Hour",
            },
        };
    });
    return all[section];
}

/// The defaults with every non-empty text of the use case's own copy on top.
static NSDictionary *withDefaults(NSDictionary *u, NSString *section) {
    NSMutableDictionary *out = [defaults(section) mutableCopy];
    [MHKCopy(u, section) enumerateKeysAndObjectsUsingBlock:^(id key, id value, BOOL *stop) {
        if ([value isKindOfClass:NSString.class] &&
            [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length) {
            out[key] = value;
        }
    }];
    return out;
}

NSDictionary *MHKPayCopy(NSDictionary *u) { return withDefaults(u, @"pay"); }
NSDictionary *MHKShopCopy(NSDictionary *u) { return withDefaults(u, @"shop"); }
NSDictionary *MHKObserverCopy(NSDictionary *u) { return withDefaults(u, @"observer"); }
NSDictionary *MHKPlanCopy(NSDictionary *u) { return withDefaults(u, @"plan"); }
NSDictionary *MHKDemoCopy(NSDictionary *u) { return withDefaults(u, @"demo"); }

NSString *MHKDemoBookedNote(NSDictionary *u, NSString *mode) {
    return [mode isEqualToString:@"demo"] ? MHKDemoCopy(u)[@"booked"] : nil;
}

NSString *MHKScheduledLabel(NSDictionary *u, NSString *mode, NSDictionary *session) {
    return [mode isEqualToString:@"live"] && MHKIsTrue(session[@"hasMeeting"]) ? MHKDemoCopy(u)[@"scheduled"] : nil;
}

static BOOL takesPayments(NSString *mode) {
    return [mode isEqualToString:@"booking"] || [mode isEqualToString:@"products"];
}

NSDictionary *MHKResolvePayments(NSDictionary *u, BOOL said, NSDictionary *fromServer) {
    if (said) return [fromServer isKindOfClass:NSDictionary.class] && takesPayments(MHKStr(fromServer[@"mode"])) ? fromServer : nil;
    NSDictionary *p = [u[@"payment"] isKindOfClass:NSDictionary.class] ? u[@"payment"] : nil;
    if (!p || !takesPayments(MHKStr(p[@"mode"]))) return nil;
    return @{
        @"provider": NSNull.null,
        @"mode": p[@"mode"],
        @"price": p[@"price"] ?: NSNull.null,
        @"currency": p[@"currency"] ?: NSNull.null,
        @"label": p[@"label"] ?: NSNull.null,
    };
}

BOOL MHKSellsProducts(NSDictionary *p) { return [MHKStr(p[@"mode"]) isEqualToString:@"products"]; }
BOOL MHKSellsBookings(NSDictionary *p) { return [MHKStr(p[@"mode"]) isEqualToString:@"booking"]; }
BOOL MHKIsTestPayments(NSDictionary *p) { return [MHKStr(p[@"provider"]) isEqualToString:@"test"]; }
BOOL MHKHasObserver(NSDictionary *u) { return MHKIsTrue(u[@"observer"]); }
BOOL MHKIsWhiteLabel(NSDictionary *u) { return MHKIsTrue(u[@"whiteLabel"]); }

NSString *MHKPlanBadge(NSDictionary *u) {
    return [MHKStr(u[@"plan"]) isEqualToString:@"webinar"] ? MHKPlanCopy(u)[@"webinar"] : nil;
}

NSInteger MHKMinorDigits(NSString *currency) {
    static NSSet *zero, *three;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        zero = [NSSet setWithArray:@[@"BIF", @"CLP", @"DJF", @"GNF", @"JPY", @"KMF", @"KRW", @"MGA", @"PYG", @"RWF", @"UGX", @"VND", @"VUV", @"XAF", @"XOF", @"XPF"]];
        three = [NSSet setWithArray:@[@"BHD", @"JOD", @"KWD", @"OMR", @"TND"]];
    });
    NSString *c = [MHKStr(currency) uppercaseString];
    return [zero containsObject:c] ? 0 : [three containsObject:c] ? 3 : 2;
}

NSString *MHKFormatMoney(double amount, NSString *currency, NSLocale *locale) {
    NSString *code = MHKStrOrNil(currency) ? [currency uppercaseString] : @"USD";
    NSInteger digits = MHKMinorDigits(code);
    double value = (isfinite(amount) ? amount : 0) / pow(10, (double)digits);
    NSNumberFormatter *f = [NSNumberFormatter new];
    f.numberStyle = NSNumberFormatterCurrencyStyle;
    f.locale = locale ?: NSLocale.currentLocale;
    f.currencyCode = code;
    f.minimumFractionDigits = digits;
    f.maximumFractionDigits = digits;
    return [f stringFromNumber:@(value)] ?: [NSString stringWithFormat:@"%.*f %@", (int)digits, value, code];
}

BOOL MHKNeedsPayment(NSDictionary *b) { return [MHKStr(b[@"paymentStatus"]) isEqualToString:@"unpaid"]; }
BOOL MHKIsPaid(NSDictionary *b) { return [MHKStr(b[@"paymentStatus"]) isEqualToString:@"paid"]; }

NSDictionary *MHKBookingPrice(NSDictionary *b, NSDictionary *p) {
    if (MHKIsNumber(b[@"amount"]) && [b[@"amount"] doubleValue] > 0) {
        NSString *currency = MHKStrOrNil(b[@"currency"]) ?: MHKStrOrNil(p[@"currency"]) ?: @"USD";
        return @{@"amount": b[@"amount"], @"currency": currency};
    }
    if (MHKIsNumber(p[@"price"]) && [p[@"price"] doubleValue] > 0) {
        return @{@"amount": p[@"price"], @"currency": MHKStrOrNil(p[@"currency"]) ?: @"USD"};
    }
    return nil;
}

NSString *MHKPayLabel(NSDictionary *payCopy, NSDictionary *price, NSLocale *locale) {
    NSString *amount = price ? MHKFormatMoney([price[@"amount"] doubleValue], price[@"currency"], locale) : @"";
    NSString *label = [MHKStr(payCopy[@"button"]) stringByReplacingOccurrencesOfString:@"{amount}" withString:amount];
    NSRange trailing = [label rangeOfString:@"\\s+$" options:NSRegularExpressionSearch];
    return trailing.location == NSNotFound ? label : [label substringToIndex:trailing.location];
}

@implementation MHKOutcome
+ (instancetype)kind:(MHKOutcomeKind)kind url:(NSString *)url value:(NSDictionary *)value {
    MHKOutcome *o = [self new];
    o->_kind = kind;
    o->_url = [url copy];
    o->_value = [value copy] ?: @{};
    return o;
}
@end

static BOOL httpURL(id u) {
    NSString *s = [MHKStr(u) lowercaseString];
    return [s hasPrefix:@"http://"] || [s hasPrefix:@"https://"];
}

MHKOutcome *MHKPayOutcome(NSDictionary *r) {
    NSDictionary *b = MHKDict(r[@"booking"]);
    NSString *status = MHKStr(b[@"paymentStatus"]);
    if ([status isEqualToString:@"paid"] || [status isEqualToString:@"none"]) return [MHKOutcome kind:MHKOutcomePaid url:nil value:b];
    if (httpURL(r[@"checkoutUrl"])) return [MHKOutcome kind:MHKOutcomeCheckout url:r[@"checkoutUrl"] value:b];
    return [MHKOutcome kind:MHKOutcomePending url:nil value:b];
}

MHKOutcome *MHKOrderOutcome(NSDictionary *r) {
    NSDictionary *o = MHKDict(r[@"order"]);
    if ([MHKStr(o[@"status"]) isEqualToString:@"paid"]) return [MHKOutcome kind:MHKOutcomePaid url:nil value:o];
    if (httpURL(r[@"checkoutUrl"])) return [MHKOutcome kind:MHKOutcomeCheckout url:r[@"checkoutUrl"] value:o];
    return [MHKOutcome kind:MHKOutcomePending url:nil value:o];
}

const NSInteger MHKMaxQuantity = 10;

NSInteger MHKClampQuantity(NSInteger quantity) {
    return MAX(1, MIN(MHKMaxQuantity, quantity));
}

long MHKOrderTotal(double price, NSInteger quantity) {
    return (long)floor(price + 0.5) * MHKClampQuantity(quantity);
}

BOOL MHKValidEmail(NSString *email) {
    NSString *e = [MHKStr(email) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    return [e rangeOfString:@"^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" options:NSRegularExpressionSearch].location != NSNotFound;
}

NSString *MHKBuyerProblem(NSString *name, NSString *email) {
    NSString *n = [MHKStr(name) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!n.length) return @"Please enter your name.";
    if (n.length > 60) return @"Please use a shorter name (60 characters at most).";
    if (!MHKValidEmail(email)) return @"Please enter a valid e-mail address.";
    return nil;
}

NSArray<NSDictionary *> *MHKOrdersToRefresh(NSArray<NSDictionary *> *orders) {
    NSMutableArray *out = [NSMutableArray array];
    for (NSDictionary *o in orders) if (![MHKStr(o[@"status"]) isEqualToString:@"paid"]) [out addObject:o];
    return out;
}
