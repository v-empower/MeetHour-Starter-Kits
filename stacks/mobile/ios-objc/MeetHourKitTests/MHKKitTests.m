// The kit itself: theme, use case and app name from kit.config.json and the catalog ("My brand" over the corporate
// theme), the kit server's answer winning over the bundled copy, texts filled in, money, payments and orders logic,
// the Meet Hour SDK options from a join answer, and what the app keeps in the keychain.
#import <XCTest/XCTest.h>
#import "MHKAppState.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKJoinOptions.h"
#import "MHKJSON.h"
#import "MHKScreenModels.h"
#import "MHKTestSupport.h"

@interface MHKKitTests : XCTestCase
@end

@implementation MHKKitTests

#pragma mark - Kit

- (void)testCatalogHas22ThemesAnd18UseCases {
    XCTAssertEqual(MHKTestThemes().count, 23u);
    XCTAssertEqual(MHKTestUseCases().count, 18u);
    XCTAssertEqualObjects(MHKTestUseCases().firstObject, @"telehealth");
}

- (void)testResolvesThemeUseCaseAndName {
    NSDictionary *c = MHKTestCatalog();
    MHKKit *kit = MHKResolveKit(c, @{@"theme": @"yoga", @"useCase": @"classroom"});
    XCTAssertEqualObjects(kit.theme[@"key"], @"yoga");
    XCTAssertEqualObjects(kit.useCase[@"key"], @"classroom");
    XCTAssertEqualObjects(kit.appName, kit.theme[@"name"]);
    XCTAssertEqualObjects(MHKResolveKit(c, @{@"theme": @"nope"}).theme[@"key"], @"clinic", @"unknown themes fall back to clinic");
    XCTAssertEqualObjects(MHKResolveKit(c, @{@"theme": @"education"}).useCase[@"key"], @"classroom", @"the theme's default use case");
    XCTAssertEqualObjects(MHKResolveKit(c, @{@"useCase": @"nope"}).useCase[@"key"], @"telehealth");
    XCTAssertEqualObjects(MHKResolveKit(c, @{@"appName": @"Northside Clinic"}).appName, @"Northside Clinic");
}

- (void)testMyBrandOverTheCorporateTheme {
    MHKKit *kit = MHKTestKit(@"my-brand", @"telehealth");
    NSDictionary *corporate = nil;
    for (NSDictionary *t in MHKTestCatalog()[@"themes"]) if ([t[@"key"] isEqualToString:@"corporate"]) corporate = t;
    XCTAssertEqualObjects(kit.theme[@"key"], @"my-brand");
    XCTAssertEqualObjects(kit.appName, @"Acme Health");
    XCTAssertEqualObjects(kit.theme[@"colors"][@"primary"], @"#1f6feb");
    XCTAssertEqualObjects(kit.theme[@"colors"][@"dark"], corporate[@"colors"][@"dark"], @"colours the brand leaves out come from corporate");
    XCTAssertEqualObjects(kit.theme[@"texts"][@"text1"], corporate[@"texts"][@"text1"]);
    MHKKit *empty = MHKResolveKit(MHKTestCatalog(), @{@"theme": @"my-brand", @"brand": @{@"name": @"", @"colors": @{@"primary": @""}}});
    XCTAssertEqualObjects(empty.theme[@"colors"][@"primary"], corporate[@"colors"][@"primary"], @"empty brand values are ignored");
}

- (void)testTheServerKitWins {
    MHKKit *local = MHKTestKit(@"clinic", @"telehealth");
    MHKKit *server = MHKTestKit(@"music", @"webinar");
    NSDictionary *config = @{@"mode": @"demo", @"appName": @"Music School", @"theme": server.theme, @"useCase": server.useCase,
                             @"hostCodeHint": @"demo", @"payments": NSNull.null};
    MHKKit *fromServer = MHKKitFromServer(config);
    XCTAssertEqualObjects(fromServer.theme[@"key"], @"music");
    XCTAssertEqualObjects(fromServer.appName, @"Music School");
    XCTAssertNil(MHKKitFromServer(@{@"theme": @{@"key": @"x"}}), @"an answer that is not a kit is ignored");
    XCTAssertNil(MHKKitFromServer(nil));

    MHKAppState *state = [[MHKAppState alloc] initWithKit:local config:@{@"apiPort": @3280} store:MHKTestStore() transport:nil];
    XCTAssertEqualObjects(state.source, @"bundled");
    XCTAssertEqualObjects(state.apiBase, @"http://localhost:3280");
    [state applyServerConfig:config];
    XCTAssertEqualObjects(state.source, @"server");
    XCTAssertEqualObjects(state.theme[@"key"], @"music");
    XCTAssertEqualObjects(state.mode, @"demo");
    XCTAssertEqualObjects(state.hostCodeHint, @"demo");
    XCTAssertNil(state.payments, @"payments: null = none");
}

- (void)testRefreshAndSignInAgainstTheKitServer {
    MHKFakeServer *server = [MHKFakeServer new];
    MHKKit *music = MHKTestKit(@"music", @"live-shopping");
    [server answer:@"/api/kit/config" status:200 body:@{@"mode": @"demo", @"theme": music.theme, @"useCase": music.useCase, @"hostCodeHint": @"demo",
                                                        @"payments": @{@"provider": @"test", @"mode": @"products", @"currency": @"USD"}}];
    [server answer:@"/api/kit/host/login" status:200 body:@{@"ok": @YES}];
    MHKStore *store = MHKTestStore();
    MHKAppState *state = [[MHKAppState alloc] initWithKit:MHKTestKit(@"clinic", @"telehealth") config:@{} store:store transport:server.transport];
    __block BOOL refreshed = NO;
    [state refreshServer:^{ refreshed = YES; }];
    XCTAssertTrue(MHKWaitUntil(5, ^BOOL { return refreshed; }));
    XCTAssertEqualObjects(state.server, @"ok");
    XCTAssertEqualObjects(state.useCase[@"key"], @"live-shopping");
    XCTAssertTrue(MHKIsTestPayments(state.payments));
    XCTAssertTrue(MHKSellsProducts(state.payments));

    __block MHKApiError *signInError = nil;
    __block BOOL signedIn = NO;
    [state signIn:@" demo " done:^(MHKApiError *error) {
        signInError = error;
        signedIn = YES;
    }];
    XCTAssertTrue(MHKWaitUntil(5, ^BOOL { return signedIn; }));
    XCTAssertNil(signInError);
    XCTAssertEqualObjects(state.hostCode, @"demo");
    XCTAssertEqualObjects(store.hostCode, @"demo");
    [state signOut];
    XCTAssertNil(state.hostCode);
    XCTAssertNil(store.hostCode);

    [server fail:@"/api/kit/config" code:NSURLErrorCannotConnectToHost];
    refreshed = NO;
    [state refreshServer:^{ refreshed = YES; }];
    XCTAssertTrue(MHKWaitUntil(5, ^BOOL { return refreshed; }));
    XCTAssertEqualObjects(state.server, @"unreachable");
    XCTAssertEqualObjects(state.useCase[@"key"], @"live-shopping", @"the last answer stays while the server is down");
}

- (void)testServerAddressFromSettings {
    MHKStore *store = MHKTestStore();
    MHKAppState *state = [[MHKAppState alloc] initWithKit:MHKTestKit(@"clinic", @"telehealth") config:@{@"apiUrl": @"", @"apiPort": @3280} store:store transport:nil];
    XCTAssertEqualObjects(state.apiBase, @"http://localhost:3280");
    [state setServerAddress:@"192.168.1.20:3280/"];
    XCTAssertEqualObjects(state.apiBase, @"http://192.168.1.20:3280");
    XCTAssertEqualObjects(store.serverAddress, @"192.168.1.20:3280/");
    [state setServerAddress:@""];
    XCTAssertEqualObjects(state.apiBase, @"http://localhost:3280");
    XCTAssertNil(store.serverAddress);
    MHKAppState *configured = [[MHKAppState alloc] initWithKit:MHKTestKit(@"clinic", @"telehealth") config:@{@"apiUrl": @"https://kit.example.com/"} store:store transport:nil];
    XCTAssertEqualObjects(configured.apiBase, @"https://kit.example.com");
}

- (void)testFill {
    XCTAssertEqualObjects(MHKFillWith(@"book a {noun} with the {host}", (@{@"noun": @"visit", @"host": @"doctor"})), @"Book a visit with the doctor");
    XCTAssertEqualObjects(MHKFillWith(@"{count} seats left", @{@"count": @3}), @"3 seats left");
    XCTAssertEqualObjects(MHKFillWith(@"{unknown} stays", @{}), @"{unknown} stays");
    XCTAssertEqualObjects(MHKFillWith(nil, @{}), @"");
    NSDictionary *u = MHKTestCatalog()[@"useCases"][@"classroom"];
    XCTAssertFalse([MHKFill(u, MHKCopy(u, @"host")[@"title"], nil) containsString:@"{"]);
    XCTAssertTrue(MHKHasBooking(u));
    XCTAssertTrue(MHKHasBooking(MHKTestCatalog()[@"useCases"][@"support"]), @"queues book from the app");
}

- (void)testTimes {
    NSTimeZone *utc = [NSTimeZone timeZoneWithName:@"UTC"];
    XCTAssertEqualObjects(MHKFormatTime(@"2026-12-30T10:00:00Z", utc), @"Wed 30 Dec, 10:00");
    XCTAssertEqualObjects(MHKFormatTime(@"2026-12-30T10:00:00.000Z", utc), @"Wed 30 Dec, 10:00");
    XCTAssertEqualObjects(MHKFormatClock(@"2026-12-30T10:30:00Z", utc), @"10:30");
    XCTAssertEqualObjects(MHKFormatTime(@"nope", utc), @"");
    XCTAssertEqualObjects(MHKISOString(MHKParseISO(@"2026-12-30T10:00:00Z")), @"2026-12-30T10:00:00.000Z");
    NSDate *saturday = MHKParseISO(@"2027-01-02T12:00:00Z");
    NSArray *days = MHKNextWeekdays(5, saturday);
    XCTAssertEqual(days.count, 5u);
    for (NSDate *d in days) {
        NSInteger wd = [NSCalendar.currentCalendar component:NSCalendarUnitWeekday fromDate:d];
        XCTAssertTrue(wd != 1 && wd != 7);
    }
    XCTAssertEqual(MHKNextDays(14, NSDate.date).count, 14u);
    XCTAssertEqual(MHKYMD(NSDate.date).length, 10u);
}

- (void)testPhotoURL {
    XCTAssertEqualObjects(MHKPhotoURL(@{@"photo": @"themes/clinic.jpg"}, @"http://localhost:3280/"), @"http://localhost:3280/themes/clinic.jpg");
    XCTAssertEqualObjects(MHKPhotoURL(@{@"photo": @"/themes/clinic.jpg"}, @"http://localhost:3280"), @"http://localhost:3280/themes/clinic.jpg");
    XCTAssertEqualObjects(MHKPhotoURL(@{@"photo": @"https://cdn.example.com/a.jpg"}, @"http://x"), @"https://cdn.example.com/a.jpg");
    XCTAssertNil(MHKPhotoURL(@{}, @"http://x"));
}

#pragma mark - Payments and orders

- (void)testMoney {
    NSLocale *us = [NSLocale localeWithLocaleIdentifier:@"en_US"];
    XCTAssertEqualObjects(MHKFormatMoney(2500, @"usd", us), @"$25.00");
    XCTAssertEqualObjects(MHKFormatMoney(1500, @"JPY", us), @"¥1,500");
    XCTAssertEqual(MHKMinorDigits(@"KWD"), 3);
    XCTAssertEqual(MHKMinorDigits(nil), 2);
    XCTAssertEqualObjects(MHKPayLabel(@{@"button": @"Pay {amount}"}, @{@"amount": @4900, @"currency": @"USD"}, us), @"Pay $49.00");
    XCTAssertEqualObjects(MHKPayLabel(@{@"button": @"Pay {amount}"}, nil, us), @"Pay");
}

- (void)testPaymentsFromTheServerOrTheUseCase {
    NSDictionary *paid = MHKTestCatalog()[@"useCases"][@"paid-sessions"];
    NSDictionary *fromUseCase = MHKResolvePayments(paid, NO, nil);
    XCTAssertEqualObjects(fromUseCase[@"mode"], @"booking");
    XCTAssertEqualObjects(fromUseCase[@"provider"], NSNull.null);
    XCTAssertFalse(MHKIsTestPayments(fromUseCase));
    XCTAssertTrue(MHKSellsBookings(fromUseCase));
    NSDictionary *test = MHKResolvePayments(paid, YES, @{@"provider": @"test", @"mode": @"booking", @"price": @2500, @"currency": @"USD"});
    XCTAssertTrue(MHKIsTestPayments(test));
    XCTAssertNil(MHKResolvePayments(paid, YES, nil), @"the server says null: no payments");
    XCTAssertNil(MHKResolvePayments(MHKTestCatalog()[@"useCases"][@"telehealth"], NO, nil));
}

- (void)testBookingPrice {
    NSDictionary *p = @{@"mode": @"booking", @"price": @2500, @"currency": @"EUR"};
    XCTAssertEqualObjects(MHKBookingPrice(@{@"amount": @4900, @"currency": @"USD"}, p), (@{@"amount": @4900, @"currency": @"USD"}));
    XCTAssertEqualObjects(MHKBookingPrice(@{@"amount": @4900}, p)[@"currency"], @"EUR");
    XCTAssertEqualObjects(MHKBookingPrice(@{}, p), (@{@"amount": @2500, @"currency": @"EUR"}));
    XCTAssertNil(MHKBookingPrice(@{}, nil));
    XCTAssertTrue(MHKNeedsPayment(@{@"paymentStatus": @"unpaid"}));
    XCTAssertTrue(MHKIsPaid(@{@"paymentStatus": @"paid"}));
    XCTAssertFalse(MHKNeedsPayment(@{@"paymentStatus": @"none"}));
}

- (void)testPayAndOrderOutcomes {
    XCTAssertEqual(MHKPayOutcome(@{@"booking": @{@"paymentStatus": @"paid"}}).kind, MHKOutcomePaid);
    XCTAssertEqual(MHKPayOutcome(@{@"booking": @{@"paymentStatus": @"none"}}).kind, MHKOutcomePaid);
    MHKOutcome *checkout = MHKPayOutcome(@{@"booking": @{@"paymentStatus": @"unpaid"}, @"checkoutUrl": @"https://checkout.stripe.com/c/1"});
    XCTAssertEqual(checkout.kind, MHKOutcomeCheckout);
    XCTAssertEqualObjects(checkout.url, @"https://checkout.stripe.com/c/1");
    XCTAssertEqual(MHKPayOutcome(@{@"booking": @{@"paymentStatus": @"unpaid"}, @"checkoutUrl": @"javascript:alert(1)"}).kind, MHKOutcomePending);
    XCTAssertEqual(MHKOrderOutcome(@{@"order": @{@"status": @"paid"}}).kind, MHKOutcomePaid);
    XCTAssertEqual(MHKOrderOutcome(@{@"order": @{@"status": @"unpaid"}, @"checkoutUrl": @"https://checkout.stripe.com/c/2"}).kind, MHKOutcomeCheckout);
    XCTAssertEqual(MHKOrderOutcome(@{@"order": @{@"status": @"unpaid"}}).kind, MHKOutcomePending);
}

- (void)testShopRules {
    XCTAssertEqual(MHKClampQuantity(0), 1);
    XCTAssertEqual(MHKClampQuantity(99), 10);
    XCTAssertEqual(MHKOrderTotal(3200, 2), 6400);
    XCTAssertEqual(MHKOrderTotal(3200, 50), 32000);
    XCTAssertEqualObjects(MHKBuyerProblem(@" ", @"a@b.co"), @"Please enter your name.");
    XCTAssertEqualObjects(MHKBuyerProblem([@"" stringByPaddingToLength:61 withString:@"x" startingAtIndex:0], @"a@b.co"), @"Please use a shorter name (60 characters at most).");
    XCTAssertEqualObjects(MHKBuyerProblem(@"Jordan", @"nope"), @"Please enter a valid e-mail address.");
    XCTAssertNil(MHKBuyerProblem(@"Jordan", @" jordan@example.com "));
    NSArray *orders = @[@{@"id": @"o1", @"status": @"paid"}, @{@"id": @"o2", @"status": @"unpaid"}];
    XCTAssertEqualObjects(MHKOrdersToRefresh(orders), @[orders[1]]);
}

- (void)testPlansWhiteLabelObserverAndDemoTexts {
    NSDictionary *ucs = MHKTestCatalog()[@"useCases"];
    XCTAssertNotNil(MHKPlanBadge(ucs[@"webinar"]));
    XCTAssertNil(MHKPlanBadge(ucs[@"telehealth"]), @"only the Webinar plan gets a badge");
    XCTAssertTrue(MHKIsWhiteLabel(ucs[@"white-label"]));
    XCTAssertTrue(MHKHasObserver(ucs[@"quality-review"]));
    XCTAssertFalse(MHKHasObserver(ucs[@"telehealth"]));
    XCTAssertNotNil(MHKDemoBookedNote(ucs[@"telehealth"], @"demo"));
    XCTAssertNil(MHKDemoBookedNote(ucs[@"telehealth"], @"live"));
    XCTAssertEqualObjects(MHKScheduledLabel(ucs[@"telehealth"], @"live", @{@"hasMeeting": @YES}), @"Scheduled on Meet Hour");
    XCTAssertNil(MHKScheduledLabel(ucs[@"telehealth"], @"demo", @{@"hasMeeting": @YES}));
    XCTAssertEqualObjects(MHKPayCopy(@{@"copy": @{@"pay": @{@"title": @"  "}}})[@"title"], @"Payment", @"blank texts fall back to the defaults");
}

#pragma mark - Meet Hour SDK options

- (void)testJoinOptions {
    NSDictionary *join = @{
        @"domain": @"https://meethour.io/", @"meetingId": @"MHR261231001", @"jwt": @"eyJ", @"passcode": @"k3Q9", @"displayName": @"Jordan",
        @"role": @"guest", @"demo": @YES, @"expiresAt": @"2026-12-31T10:10:00Z",
        @"conference": @{
            @"toolbar": @[@"microphone", @"camera", @"tileview", @"hangup"],
            @"config": @{@"prejoinPageEnabled": @"false"},
            @"featureFlags": @{@"recording.enabled": @"true", @"chat.enabled": @YES, @"raise-hand.enabled": @NO, @"close-captions.enabled": @YES,
                               @"something.else": @YES, @"invite.enabled": @0},
        },
    };
    MHKMeetHourOptions *o = MHKOptionsForJoin(join, @"jordan@example.com", nil, nil);
    XCTAssertEqualObjects(o.room, @"MHR261231001");
    XCTAssertEqualObjects(o.serverURL, @"https://meethour.io");
    XCTAssertEqualObjects(o.token, @"eyJ");
    XCTAssertEqualObjects(o.pcode, @"k3Q9");
    XCTAssertEqualObjects(o.displayName, @"Jordan");
    XCTAssertEqualObjects(o.email, @"jordan@example.com");
    XCTAssertFalse(o.prejoinPageEnabled);
    XCTAssertEqualObjects(o.featureFlags[@"prejoinpage.enabled"], @NO);
    XCTAssertEqualObjects(o.featureFlags[@"welcomepage.enabled"], @NO);
    XCTAssertEqualObjects(o.featureFlags[@"recording.enabled"], @YES);
    XCTAssertEqualObjects(o.featureFlags[@"invite.enabled"], @NO);
    XCTAssertEqualObjects(o.featureFlags[@"tile-view.enabled"], @YES, @"filled in from the toolbar");
    XCTAssertEqualObjects(o.featureFlags[@"live-streaming.enabled"], @NO);
    XCTAssertEqualObjects(o.featureFlags[@"toolbox.enabled"], @YES);
    for (NSString *flag in MHKIgnoredFlags()) XCTAssertNil(o.featureFlags[flag], @"%@ is never sent", flag);
    XCTAssertNil(o.featureFlags[@"something.else"], @"only flags the SDK acts on");
    for (NSString *flag in o.featureFlags) XCTAssertTrue([MHKKnownFlags() containsObject:flag]);
    XCTAssertTrue(o.disableInviteFunctions);
    XCTAssertNil(o.audioMuted);
    XCTAssertNotNil(MHKDemoEndsAt(join));
    XCTAssertNil(MHKDemoEndsAt(@{@"demo": @NO, @"expiresAt": @"2026-12-31T10:10:00Z"}));

    NSDictionary *invite = @{@"domain": @"meethour.io", @"conference": @{@"toolbar": @[@"invite"]}};
    XCTAssertFalse(MHKOptionsForJoin(invite, nil, nil, nil).disableInviteFunctions, @"the host's toolbar choice turns invites on");
    XCTAssertTrue(MHKOptionsForJoin(@{}, nil, nil, nil).prejoinPageEnabled, @"pre-join is on unless the config turns it off");
    XCTAssertEqualObjects(MHKServerURL(nil), @"https://meethour.io");
    XCTAssertEqualObjects(MHKServerURL(@" HTTP://meet.example.com// "), @"https://meet.example.com");
}

- (void)testObserverOptions {
    NSDictionary *join = @{@"role": @"observer", @"observerVisible": @YES, @"domain": @"meethour.io",
                           @"conference": @{@"toolbar": @[@"hangup", @"tileview"], @"featureFlags": @{@"invite.enabled": @YES, @"recording.enabled": @YES}}};
    MHKMeetHourOptions *o = MHKOptionsForJoin(join, nil, nil, nil);
    for (NSString *flag in MHKObserverOffFlags()) XCTAssertEqualObjects(o.featureFlags[flag], @NO, @"%@", flag);
    XCTAssertEqualObjects(o.audioMuted, @YES);
    XCTAssertEqualObjects(o.videoMuted, @YES);
    XCTAssertTrue(o.disableInviteFunctions);
    NSDictionary *u = MHKTestCatalog()[@"useCases"][@"quality-review"];
    MHKObserveModel *m = MHKObserveModelMake(u, join);
    XCTAssertEqualObjects(m.notice, MHKObserverCopy(u)[@"visible"]);
    XCTAssertEqualObjects(MHKObserveModelMake(u, @{@"role": @"observer"}).notice, MHKObserverCopy(u)[@"hint"]);
}

#pragma mark - Keychain store

- (void)testStoreKeepsTokensAndRecentLists {
    MHKStore *store = MHKTestStore();
    XCTAssertNil(store.hostCode);
    store.hostCode = @"demo";
    XCTAssertEqualObjects(store.hostCode, @"demo");
    for (int i = 0; i < 7; i++) {
        NSString *bid = [NSString stringWithFormat:@"b_%d", i];
        [store saveBooking:@{@"id": bid, @"title": @"Visit", @"startsAt": @"2026-12-31T10:00:00Z", @"durationMin": @30} token:[@"tok-" stringByAppendingString:bid]];
    }
    XCTAssertEqual(store.bookings.count, 5u, @"the last 5 only");
    XCTAssertEqualObjects(store.bookings.firstObject[@"id"], @"b_6", @"newest first");
    XCTAssertEqualObjects([store bookingToken:@"b_6"], @"tok-b_6");
    XCTAssertNil([store bookingToken:@"b_0"], @"dropped bookings lose their token");
    [store forgetBooking:@"b_6"];
    XCTAssertNil([store bookingToken:@"b_6"]);
    XCTAssertEqual(store.bookings.count, 4u);

    [store saveOrder:@{@"id": @"o/1", @"status": @"unpaid", @"productName": @"Apron"} token:@"otok"];
    XCTAssertEqualObjects([store orderToken:@"o/1"], @"otok");
    [store updateOrder:@"o/1" status:@"paid"];
    XCTAssertEqualObjects(store.orders.firstObject[@"status"], @"paid");
    [store forgetOrder:@"o/1"];
    XCTAssertEqual(store.orders.count, 0u);
    [store clear];
    XCTAssertNil(store.hostCode);
    XCTAssertEqual(store.bookings.count, 0u);
}

@end
