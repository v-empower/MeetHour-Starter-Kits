#import "MHKScreenModels.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKJSON.h"
#import "MHKJoinOptions.h"

static NSArray<MHKTile *> *tiles(NSArray *pairs, NSArray *icons, NSString *fallbackIcon, NSDictionary *u, BOOL fill) {
    NSMutableArray *out = [NSMutableArray array];
    [MHKArr(pairs) enumerateObjectsUsingBlock:^(id pair, NSUInteger i, BOOL *stop) {
        NSArray *p = MHKArr(pair);
        NSString *title = MHKStr(p.count > 0 ? p[0] : nil), *text = MHKStr(p.count > 1 ? p[1] : nil);
        NSString *icon = MHKStrOrNil(i < icons.count ? icons[i] : nil) ?: fallbackIcon;
        [out addObject:@{
            @"title": fill ? MHKFill(u, title, nil) : title,
            @"text": fill ? MHKFill(u, text, nil) : text,
            @"icon": icon,
        }];
    }];
    return out;
}

// ---- Home ------------------------------------------------------------------------------------------------------------

@implementation MHKHomeModel
@end

MHKHomeModel *MHKHomeModelMake(MHKKit *kit, NSDictionary *payments) {
    NSDictionary *theme = kit.theme, *u = kit.useCase;
    NSDictionary *texts = MHKDict(theme[@"texts"]);
    NSDictionary *copy = MHKDict(u[@"copy"]);
    MHKHomeModel *m = [MHKHomeModel new];
    m.kicker = [MHKStr(texts[@"title"]) uppercaseString];
    m.title = MHKStr(texts[@"text1"]);
    m.lead = MHKStr(texts[@"text2"]);
    m.cta = MHKFill(u, copy[@"cta"], nil);
    m.ctaTarget = MHKHasBooking(u) ? @"/book" : @"/host";
    m.featuresTitle = MHKStr(texts[@"features_title"]);
    m.featuresText = MHKStr(texts[@"features_text"]);
    m.features = tiles(texts[@"features"], MHKArr(theme[@"featureIcons"]), @"check", u, NO);
    m.howText = MHKStr(u[@"summary"]);
    m.steps = tiles(copy[@"steps"], @[], @"", u, YES);
    m.videoTitle = MHKStr(texts[@"video_title"]);
    m.videoText = MHKStr(texts[@"video_text"]);
    m.videoFeatures = tiles(texts[@"videofeatures"], MHKArr(theme[@"videoFeatureIcons"]), @"video", u, NO);
    m.summary = MHKStr(theme[@"summary"]);
    m.shop = MHKSellsProducts(payments);
    m.credit = MHKIsWhiteLabel(u) ? @"Photo: Unsplash" : @"Video meetings by Meet Hour · Photo: Unsplash";
    NSString *host = MHKStr(u[@"hostLabel"]);
    m.hostLink = [NSString stringWithFormat:@"%@? Open the %@ dashboard", host, host.lowercaseString];
    return m;
}

// ---- Booking ---------------------------------------------------------------------------------------------------------

@implementation MHKBookModel
- (NSString *)nextFor:(NSDictionary *)booking {
    return MHKNeedsPayment(booking) ? @"/pay" : @"/waiting";
}
@end

static NSString *orDefault(id value, NSString *fallback) {
    return MHKStrOrNil(value) ?: fallback;
}

MHKBookModel *MHKBookModelMake(NSDictionary *u) {
    NSDictionary *c = MHKCopy(u, @"book");
    NSString *flow = MHKFlow(u);
    NSString *cta = MHKStr(MHKDict(u[@"copy"])[@"cta"]);
    MHKBookModel *m = [MHKBookModel new];
    m.picker = [flow isEqualToString:@"one_to_one"] ? @"slots"
             : ([flow isEqualToString:@"group"] || [flow isEqualToString:@"webinar"]) ? @"sessions" : @"none";
    m.title = MHKFill(u, [flow isEqualToString:@"queue"] ? cta : orDefault(c[@"title"], cta), nil);
    m.intro = MHKFill(u, c[@"intro"], nil);
    m.pickerTitle = [m.picker isEqualToString:@"slots"] ? MHKFill(u, orDefault(c[@"slots"], @"Choose a time"), nil) : MHKFill(u, MHKNounPlural(u), nil);
    m.noSlots = MHKFill(u, orDefault(c[@"noSlots"], @"No free times on this day. Try another day."), nil);
    m.name = MHKFill(u, orDefault(c[@"name"], @"Your name"), nil);
    m.email = MHKFill(u, orDefault(c[@"email"], @"E-mail"), nil);
    m.notes = MHKStrOrNil(c[@"notes"]) ? MHKFill(u, c[@"notes"], nil) : nil;
    m.submit = MHKFill(u, orDefault(c[@"submit"], cta), nil);
    return m;
}

NSString *MHKSeatsLabel(NSDictionary *u, NSInteger seatsLeft) {
    NSDictionary *c = MHKCopy(u, @"book");
    if (seatsLeft) return MHKFill(u, c[@"seats"] ? MHKStr(c[@"seats"]) : @"{count} seats left", @{@"count": @(seatsLeft)});
    return MHKFill(u, c[@"full"] ? MHKStr(c[@"full"]) : @"Full", nil);
}

// ---- Waiting room ----------------------------------------------------------------------------------------------------

@implementation MHKWaitingModel
@end

MHKWaitingModel *MHKWaitingModelMake(NSDictionary *u, NSDictionary *booking, NSDictionary *session, NSDictionary *payments, NSString *mode) {
    NSDictionary *extra = @{@"time": MHKFormatTime(session[@"startsAt"], nil), @"title": MHKStr(session[@"title"])};
    NSString * (^fill)(id) = ^NSString *(id s) {
        return MHKFill(u, MHKStr(s), extra);
    };
    NSDictionary *w = MHKCopy(u, @"waiting");
    NSDictionary *book = MHKCopy(u, @"book");
    NSDictionary *pay = MHKPayCopy(u);
    NSString *status = MHKStr(booking[@"status"]);
    NSDictionary *price = MHKBookingPrice(booking, payments);
    NSMutableArray *rows = [@[
        @[@"When", MHKFormatTime(session[@"startsAt"], nil)],
        @[@"Length", [NSString stringWithFormat:@"%ld min", (long)MHKNum(session[@"durationMin"], 0)]],
        @[@"Name", MHKStr(booking[@"name"])],
    ] mutableCopy];
    if (MHKIsPaid(booking) || MHKNeedsPayment(booking)) {
        NSString *money = price ? [MHKFormatMoney([price[@"amount"] doubleValue], price[@"currency"], nil) stringByAppendingString:@" · "] : @"";
        [rows addObject:@[pay[@"title"], [money stringByAppendingString:MHKNeedsPayment(booking) ? pay[@"unpaid"] : pay[@"paid"]]]];
    }
    MHKWaitingModel *m = [MHKWaitingModel new];
    m.rows = rows;
    m.live = [MHKStr(session[@"status"]) isEqualToString:@"live"];
    NSMutableArray *tips = [NSMutableArray array];
    for (id tip in MHKArr(w[@"tips"])) if ([tip isKindOfClass:NSString.class]) [tips addObject:tip];
    m.tips = tips;
    m.demoNote = MHKDemoBookedNote(u, mode);

    if (MHKNeedsPayment(booking)) {
        m.title = fill(book[@"done"]);
        m.text = pay[@"required"];
        m.action = @"pay";
        m.button = MHKPayLabel(pay, price, nil);
        m.badge = pay[@"unpaid"];
        m.live = NO;
        m.testNotice = MHKIsTestPayments(payments) ? pay[@"test"] : nil;
        return m;
    }
    if (!MHKIsTrue(u[@"admit"])) {
        m.title = fill(book[@"done"]);
        m.text = fill(book[@"doneText"]);
        m.action = @"open";
        m.button = fill(w[@"checkin"]);
        return m;
    }
    if ([status isEqualToString:@"admitted"] || [status isEqualToString:@"joined"]) {
        BOOL joined = [status isEqualToString:@"joined"];
        m.title = fill(w[@"title"]);
        m.action = @"open";
        m.autoOpen = !joined;
        m.text = joined ? [NSString stringWithFormat:@"You joined this %@ earlier.", MHKNoun(u)] : fill(w[@"admitted"]);
        m.button = joined ? @"Join again" : fill(w[@"admitted"]);
        return m;
    }
    if ([status isEqualToString:@"waiting"]) {
        m.title = fill(w[@"title"]);
        m.text = fill(w[@"text"]);
        m.action = @"wait";
        m.badge = fill(w[@"title"]);
        m.pulse = YES;
        return m;
    }
    m.title = fill(w[@"title"]);
    m.text = fill(book[@"doneText"]);
    m.action = @"checkin";
    m.button = fill(w[@"checkin"]);
    return m;
}

// ---- Payment step ----------------------------------------------------------------------------------------------------

@implementation MHKPayModel
@end

MHKPayModel *MHKPayModelMake(NSDictionary *u, NSDictionary *booking, NSDictionary *payments, NSString *mode) {
    NSDictionary *pay = MHKPayCopy(u);
    NSDictionary *price = MHKBookingPrice(booking, payments);
    BOOL paid = MHKIsPaid(booking) || [MHKStr(booking[@"paymentStatus"]) isEqualToString:@"none"];
    MHKPayModel *m = [MHKPayModel new];
    m.title = pay[@"title"];
    m.amount = price ? MHKFormatMoney([price[@"amount"] doubleValue], price[@"currency"], nil) : nil;
    m.label = MHKStrOrNil(payments[@"label"]);
    m.paid = paid;
    m.status = paid ? pay[@"paid"] : pay[@"unpaid"];
    m.required = pay[@"required"];
    m.button = MHKPayLabel(pay, price, nil);
    m.testNotice = MHKIsTestPayments(payments) ? pay[@"test"] : nil;
    m.redirect = pay[@"redirect"];
    m.back = pay[@"back"];
    m.demoNote = MHKDemoBookedNote(u, mode);
    return m;
}

// ---- Shop ------------------------------------------------------------------------------------------------------------

@implementation MHKShopModel
- (NSString *)orderButtonFor:(NSDictionary *)product quantity:(NSInteger)quantity {
    long total = MHKOrderTotal(MHKNum(product[@"price"], 0), quantity);
    return [NSString stringWithFormat:@"%@ · %@", self.buy, MHKFormatMoney(total, product[@"currency"], nil)];
}
@end

MHKShopModel *MHKShopModelMake(NSDictionary *u, NSDictionary *payments, NSArray<NSDictionary *> *products) {
    NSDictionary *shop = MHKShopCopy(u), *pay = MHKPayCopy(u), *book = MHKCopy(u, @"book");
    MHKShopModel *m = [MHKShopModel new];
    m.title = MHKFill(u, shop[@"title"], nil);
    m.buy = shop[@"buy"];
    m.quantity = shop[@"quantity"];
    m.ordered = shop[@"ordered"];
    m.ordersTitle = shop[@"orders"];
    m.testNotice = MHKIsTestPayments(payments) ? pay[@"test"] : nil;
    m.paid = pay[@"paid"];
    m.unpaid = pay[@"unpaid"];
    m.redirect = pay[@"redirect"];
    m.back = pay[@"back"];
    m.nameLabel = MHKFill(u, orDefault(book[@"name"], @"Your name"), nil);
    m.emailLabel = MHKFill(u, orDefault(book[@"email"], @"E-mail"), nil);
    NSMutableArray *items = [NSMutableArray array];
    for (NSDictionary *p in products) {
        NSString *name = MHKStr(p[@"name"]);
        [items addObject:@{
            @"id": MHKStr(p[@"id"]),
            @"name": name,
            @"description": MHKStr(p[@"description"]),
            @"price": MHKFormatMoney(MHKNum(p[@"price"], 0), p[@"currency"], nil),
            @"buyLabel": [NSString stringWithFormat:@"%@: %@", m.buy, name],
        }];
    }
    m.items = items;
    return m;
}

NSArray<NSDictionary *> *MHKCatalogProducts(NSDictionary *u) {
    NSMutableArray *out = [NSMutableArray array];
    for (NSDictionary *p in MHKArr(u[@"products"])) {
        [out addObject:@{
            @"id": MHKStr(p[@"id"]),
            @"name": MHKStr(p[@"name"]),
            @"description": MHKStr(p[@"description"]),
            @"price": @(MHKNum(p[@"price"], 0)),
            @"currency": MHKStrOrNil(p[@"currency"]) ?: @"USD",
            @"imageUrl": MHKStr(p[@"image"]),
        }];
    }
    return out;
}

// ---- Host dashboard --------------------------------------------------------------------------------------------------

@interface MHKHostModel ()
@property (nonatomic, copy) NSDictionary *useCase;
@property (nonatomic, copy, nullable) NSString *mode;
@end

@implementation MHKHostModel
- (BOOL)showWaiting:(NSInteger)waitingCount {
    return MHKIsTrue(self.useCase[@"admit"]) || waitingCount > 0;
}

- (NSString *)guestLine:(NSDictionary *)b {
    NSDictionary *pay = MHKPayCopy(self.useCase);
    NSString *status = MHKStr(b[@"paymentStatus"]), *name = MHKStr(b[@"name"]);
    if ([status isEqualToString:@"paid"]) return [NSString stringWithFormat:@"%@ (%@)", name, pay[@"paid"]];
    if ([status isEqualToString:@"unpaid"]) return [NSString stringWithFormat:@"%@ (%@)", name, pay[@"unpaid"]];
    return name;
}

- (NSString *)scheduled:(NSDictionary *)session {
    return MHKScheduledLabel(self.useCase, self.mode, session);
}
@end

MHKHostModel *MHKHostModelMake(NSDictionary *u, NSDictionary *payments, NSString *mode) {
    NSDictionary *h = MHKCopy(u, @"host"), *pay = MHKPayCopy(u), *shop = MHKShopCopy(u), *obs = MHKObserverCopy(u);
    NSString *flow = MHKFlow(u);
    MHKHostModel *m = [MHKHostModel new];
    m.useCase = u;
    m.mode = mode;
    m.title = MHKFill(u, h[@"title"], nil);
    m.waitingTitle = MHKFill(u, h[@"waiting"], nil);
    m.upcomingTitle = MHKFill(u, h[@"upcoming"], nil);
    m.admit = MHKFill(u, h[@"admit"], nil);
    m.join = MHKFill(u, h[@"join"], nil);
    m.empty = MHKFill(u, h[@"empty"], nil);
    m.planBadge = MHKPlanBadge(u);
    if (MHKHasObserver(u)) {
        m.observeButton = obs[@"button"];
        m.observeHint = obs[@"hint"];
    }
    if (MHKSellsProducts(payments)) {
        m.orders = @{@"title": shop[@"orders"], @"empty": shop[@"empty"], @"paid": pay[@"paid"], @"unpaid": pay[@"unpaid"]};
    }
    m.canAdd = [flow isEqualToString:@"group"] || [flow isEqualToString:@"webinar"];
    return m;
}

// ---- Meetings --------------------------------------------------------------------------------------------------------

@implementation MHKVisitModel
@end

MHKVisitModel *MHKVisitModelMake(NSDictionary *u, NSDictionary *payments) {
    NSDictionary *v = MHKCopy(u, @"visit");
    MHKVisitModel *m = [MHKVisitModel new];
    m.title = MHKFill(u, v[@"title"], nil);
    m.leave = MHKFill(u, orDefault(v[@"leave"], @"Leave"), nil);
    m.ended = MHKFill(u, v[@"ended"], nil);
    m.shopButton = MHKSellsProducts(payments) ? MHKFill(u, MHKShopCopy(u)[@"title"], nil) : nil;
    return m;
}

@implementation MHKObserveModel
@end

MHKObserveModel *MHKObserveModelMake(NSDictionary *u, NSDictionary *join) {
    NSDictionary *obs = MHKObserverCopy(u);
    MHKObserveModel *m = [MHKObserveModel new];
    m.title = obs[@"title"];
    m.notice = MHKIsTrue(join[@"observerVisible"]) ? obs[@"visible"] : obs[@"hint"];
    m.loading = [obs[@"title"] stringByAppendingString:@"…"];
    m.options = MHKOptionsForJoin(join, nil, nil, @YES);
    return m;
}
