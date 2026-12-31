// The kit API client (contract/kit-api.md 1.1): every endpoint's method, path, headers and body, and every kind of
// failure (no server, time-out, not JSON, the API's own errors: 401 host_auth, 402 payment_required / plan_required,
// 409 not_admitted / too_early / full, 404), plus payments, orders and the silent observer.
#import <XCTest/XCTest.h>
#import "MHKClient.h"
#import "MHKTestSupport.h"

@interface MHKClientTests : XCTestCase
@end

@implementation MHKClientTests {
    MHKFakeServer *_server;
    MHKClient *_api;
}

- (void)setUp {
    _server = [MHKFakeServer new];
    _api = [[MHKClient alloc] initWithBaseURL:@"http://localhost:3280/" transport:_server.transport];
}

- (NSURLRequest *)last {
    return _server.requests.lastObject;
}

- (void)expectLast:(NSString *)method path:(NSString *)path {
    XCTAssertEqualObjects(self.last.HTTPMethod, method);
    XCTAssertEqualObjects(self.last.URL.absoluteString, [@"http://localhost:3280" stringByAppendingString:path]);
    XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"Accept"], @"application/json");
    if ([method isEqualToString:@"POST"]) {
        XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"Content-Type"], @"application/json");
        XCTAssertNotNil([_server jsonBodyOf:self.last], @"POST bodies are JSON ({} when empty)");
    } else {
        XCTAssertNil(self.last.HTTPBody);
    }
}

#pragma mark - Base URL

- (void)testBaseURL {
    XCTAssertEqualObjects(MHKResolveApiBase(@"http://192.168.1.20:3000/", @"ios", 0), @"http://192.168.1.20:3000");
    XCTAssertEqualObjects(MHKResolveApiBase(@"kit.example.com", @"android", 0), @"http://kit.example.com");
    XCTAssertEqualObjects(MHKResolveApiBase(@"", @"ios", 0), @"http://localhost:3000");
    XCTAssertEqualObjects(MHKResolveApiBase(nil, @"android", 0), @"http://10.0.2.2:3000");
    XCTAssertEqualObjects(MHKResolveApiBase(@"  ", @"ios", 3280), @"http://localhost:3280");
    XCTAssertEqualObjects(MHKResolveApiBase(nil, @"android", 8080), @"http://10.0.2.2:8080");
    XCTAssertEqualObjects(MHKResolveApiBase(@"http://192.168.1.20:5000", @"android", 8080), @"http://192.168.1.20:5000");
    XCTAssertEqualObjects(MHKNormaliseBase(@"https://kit.example.com///"), @"https://kit.example.com");
    XCTAssertEqualObjects(MHKNormaliseBase(@"HTTPS://Kit.example.com"), @"HTTPS://Kit.example.com");
    XCTAssertEqualObjects(_api.baseURL, @"http://localhost:3280");
}

#pragma mark - Public endpoints

- (void)testHealthAndConfig {
    [_server answer:@"/api/kit/health" status:200 body:@{@"ok": @YES, @"mode": @"demo", @"theme": @"clinic", @"useCase": @"telehealth", @"version": @"1.1"}];
    [_server answer:@"/api/kit/config" status:200 body:@{@"mode": @"demo", @"appName": @"Clinic", @"hostCodeHint": @"demo", @"payments": NSNull.null}];
    MHKResult *health = MHKAwait(^(MHKDone done) { [self->_api health:done]; });
    XCTAssertEqualObjects(health.json[@"mode"], @"demo");
    [self expectLast:@"GET" path:@"/api/kit/health"];
    MHKResult *config = MHKAwait(^(MHKDone done) { [self->_api config:done]; });
    XCTAssertEqualObjects(config.json[@"hostCodeHint"], @"demo");
    XCTAssertEqualObjects(config.json[@"payments"], NSNull.null);
    [self expectLast:@"GET" path:@"/api/kit/config"];
}

- (void)testSlotsAndSessions {
    [_server answer:@"/api/kit/slots" status:200 body:@{@"date": @"2026-12-31", @"timezone": @"UTC", @"slots": @[@{@"startsAt": @"2026-12-31T09:00:00Z", @"available": @YES}]}];
    [_server answer:@"/api/kit/sessions" status:200 body:@{@"sessions": @[@{@"id": @"s_1", @"seatsLeft": @3}]}];
    MHKResult *slots = MHKAwait(^(MHKDone done) { [self->_api slotsForDate:@"2026-12-31" done:done]; });
    XCTAssertEqual([slots.json[@"slots"] count], 1u);
    [self expectLast:@"GET" path:@"/api/kit/slots?date=2026-12-31"];
    MHKResult *sessions = MHKAwait(^(MHKDone done) { [self->_api sessions:done]; });
    XCTAssertEqualObjects(sessions.json[@"sessions"][0][@"id"], @"s_1");
    [self expectLast:@"GET" path:@"/api/kit/sessions"];
}

- (void)testBookingSendsTheGuestTokenAndJSON {
    [_server answer:@"/api/kit/bookings" status:201 body:@{@"booking": @{@"id": @"b_1"}, @"session": @{@"id": @"s_1"}, @"guestToken": @"tok"}];
    [_server answer:@"/api/kit/bookings/b_1" status:200 body:@{@"booking": @{@"id": @"b_1", @"status": @"booked"}, @"session": @{@"id": @"s_1"}}];
    [_server answer:@"/api/kit/bookings/b_1/checkin" status:200 body:@{@"booking": @{@"id": @"b_1", @"status": @"waiting"}}];
    NSDictionary *body = @{@"name": @"Jordan Reyes", @"email": @"jordan@example.com", @"startsAt": @"2026-12-30T10:00:00.000Z"};
    MHKResult *booked = MHKAwait(^(MHKDone done) { [self->_api book:body done:done]; });
    XCTAssertEqualObjects(booked.json[@"guestToken"], @"tok");
    [self expectLast:@"POST" path:@"/api/kit/bookings"];
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], body);
    XCTAssertNil([self.last valueForHTTPHeaderField:@"X-Booking-Token"]);

    MHKAwait(^(MHKDone done) { [self->_api booking:@"b_1" token:@"tok" done:done]; });
    [self expectLast:@"GET" path:@"/api/kit/bookings/b_1"];
    XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"X-Booking-Token"], @"tok");
    XCTAssertNil([self.last valueForHTTPHeaderField:@"X-Host-Code"]);

    MHKResult *checkin = MHKAwait(^(MHKDone done) { [self->_api checkin:@"b_1" token:@"tok" done:done]; });
    XCTAssertEqualObjects(checkin.json[@"booking"][@"status"], @"waiting");
    [self expectLast:@"POST" path:@"/api/kit/bookings/b_1/checkin"];
    XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"X-Booking-Token"], @"tok");
}

- (void)testIdsArePercentEncoded {
    MHKAwait(^(MHKDone done) { [self->_api booking:@"b 1/x" token:@"t" done:done]; });
    XCTAssertEqualObjects(self.last.URL.absoluteString, @"http://localhost:3280/api/kit/bookings/b%201%2Fx");
}

- (void)testJoinAndItsRefusals {
    [_server answer:@"/api/kit/bookings/b_1/join" status:200 body:@{@"join": @{@"meetingId": @"MHR1", @"jwt": @"eyJ", @"domain": @"meethour.io"}}];
    MHKResult *ok = MHKAwait(^(MHKDone done) { [self->_api join:@"b_1" token:@"tok" done:done]; });
    XCTAssertEqualObjects(ok.json[@"join"][@"meetingId"], @"MHR1");
    [self expectLast:@"POST" path:@"/api/kit/bookings/b_1/join"];
    XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"X-Booking-Token"], @"tok");

    [_server answer:@"/api/kit/bookings/b_2/join" status:409 body:@{@"error": @"not_admitted", @"message": @"Wait to be let in."}];
    MHKApiError *e = MHKAwait(^(MHKDone done) { [self->_api join:@"b_2" token:@"tok" done:done]; }).error;
    XCTAssertEqualObjects(e.code, @"not_admitted");
    XCTAssertEqual(e.status, 409);
    XCTAssertFalse(e.isPaymentRequired);

    [_server answer:@"/api/kit/bookings/b_3/join" status:409 body:@{@"error": @"too_early", @"message": @"Too early.", @"startsAt": @"2026-12-31T10:00:00Z"}];
    e = MHKAwait(^(MHKDone done) { [self->_api join:@"b_3" token:@"tok" done:done]; }).error;
    XCTAssertEqualObjects(e.code, @"too_early");
    XCTAssertEqualObjects(e.body[@"startsAt"], @"2026-12-31T10:00:00Z");

    [_server answer:@"/api/kit/bookings/b_4/join" status:402 body:@{@"error": @"payment_required", @"message": @"Please pay to join."}];
    e = MHKAwait(^(MHKDone done) { [self->_api join:@"b_4" token:@"tok" done:done]; }).error;
    XCTAssertTrue(e.isPaymentRequired);
    XCTAssertFalse(e.isPlanRequired);
    XCTAssertEqualObjects(MHKErrorMessage(e), @"Please pay to join.");

    [_server answer:@"/api/kit/bookings/b_5/join" status:402 body:@{@"error": @"plan_required", @"plan": @"webinar"}];
    e = MHKAwait(^(MHKDone done) { [self->_api join:@"b_5" token:@"tok" done:done]; }).error;
    XCTAssertTrue(e.isPlanRequired);
    XCTAssertFalse(e.isPaymentRequired, @"plan_required is not a payment");
    XCTAssertEqualObjects(MHKErrorMessage(e), @"This needs the Meet Hour Webinar plan.");

    [_server answer:@"/api/kit/bookings/b_6/join" status:503 body:@{@"error": @"demo_unavailable", @"message": @"The demo meeting service is not answering."}];
    e = MHKAwait(^(MHKDone done) { [self->_api join:@"b_6" token:@"tok" done:done]; }).error;
    XCTAssertTrue(e.isDemoUnavailable);
}

- (void)testPayTestPaymentsAndStripe {
    [_server answer:@"/api/kit/bookings/b_1/pay" status:200 body:@{@"booking": @{@"id": @"b_1", @"paymentStatus": @"paid"}}];
    MHKResult *paid = MHKAwait(^(MHKDone done) { [self->_api pay:@"b_1" token:@"tok" returnUrl:nil done:done]; });
    XCTAssertEqualObjects(paid.json[@"booking"][@"paymentStatus"], @"paid");
    [self expectLast:@"POST" path:@"/api/kit/bookings/b_1/pay"];
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], @{});
    XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"X-Booking-Token"], @"tok");

    [_server answer:@"/api/kit/bookings/b_2/pay" status:200 body:@{@"booking": @{@"id": @"b_2", @"paymentStatus": @"unpaid"}, @"checkoutUrl": @"https://checkout.stripe.com/c/pay/cs_test_1"}];
    MHKResult *stripe = MHKAwait(^(MHKDone done) { [self->_api pay:@"b_2" token:@"tok" returnUrl:@"http://localhost:3280/pay/b_2" done:done]; });
    XCTAssertEqualObjects(stripe.json[@"checkoutUrl"], @"https://checkout.stripe.com/c/pay/cs_test_1");
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], @{@"returnUrl": @"http://localhost:3280/pay/b_2"});

    [_server answer:@"/api/kit/bookings/b_3/pay" status:409 body:@{@"error": @"no_payment", @"message": @"Nothing to pay."}];
    MHKApiError *e = MHKAwait(^(MHKDone done) { [self->_api pay:@"b_3" token:@"tok" returnUrl:nil done:done]; }).error;
    XCTAssertEqualObjects(e.code, @"no_payment");
    XCTAssertEqualObjects(MHKErrorMessage(e), @"Nothing to pay.");
}

- (void)testProductsAndOrders {
    [_server answer:@"/api/kit/products" status:200 body:@{@"products": @[@{@"id": @"p_1", @"name": @"Linen apron", @"price": @3200, @"currency": @"USD"}]}];
    [_server answer:@"/api/kit/orders" status:201 body:@{@"order": @{@"id": @"o_1", @"status": @"paid"}, @"orderToken": @"otok"}];
    [_server answer:@"/api/kit/orders/o_1" status:200 body:@{@"order": @{@"id": @"o_1", @"status": @"paid"}}];
    MHKResult *products = MHKAwait(^(MHKDone done) { [self->_api products:done]; });
    XCTAssertEqualObjects(products.json[@"products"][0][@"id"], @"p_1");
    [self expectLast:@"GET" path:@"/api/kit/products"];

    NSDictionary *body = @{@"productId": @"p_1", @"quantity": @2, @"name": @"Jordan Reyes", @"email": @"jordan@example.com"};
    MHKResult *order = MHKAwait(^(MHKDone done) { [self->_api order:body done:done]; });
    XCTAssertEqualObjects(order.json[@"orderToken"], @"otok");
    [self expectLast:@"POST" path:@"/api/kit/orders"];
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], body);

    MHKAwait(^(MHKDone done) { [self->_api getOrder:@"o_1" token:@"otok" done:done]; });
    [self expectLast:@"GET" path:@"/api/kit/orders/o_1"];
    XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"X-Order-Token"], @"otok");
    XCTAssertNil([self.last valueForHTTPHeaderField:@"X-Booking-Token"]);

    [_server answer:@"/api/kit/orders/o_9" status:404 body:@{@"error": @"not_found", @"message": @"No such order."}];
    MHKApiError *e = MHKAwait(^(MHKDone done) { [self->_api getOrder:@"o_9" token:@"x" done:done]; }).error;
    XCTAssertEqual(e.status, 404);
    [_server answer:@"/api/kit/orders" status:404 body:@{@"error": @"not_found", @"message": @"No such product."}];
    e = MHKAwait(^(MHKDone done) { [self->_api order:@{@"productId": @"p_x"} done:done]; }).error;
    XCTAssertEqualObjects(e.message, @"No such product.");
}

#pragma mark - Host endpoints

- (void)testHostEndpointsSendTheHostCode {
    NSArray *calls = @[
        @[@"POST", @"/api/kit/host/login", [^(MHKDone d) { [self->_api hostLogin:@"demo" done:d]; } copy]],
        @[@"POST", @"/api/kit/host/logout", [^(MHKDone d) { [self->_api hostLogout:@"demo" done:d]; } copy]],
        @[@"GET", @"/api/kit/host/overview", [^(MHKDone d) { [self->_api hostOverview:@"demo" done:d]; } copy]],
        @[@"POST", @"/api/kit/host/bookings/b_9/admit", [^(MHKDone d) { [self->_api hostAdmit:@"demo" booking:@"b_9" done:d]; } copy]],
        @[@"POST", @"/api/kit/host/sessions/s_1/join", [^(MHKDone d) { [self->_api hostJoin:@"demo" session:@"s_1" name:@"Doctor" done:d]; } copy]],
        @[@"POST", @"/api/kit/host/sessions/s_1/observe", [^(MHKDone d) { [self->_api hostObserve:@"demo" session:@"s_1" name:nil done:d]; } copy]],
        @[@"POST", @"/api/kit/host/sessions", [^(MHKDone d) { [self->_api hostCreateSession:@"demo" body:@{@"title": @"Yoga", @"startsAt": @"2027-01-04T10:00:00.000Z", @"durationMin": @60, @"capacity": @12} done:d]; } copy]],
        @[@"GET", @"/api/kit/host/conference", [^(MHKDone d) { [self->_api hostConference:@"demo" done:d]; } copy]],
        @[@"POST", @"/api/kit/host/conference", [^(MHKDone d) { [self->_api hostSaveConference:@"demo" body:@{@"toolbar": @[@"chat"], @"themeColors": @NO} done:d]; } copy]],
        @[@"POST", @"/api/kit/host/conference/reset", [^(MHKDone d) { [self->_api hostResetConference:@"demo" done:d]; } copy]],
        @[@"POST", @"/api/kit/host/webhook-test", [^(MHKDone d) { [self->_api hostWebhookTest:@"demo" done:d]; } copy]],
        @[@"GET", @"/api/kit/host/contacts", [^(MHKDone d) { [self->_api hostContacts:@"demo" done:d]; } copy]],
        @[@"GET", @"/api/kit/host/recordings", [^(MHKDone d) { [self->_api hostRecordings:@"demo" done:d]; } copy]],
    ];
    for (NSArray *c in calls) {
        [_server answer:c[1] status:200 body:@{@"ok": @YES}];
        MHKResult *r = MHKAwait((void (^)(MHKDone))c[2]);
        XCTAssertNil(r.error, @"%@", c[1]);
        [self expectLast:c[0] path:c[1]];
        if ([c[1] isEqualToString:@"/api/kit/host/login"]) {
            XCTAssertEqualObjects([_server jsonBodyOf:self.last], @{@"code": @"demo"});
            XCTAssertNil([self.last valueForHTTPHeaderField:@"X-Host-Code"]);
        } else {
            XCTAssertEqualObjects([self.last valueForHTTPHeaderField:@"X-Host-Code"], @"demo", @"%@", c[1]);
        }
    }
    MHKAwait(^(MHKDone d) { [self->_api hostJoin:@"demo" session:@"s_1" name:@"Doctor" done:d]; });
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], @{@"name": @"Doctor"});
    MHKAwait(^(MHKDone d) { [self->_api hostObserve:@"demo" session:@"s_1" name:nil done:d]; });
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], @{});
    MHKAwait(^(MHKDone d) { [self->_api hostSaveConference:@"demo" body:@{@"toolbar": @[@"chat"], @"themeColors": @NO} done:d]; });
    XCTAssertEqualObjects([_server jsonBodyOf:self.last], (@{@"toolbar": @[@"chat"], @"themeColors": @NO}));
}

- (void)testObserveAnswersAnObserverJoin {
    [_server answer:@"/api/kit/host/sessions/s_1/observe" status:200 body:@{@"join": @{@"role": @"observer", @"observerVisible": @YES,
        @"conference": @{@"toolbar": @[@"hangup", @"tileview"]}}}];
    MHKResult *r = MHKAwait(^(MHKDone d) { [self->_api hostObserve:@"demo" session:@"s_1" name:nil done:d]; });
    XCTAssertEqualObjects(r.json[@"join"][@"role"], @"observer");
    [_server answer:@"/api/kit/host/sessions/s_2/observe" status:404 body:@{@"error": @"not_found", @"message": @"This use case has no observer."}];
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api hostObserve:@"demo" session:@"s_2" name:nil done:d]; }).error;
    XCTAssertEqual(e.status, 404);
}

- (void)testWrongHostCodeIs401 {
    [_server answer:@"/api/kit/host/overview" status:401 body:@{@"error": @"host_auth", @"message": @"Wrong host code."}];
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api hostOverview:@"nope" done:d]; }).error;
    XCTAssertTrue(e.isHostAuth);
    XCTAssertEqual(e.status, 401);
    [_server answer:@"/api/kit/host/recordings" status:401 body:@""];
    e = MHKAwait(^(MHKDone d) { [self->_api hostRecordings:@"nope" done:d]; }).error;
    XCTAssertTrue(e.isHostAuth, @"any 401 is a host sign-in problem");
    XCTAssertEqualObjects(e.code, @"http_401");
}

#pragma mark - Failures

- (void)testFullSessionIs409 {
    [_server answer:@"/api/kit/bookings" status:409 body:@{@"error": @"full", @"message": @"This session is full."}];
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api book:@{@"name": @"A", @"email": @"a@b.co", @"sessionId": @"s_1"} done:d]; }).error;
    XCTAssertEqualObjects(e.code, @"full");
    XCTAssertEqual(e.status, 409);
    XCTAssertEqualObjects(MHKErrorMessage(e), @"This session is full.");
}

- (void)testNoServer {
    [_server fail:@"/api/kit/config" code:NSURLErrorCannotConnectToHost];
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api config:d]; }).error;
    XCTAssertEqualObjects(e.code, @"network");
    XCTAssertEqual(e.status, 0);
    XCTAssertTrue(e.isUnreachable);
    XCTAssertEqualObjects(e.url, @"http://localhost:3280/api/kit/config");
    XCTAssertEqualObjects(e.message, @"Can't reach the kit server at http://localhost:3280.");
}

- (void)testTimeout {
    [_server fail:@"/api/kit/sessions" code:NSURLErrorTimedOut];
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api sessions:d]; }).error;
    XCTAssertEqualObjects(e.code, @"timeout");
    XCTAssertTrue(e.isUnreachable);
    XCTAssertTrue([e.message containsString:@"did not answer in time"]);
}

- (void)testAnswerThatIsNotJSON {
    [_server answer:@"/api/kit/config" status:200 body:@"<html>Welcome to nginx</html>"];
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api config:d]; }).error;
    XCTAssertEqualObjects(e.code, @"bad_response");
    XCTAssertTrue([e.message containsString:@"apiUrl"]);
    [_server answer:@"/api/kit/health" status:500 body:@"Internal Server Error"];
    e = MHKAwait(^(MHKDone d) { [self->_api health:d]; }).error;
    XCTAssertEqualObjects(e.code, @"http_500");
    XCTAssertEqualObjects(e.message, @"The kit server answered 500.");
}

- (void)testUnknownRouteIs404 {
    MHKApiError *e = MHKAwait(^(MHKDone d) { [self->_api request:@"/api/kit/nope" method:@"GET" body:nil headers:nil done:d]; }).error;
    XCTAssertEqualObjects(e.code, @"not_found");
    XCTAssertEqual(e.status, 404);
}

- (void)testEmptyBodyIsAnEmptyAnswer {
    [_server answer:@"/api/kit/host/logout" status:200 body:@""];
    MHKResult *r = MHKAwait(^(MHKDone d) { [self->_api hostLogout:@"demo" done:d]; });
    XCTAssertNil(r.error);
    XCTAssertEqualObjects(r.json, @{});
}

- (void)testPlanMessages {
    MHKApiError *e = [MHKApiError errorWithMessage:@"The kit server answered 402." code:@"plan_required" status:402 url:@"" body:@{@"plan": @"developer"}];
    XCTAssertEqualObjects(MHKPlanRequiredMessage(e), @"This needs the Meet Hour Developer plan.");
    e = [MHKApiError errorWithMessage:@"" code:@"plan_required" status:402 url:@"" body:@{}];
    XCTAssertEqualObjects(MHKPlanRequiredMessage(e), @"This needs a Meet Hour plan with this feature.");
    e = [MHKApiError errorWithMessage:@"This needs the Meet Hour Webinar plan." code:@"plan_required" status:402 url:@"" body:@{@"plan": @"webinar"}];
    XCTAssertEqualObjects(MHKErrorMessage(e), @"This needs the Meet Hour Webinar plan.");
    XCTAssertEqualObjects(MHKPlanName(@"webinar"), @"Webinar");
    XCTAssertEqualObjects(MHKPlanName(nil), @"");
    e = [MHKApiError errorWithMessage:@"The kit server answered 402." code:@"http_402" status:402 url:@"" body:@{}];
    XCTAssertTrue(e.isPaymentRequired);
    XCTAssertEqualObjects(MHKErrorMessage(e), @"Please pay to join.");
}

- (void)testAnswersArriveOnTheMainQueue {
    [_server answer:@"/api/kit/health" status:200 body:@{@"ok": @YES}];
    __block BOOL main = NO;
    MHKAwait(^(MHKDone done) {
        [self->_api health:^(NSDictionary *json, MHKApiError *error) {
            main = NSThread.isMainThread;
            done(json, error);
        }];
    });
    XCTAssertTrue(main);
}

@end
