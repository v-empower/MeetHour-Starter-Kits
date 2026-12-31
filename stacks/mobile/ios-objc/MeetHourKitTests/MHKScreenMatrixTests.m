// Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases), one test
// per cell named test_<theme>_x_<use case>: the theme tokens, what each main screen shows (MHKScreenModels: home,
// booking, waiting room, the meeting, the host dashboard, plus the payment step, the shop and the silent observer where
// the use case has them), and the screens themselves rendered in light and dark on an iPhone-sized view: every text
// filled in, nothing cut off at the right edge, the theme's background.
#import <XCTest/XCTest.h>
#import <objc/runtime.h>
#import "MHKAppState.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKJoinOptions.h"
#import "MHKJSON.h"
#import "MHKScreenModels.h"
#import "MHKScreens.h"
#import "MHKTestSupport.h"

@interface MHKScreenMatrixTests : XCTestCase
@end

static NSString *safeName(NSString *s) {
    return [s stringByReplacingOccurrencesOfString:@"-" withString:@"_"];
}

static NSArray *ghostToolbar(void) {
    return @[@"closedcaptions", @"filmstrip", @"fullscreen", @"hangup", @"horizontalstrip", @"stage", @"stageview", @"tileview", @"videoquality"];
}

@implementation MHKScreenMatrixTests

+ (NSArray<NSInvocation *> *)testInvocations {
    NSMutableArray *out = [NSMutableArray arrayWithArray:[super testInvocations]];
    for (NSString *theme in MHKTestThemes()) {
        for (NSString *useCase in MHKTestUseCases()) {
            SEL sel = NSSelectorFromString([NSString stringWithFormat:@"test_%@_x_%@", safeName(theme), safeName(useCase)]);
            if (![self instancesRespondToSelector:sel]) {
                IMP imp = imp_implementationWithBlock(^(MHKScreenMatrixTests *me) {
                    [me checkTheme:theme useCase:useCase];
                });
                class_addMethod(self, sel, imp, "v@:");
            }
            NSInvocation *inv = [NSInvocation invocationWithMethodSignature:[self instanceMethodSignatureForSelector:sel]];
            inv.selector = sel;
            [out addObject:inv];
        }
    }
    return out;
}

- (void)testTheMatrixCoversEveryThemeAndUseCase {
    XCTAssertEqual(MHKTestThemes().count, 23u, @"22 themes + My brand");
    XCTAssertEqual(MHKTestUseCases().count, 18u);
}

#pragma mark - Checks

/// Every text shown is there and filled in: no "{noun}" left, nothing nil.
- (void)expectFilled:(NSArray<NSString *> *)texts where:(NSString *)where {
    for (NSString *text in texts) {
        XCTAssertFalse([text rangeOfString:@"\\{\\w+\\}" options:NSRegularExpressionSearch].location != NSNotFound, @"%@ has an unfilled placeholder: \"%@\"", where, text);
        XCTAssertFalse([text containsString:@"(null)"] || [text containsString:@"undefined"] || [text containsString:@"NaN"], @"%@ shows \"%@\"", where, text);
    }
}

- (void)expectNonEmpty:(NSArray *)values where:(NSString *)where {
    for (id v in values) XCTAssertTrue([v isKindOfClass:NSString.class] && [(NSString *)v length] > 0, @"%@: an empty text", where);
}

- (NSArray<NSString *> *)modelTexts:(id)model {
    NSMutableArray *out = [NSMutableArray array];
    unsigned int count = 0;
    objc_property_t *props = class_copyPropertyList([model class], &count);
    for (unsigned int i = 0; i < count; i++) {
        id value = [model valueForKey:@(property_getName(props[i]))];
        if ([value isKindOfClass:NSString.class]) [out addObject:value];
        else if ([value isKindOfClass:NSArray.class]) {
            for (id item in value) {
                if ([item isKindOfClass:NSString.class]) {
                    [out addObject:item];
                } else if ([item isKindOfClass:NSArray.class]) {
                    for (id x in item) {
                        if ([x isKindOfClass:NSString.class]) [out addObject:x];
                    }
                } else if ([item isKindOfClass:NSDictionary.class]) {
                    for (id x in [item allValues]) {
                        if ([x isKindOfClass:NSString.class]) [out addObject:x];
                    }
                }
            }
        } else if ([value isKindOfClass:NSDictionary.class]) {
            for (id x in [value allValues]) {
                if ([x isKindOfClass:NSString.class]) [out addObject:x];
            }
        }
    }
    free(props);
    return out;
}

/// Loads, renders and lays out a screen in light or dark on an iPhone-sized view.
- (UIView *)render:(MHKScreen *)screen dark:(BOOL)dark show:(void (^)(void))show {
    screen.overrideUserInterfaceStyle = dark ? UIUserInterfaceStyleDark : UIUserInterfaceStyleLight;
    UIView *view = screen.view;
    view.frame = CGRectMake(0, 0, 390, 844);
    if (show) show();
    [screen renderNow];
    [view setNeedsLayout];
    [view layoutIfNeeded];
    return view;
}

- (void)checkScreen:(MHKScreen *)screen dark:(BOOL)dark where:(NSString *)where expect:(NSArray<NSString *> *)expected
             absent:(NSArray<NSString *> *)absent show:(void (^)(void))show {
    UIView *view = [self render:screen dark:dark show:show];
    NSString *label = [NSString stringWithFormat:@"%@ (%@)", where, dark ? @"dark" : @"light"];
    XCTAssertEqual(screen.traitCollection.userInterfaceStyle, dark ? UIUserInterfaceStyleDark : UIUserInterfaceStyleLight, @"%@", label);
    MHKTokens *t = screen.t;
    XCTAssertEqualObjects(view.backgroundColor, [t color:@"bg"], @"%@: the theme's background", label);
    NSArray<NSString *> *texts = MHKTexts(view);
    XCTAssertGreaterThan(texts.count, 0u, @"%@ shows nothing", label);
    [self expectFilled:texts where:label];
    NSString *all = [texts componentsJoinedByString:@"\n"];
    for (NSString *e in expected) XCTAssertTrue([all containsString:e], @"%@ should show \"%@\"; it shows:\n%@", label, e, all);
    for (NSString *a in absent) XCTAssertFalse([all containsString:a], @"%@ should not show \"%@\"", label, a);
    NSArray *cut = MHKOverflow(view);
    XCTAssertEqual(cut.count, 0u, @"%@: cut off at the right edge: %@", label, cut);
}

- (void)checkTheme:(NSString *)themeKey useCase:(NSString *)useCaseKey {
    MHKKit *kit = MHKTestKit(themeKey, useCaseKey);
    NSDictionary *u = kit.useCase;
    XCTAssertEqualObjects(kit.theme[@"key"], themeKey);
    XCTAssertEqualObjects(u[@"key"], useCaseKey);
    if ([themeKey isEqualToString:@"my-brand"]) {
        XCTAssertEqualObjects(kit.appName, MHKTestBrand()[@"name"]);
        XCTAssertEqualObjects(kit.theme[@"colors"][@"primary"], MHKTestBrand()[@"colors"][@"primary"]);
    }
    NSDictionary *payment = [u[@"payment"] isKindOfClass:NSDictionary.class] ? u[@"payment"] : nil;
    BOOL sellsBookings = [payment[@"mode"] isEqualToString:@"booking"];
    BOOL sellsProducts = [payment[@"mode"] isEqualToString:@"products"];
    NSString *flow = MHKFlow(u);
    id serverPayments = MHKTestServerPayments(u);
    NSDictionary *payments = MHKResolvePayments(u, YES, serverPayments == NSNull.null ? nil : serverPayments);

    // Theme tokens, light and dark: every text readable.
    MHKThemeTokens *tk = MHKTokensFor(kit.theme[@"colors"]);
    NSArray *readable = @[@[@"onPrimary", @"primary", @4.5], @[@"text", @"bg", @7], @[@"muted", @"card", @4.5], @[@"link", @"card", @4.5],
                          @[@"bandText", @"bandBg", @4.5], @[@"waitText", @"waitBg", @4.5], @[@"liveText", @"liveBg", @4.5]];
    for (MHKTokens *t in @[tk.light, tk.dark]) {
        for (NSArray *r in readable) {
            double c = MHKContrast([t valueForKey:r[0]], [t valueForKey:r[1]]);
            XCTAssertGreaterThanOrEqual(c, [r[2] doubleValue], @"%@ on %@ in %@", r[0], r[1], t == tk.light ? @"light" : @"dark");
        }
    }

    // Home: theme texts, the use case's call to action, the shop, the credit line.
    MHKHomeModel *home = MHKHomeModelMake(kit, payments);
    [self expectFilled:[self modelTexts:home] where:@"home"];
    [self expectNonEmpty:@[home.kicker, home.title, home.lead, home.cta, home.featuresTitle, home.videoTitle] where:@"home"];
    XCTAssertEqual(home.features.count, [kit.theme[@"texts"][@"features"] count]);
    XCTAssertGreaterThan(home.steps.count, 0u);
    XCTAssertEqualObjects(home.ctaTarget, ([flow isEqualToString:@"queue"] || [u[@"pages"] containsObject:@"book"]) ? @"/book" : @"/host");
    XCTAssertEqual(home.shop, sellsProducts);
    XCTAssertEqual([home.credit containsString:@"Meet Hour"], !MHKIsTrue(u[@"whiteLabel"]));

    // Booking: the picker for the flow, the form, where it goes next.
    MHKBookModel *book = MHKBookModelMake(u);
    NSDictionary *booking = MHKTestBooking(u, nil);
    NSDictionary *session = MHKTestSession(u);
    if ([home.ctaTarget isEqualToString:@"/book"]) {
        [self expectFilled:[self modelTexts:book] where:@"book"];
        [self expectNonEmpty:@[book.title, book.name, book.email, book.submit] where:@"book"];
        XCTAssertEqualObjects(book.picker, [flow isEqualToString:@"one_to_one"] ? @"slots" : [flow isEqualToString:@"queue"] ? @"none" : @"sessions");
        XCTAssertEqualObjects([book nextFor:booking], sellsBookings ? @"/pay" : @"/waiting");
        if ([book.picker isEqualToString:@"sessions"]) XCTAssertFalse([MHKSeatsLabel(u, 3) containsString:@"{"]);
    }

    // Waiting room: pay first for paid bookings, else check in / wait / join by the use case's rules.
    MHKWaitingModel *first = MHKWaitingModelMake(u, booking, session, payments, @"demo");
    [self expectFilled:[self modelTexts:first] where:@"waiting"];
    [self expectNonEmpty:@[first.title, first.text] where:@"waiting"];
    XCTAssertEqualObjects(first.demoNote, MHKDemoCopy(u)[@"booked"], @"demo bookings say nothing is scheduled ahead");
    XCTAssertNil(MHKWaitingModelMake(u, booking, session, payments, @"live").demoNote);
    NSString *price = payment ? MHKFormatMoney([payment[@"price"] doubleValue], payment[@"currency"], nil) : nil;
    if (sellsBookings) {
        XCTAssertEqualObjects(first.action, @"pay");
        XCTAssertEqualObjects(first.button, ([NSString stringWithFormat:@"Pay %@", price]));
        XCTAssertEqualObjects(first.testNotice, MHKPayCopy(u)[@"test"]);
        MHKWaitingModel *paid = MHKWaitingModelMake(u, MHKTestBooking(u, @{@"paymentStatus": @"paid"}), session, payments, nil);
        XCTAssertNotEqualObjects(paid.action, @"pay");
        BOOL saysPaid = NO;
        for (NSArray *row in paid.rows) if ([row[1] hasSuffix:MHKPayCopy(u)[@"paid"]]) saysPaid = YES;
        XCTAssertTrue(saysPaid);
    } else if (MHKIsTrue(u[@"admit"])) {
        XCTAssertEqualObjects(first.action, [flow isEqualToString:@"queue"] ? @"wait" : @"checkin");
        XCTAssertTrue(MHKWaitingModelMake(u, MHKTestBooking(u, @{@"status": @"admitted"}), session, payments, nil).autoOpen);
    } else {
        XCTAssertEqualObjects(first.action, @"open");
        [self expectNonEmpty:@[first.button ?: @""] where:@"waiting button"];
    }

    // Payment step.
    if (sellsBookings) {
        MHKPayModel *pay = MHKPayModelMake(u, booking, payments, @"demo");
        [self expectFilled:[self modelTexts:pay] where:@"pay"];
        XCTAssertEqualObjects(pay.demoNote, MHKDemoCopy(u)[@"booked"]);
        XCTAssertFalse(pay.paid);
        XCTAssertEqualObjects(pay.amount, price);
        XCTAssertEqualObjects(pay.button, ([NSString stringWithFormat:@"Pay %@", pay.amount]));
        XCTAssertEqualObjects(pay.testNotice, MHKPayCopy(u)[@"test"]);
        XCTAssertEqualObjects(MHKPayModelMake(u, MHKTestBooking(u, @{@"paymentStatus": @"paid"}), payments, nil).status, MHKPayCopy(u)[@"paid"]);
    }

    // Shop: every product with its price, the order button with the total.
    NSArray *products = MHKCatalogProducts(u);
    if (sellsProducts) {
        XCTAssertGreaterThan(products.count, 0u);
        MHKShopModel *shop = MHKShopModelMake(u, payments, products);
        [self expectFilled:[self modelTexts:shop] where:@"shop"];
        XCTAssertEqual(shop.items.count, products.count);
        XCTAssertEqualObjects(shop.buy, MHKShopCopy(u)[@"buy"]);
        XCTAssertEqualObjects(shop.items[0][@"price"], MHKFormatMoney([products[0][@"price"] doubleValue], products[0][@"currency"], nil));
        XCTAssertEqualObjects([shop orderButtonFor:products[0] quantity:2],
                              ([NSString stringWithFormat:@"%@ · %@", shop.buy, MHKFormatMoney([products[0][@"price"] doubleValue] * 2, products[0][@"currency"], nil)]));
        XCTAssertEqualObjects(shop.testNotice, MHKPayCopy(u)[@"test"]);
    }

    // The meeting: the shop button for use cases that sell, the SDK options from the join answer.
    MHKVisitModel *visit = MHKVisitModelMake(u, payments);
    [self expectFilled:[self modelTexts:visit] where:@"visit"];
    [self expectNonEmpty:@[visit.title, visit.leave] where:@"visit"];
    XCTAssertEqual(visit.shopButton != nil, sellsProducts);
    NSDictionary *join = MHKTestJoin(u, nil);
    MHKMeetHourOptions *options = MHKOptionsForJoin(join, nil, nil, nil);
    for (NSString *flag in MHKIgnoredFlags()) XCTAssertNil(options.featureFlags[flag]);
    XCTAssertEqualObjects(options.featureFlags[@"welcomepage.enabled"], @NO);
    NSNumber *prejoin = MHKAsBool(MHKDict(MHKDict(u[@"conference"])[@"config"])[@"prejoinPageEnabled"]);
    XCTAssertEqual(options.prejoinPageEnabled, !(prejoin && !prejoin.boolValue));
    XCTAssertEqualObjects(options.featureFlags[@"prejoinpage.enabled"], @(options.prejoinPageEnabled));
    XCTAssertEqualObjects(options.room, @"MHR261231001");
    XCTAssertEqualObjects(options.serverURL, @"https://meethour.io");
    XCTAssertEqualObjects(options.token, @"eyJ.test.sig");
    XCTAssertEqualObjects(options.pcode, @"k3Q9xT2mPa");

    // Host dashboard: plan badge, Observe silently, orders, adding sessions, "Scheduled on Meet Hour" in live mode.
    MHKHostModel *host = MHKHostModelMake(u, payments, @"live");
    [self expectFilled:[self modelTexts:host] where:@"host"];
    XCTAssertEqualObjects([host scheduled:@{@"hasMeeting": @YES}], MHKDemoCopy(u)[@"scheduled"]);
    XCTAssertNil([host scheduled:@{@"hasMeeting": @NO}]);
    XCTAssertNil([MHKHostModelMake(u, payments, @"demo") scheduled:@{@"hasMeeting": @YES}]);
    [self expectNonEmpty:@[host.title, host.upcomingTitle, host.join] where:@"host"];
    XCTAssertEqualObjects(host.planBadge, [u[@"plan"] isEqualToString:@"webinar"] ? MHKPlanCopy(u)[@"webinar"] : nil);
    XCTAssertEqual(host.observeButton != nil, MHKIsTrue(u[@"observer"]));
    XCTAssertEqual(host.orders != nil, sellsProducts);
    XCTAssertEqual(host.canAdd, [flow isEqualToString:@"group"] || [flow isEqualToString:@"webinar"]);
    if (sellsBookings) XCTAssertEqualObjects([host guestLine:booking], ([NSString stringWithFormat:@"Jordan Reyes (%@)", MHKPayCopy(u)[@"unpaid"]]));

    // Silent observer: read-only, muted, and the demo notice.
    NSDictionary *observerJoin = MHKTestJoin(u, @{@"role": @"observer", @"observerVisible": @YES,
                                                  @"conference": @{@"toolbar": ghostToolbar(), @"config": @{}, @"featureFlags": @{@"invite.enabled": @YES}}});
    if (MHKIsTrue(u[@"observer"])) {
        MHKObserveModel *obs = MHKObserveModelMake(u, observerJoin);
        [self expectFilled:[self modelTexts:obs] where:@"observe"];
        XCTAssertEqualObjects(obs.title, MHKObserverCopy(u)[@"title"]);
        XCTAssertEqualObjects(obs.notice, MHKObserverCopy(u)[@"visible"]);
        for (NSString *flag in MHKObserverOffFlags()) XCTAssertEqualObjects(obs.options.featureFlags[flag], @NO);
        XCTAssertEqualObjects(obs.options.audioMuted, @YES);
        XCTAssertEqualObjects(obs.options.videoMuted, @YES);
        XCTAssertTrue(obs.options.disableInviteFunctions);
    }

    // The screens themselves, light and dark, against a stand-in kit server.
    MHKFakeServer *server = [MHKFakeServer new];
    [server answer:@"/api/kit/products" status:200 body:@{@"products": products}];
    [server answer:@"/api/kit/sessions" status:200 body:@{@"sessions": @[session]}];
    [server answer:@"/api/kit/slots" status:200 body:@{@"date": @"2026-12-31", @"timezone": @"UTC", @"slots": @[]}];
    [server answer:@"/api/kit/bookings/b_1" status:200 body:@{@"booking": booking, @"session": session}];
    MHKStore *store = MHKTestStore();
    store.hostCode = @"demo";
    MHKAppState *state = [[MHKAppState alloc] initWithKit:kit config:@{@"apiUrl": @"http://127.0.0.1:9"} store:store transport:server.transport];
    [state applyServerConfig:@{@"mode": @"demo", @"hostCodeHint": @"demo", @"payments": serverPayments}];
    XCTAssertEqualObjects(state.payments, payments);

    NSArray *slots = @[@{@"startsAt": @"2026-12-31T09:00:00Z", @"available": @YES}, @{@"startsAt": @"2026-12-31T09:30:00Z", @"available": @NO},
                       @{@"startsAt": @"2026-12-31T10:00:00Z", @"available": @YES}, @{@"startsAt": @"2026-12-31T10:30:00Z", @"available": @YES}];
    NSDictionary *order = @{@"id": @"o_1", @"productId": @"p_1", @"productName": MHKStr(products.firstObject[@"name"]), @"quantity": @2, @"amount": @6400,
                            @"currency": @"USD", @"buyerName": @"Jordan Reyes", @"buyerEmail": @"jordan@example.com", @"status": @"paid",
                            @"createdAt": @"2026-12-31T09:10:00Z", @"paidAt": @"2026-12-31T09:10:01Z"};
    NSDictionary *waitingBooking = MHKTestBooking(u, @{@"status": @"waiting"});
    NSDictionary *overview = @{
        @"waiting": (MHKIsTrue(u[@"admit"]) ? @[@{@"booking": waitingBooking, @"session": session}] : @[]),
        @"upcoming": @[@{@"session": session, @"bookings": @[booking]}],
        @"events": @[],
        @"orders": sellsProducts ? @[order] : @[],
        @"mode": @"live",
    };

    for (NSNumber *darkFlag in @[@NO, @YES]) {
        BOOL dark = darkFlag.boolValue;
        NSMutableArray *homeExpect = [NSMutableArray arrayWithObjects:home.kicker, home.title, home.cta, home.credit, home.hostLink,
                                      @"Demo mode: sample data and a 10-minute test meeting", nil];
        if (sellsProducts) [homeExpect addObjectsFromArray:@[MHKShopModelMake(u, payments, products).title, MHKStr(products.firstObject[@"name"])]];
        MHKHomeScreen *homeScreen = [[MHKHomeScreen alloc] initWithState:state];
        [self render:homeScreen dark:dark show:nil];
        if (sellsProducts) {
            NSString *product = MHKStr(products.firstObject[@"name"]);
            XCTAssertTrue(MHKWaitUntil(5, ^BOOL { return [[MHKTexts(homeScreen.view) componentsJoinedByString:@"\n"] containsString:product]; }), @"the shop loads its products");
        }
        [self checkScreen:homeScreen dark:dark where:@"home" expect:homeExpect absent:MHKIsTrue(u[@"whiteLabel"]) ? @[@"Video meetings by Meet Hour"] : @[] show:nil];

        if ([home.ctaTarget isEqualToString:@"/book"]) {
            MHKBookScreen *bookScreen = [[MHKBookScreen alloc] initWithState:state];
            NSMutableArray *expect = [NSMutableArray arrayWithObjects:book.submit, book.name, book.email, MHKDemoCopy(u)[@"booked"], nil];
            if (![book.picker isEqualToString:@"none"]) [expect addObject:book.pickerTitle];
            if ([book.picker isEqualToString:@"sessions"]) [expect addObjectsFromArray:@[session[@"title"], MHKSeatsLabel(u, 3)]];
            if ([book.picker isEqualToString:@"slots"]) [expect addObject:MHKFormatClock(@"2026-12-31T09:00:00Z", nil)];
            [self checkScreen:bookScreen dark:dark where:@"book" expect:expect absent:@[] show:^{
                if ([book.picker isEqualToString:@"slots"]) [bookScreen showSlots:slots timezone:@"UTC"];
                if ([book.picker isEqualToString:@"sessions"]) [bookScreen showSessions:@[session]];
            }];
        }

        MHKWaitingScreen *waiting = [[MHKWaitingScreen alloc] initWithState:state bookingId:@"b_1" token:@"tok"];
        NSMutableArray *waitExpect = [NSMutableArray arrayWithObjects:first.title, first.text, session[@"title"], @"Jordan Reyes", nil];
        if (first.button) [waitExpect addObject:first.button];
        if (first.demoNote) [waitExpect addObject:first.demoNote];
        [self checkScreen:waiting dark:dark where:@"waiting" expect:waitExpect absent:@[] show:^{ [waiting showBooking:booking session:session]; }];

        if (sellsBookings) {
            MHKPayScreen *pay = [[MHKPayScreen alloc] initWithState:state bookingId:@"b_1" token:@"tok"];
            [self checkScreen:pay dark:dark where:@"pay" expect:@[[NSString stringWithFormat:@"Pay %@", price], price, MHKPayCopy(u)[@"test"], MHKPayCopy(u)[@"unpaid"]]
                       absent:@[@"Continue"] show:^{ [pay showBooking:booking session:session]; }];
            MHKPayScreen *paidScreen = [[MHKPayScreen alloc] initWithState:state bookingId:@"b_1" token:@"tok"];
            [self checkScreen:paidScreen dark:dark where:@"pay (paid)" expect:@[@"Continue", MHKPayCopy(u)[@"paid"]] absent:@[]
                         show:^{ [paidScreen showBooking:MHKTestBooking(u, @{@"paymentStatus": @"paid"}) session:session]; }];
        }

        MHKHostScreen *hostScreen = [[MHKHostScreen alloc] initWithState:state];
        NSMutableArray *hostExpect = [NSMutableArray arrayWithObjects:host.upcomingTitle, host.join, session[@"title"], MHKDemoCopy(u)[@"scheduled"], nil];
        if (host.planBadge) [hostExpect addObject:host.planBadge];
        if (host.observeButton) [hostExpect addObject:host.observeButton];
        if (host.orders) [hostExpect addObjectsFromArray:@[host.orders[@"title"], MHKStr(products.firstObject[@"name"])]];
        if (MHKIsTrue(u[@"admit"])) [hostExpect addObjectsFromArray:@[host.waitingTitle, host.admit]];
        if (host.canAdd) [hostExpect addObject:[NSString stringWithFormat:@"Add %@", MHKNoun(u)]];
        if (sellsBookings) [hostExpect addObject:[host guestLine:booking]];
        [self checkScreen:hostScreen dark:dark where:@"host" expect:hostExpect absent:@[] show:^{ [hostScreen showOverview:overview]; }];

        MHKVisitScreen *visitScreen = [[MHKVisitScreen alloc] initWithState:state bookingId:@"b_1" token:@"tok"];
        visitScreen.startsSDK = NO;
        NSMutableArray *visitExpect = [NSMutableArray arrayWithObjects:visit.title, visit.leave, nil];
        if (visit.shopButton) [visitExpect addObject:visit.shopButton];
        [self checkScreen:visitScreen dark:dark where:@"meeting" expect:visitExpect absent:@[] show:^{ [visitScreen showJoin:join]; }];

        if (MHKIsTrue(u[@"observer"])) {
            MHKHostSessionScreen *observe = [[MHKHostSessionScreen alloc] initWithState:state sessionId:@"s_1" observe:YES];
            observe.startsSDK = NO;
            [self checkScreen:observe dark:dark where:@"observe" expect:@[MHKObserverCopy(u)[@"title"], MHKObserverCopy(u)[@"visible"], @"Leave"] absent:@[]
                         show:^{ [observe showJoin:observerJoin]; }];
        }
    }
}

@end
