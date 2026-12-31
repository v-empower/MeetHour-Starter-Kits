#import "MHKTestSupport.h"
#import "MHKJSON.h"

@implementation MHKFakeServer {
    NSMutableDictionary<NSString *, NSArray *> *_answers;
    NSMutableDictionary<NSString *, NSNumber *> *_failures;
}

- (instancetype)init {
    if ((self = [super init])) {
        _requests = [NSMutableArray array];
        _answers = [NSMutableDictionary dictionary];
        _failures = [NSMutableDictionary dictionary];
    }
    return self;
}

- (void)answer:(NSString *)path status:(NSInteger)status body:(id)body {
    _answers[path] = @[@(status), body ?: @{}];
}

- (void)fail:(NSString *)path code:(NSInteger)urlErrorCode {
    _failures[path] = @(urlErrorCode);
}

- (NSString *)keyFor:(NSURL *)url in:(NSArray<NSString *> *)keys {
    NSString *path = url.path;
    NSString *best = nil;
    for (NSString *k in keys) {
        if ([path hasSuffix:k] && (!best || k.length > best.length)) best = k;
    }
    return best;
}

- (MHKTransport)transport {
    __weak typeof(self) weakSelf = self;
    return ^(NSURLRequest *request, MHKTransportDone done) {
        typeof(self) s = weakSelf;
        [s.requests addObject:request];
        NSString *failKey = [s keyFor:request.URL in:s->_failures.allKeys];
        if (failKey) {
            done(nil, nil, [NSError errorWithDomain:NSURLErrorDomain code:s->_failures[failKey].integerValue userInfo:nil]);
            return;
        }
        NSString *key = [s keyFor:request.URL in:s->_answers.allKeys];
        NSArray *answer = key ? s->_answers[key] : @[@404, @{@"error": @"not_found", @"message": @"No such kit API route."}];
        id body = answer[1];
        NSData *data = [body isKindOfClass:NSString.class] ? [body dataUsingEncoding:NSUTF8StringEncoding]
                                                           : [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
        NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:request.URL statusCode:[answer[0] integerValue] HTTPVersion:@"HTTP/1.1"
                                                                headerFields:@{@"Content-Type": @"application/json"}];
        done(data, response, nil);
    };
}

- (NSDictionary *)jsonBodyOf:(NSURLRequest *)request {
    return request.HTTPBody ? MHKParseObject(request.HTTPBody) : nil;
}

@end

@implementation MHKResult
@end

BOOL MHKWaitUntil(NSTimeInterval timeout, BOOL (^condition)(void)) {
    NSDate *until = [NSDate dateWithTimeIntervalSinceNow:timeout];
    while (!condition()) {
        if ([until timeIntervalSinceNow] < 0) return NO;
        [NSRunLoop.mainRunLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
    }
    return YES;
}

MHKResult *MHKAwait(void (^call)(MHKDone done)) {
    MHKResult *r = [MHKResult new];
    __block BOOL finished = NO;
    call(^(NSDictionary *json, MHKApiError *error) {
        r.json = json;
        r.error = error;
        finished = YES;
    });
    MHKWaitUntil(5, ^BOOL { return finished; });
    return r;
}

NSDictionary *MHKTestCatalog(void) {
    NSDictionary *c = MHKBundledCatalog();
    NSCAssert(c, @"kit/catalog.json is not in the app: run node scripts/create-kit.mjs --in-place --stack ios-objc");
    return c;
}

NSArray<NSString *> *MHKTestThemes(void) {
    NSMutableArray *keys = [NSMutableArray array];
    for (NSDictionary *t in MHKArr(MHKTestCatalog()[@"themes"])) [keys addObject:t[@"key"]];
    [keys addObject:@"my-brand"];
    return keys;
}

NSArray<NSString *> *MHKTestUseCases(void) {
    // The catalog's order (NSJSONSerialization does not keep key order, so read it from the file).
    NSString *path = [NSBundle.mainBundle pathForResource:@"catalog" ofType:@"json" inDirectory:@"kit"];
    NSString *raw = [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
    NSDictionary *all = MHKDict(MHKTestCatalog()[@"useCases"]);
    NSMutableArray *ordered = [NSMutableArray arrayWithArray:all.allKeys];
    [ordered sortUsingComparator:^NSComparisonResult(NSString *a, NSString *b) {
        NSUInteger ia = [raw rangeOfString:[NSString stringWithFormat:@"\"key\": \"%@\"", a]].location;
        NSUInteger ib = [raw rangeOfString:[NSString stringWithFormat:@"\"key\": \"%@\"", b]].location;
        return ia < ib ? NSOrderedAscending : ia > ib ? NSOrderedDescending : NSOrderedSame;
    }];
    return ordered;
}

NSDictionary *MHKTestBrand(void) {
    return @{@"name": @"Acme Health", @"colors": @{@"primary": @"#1f6feb", @"accent": @"#f59e0b"}};
}

MHKKit *MHKTestKit(NSString *theme, NSString *useCase) {
    NSDictionary *config = [theme isEqualToString:@"my-brand"] ? @{@"theme": theme, @"useCase": useCase, @"brand": MHKTestBrand()}
                                                                : @{@"theme": theme, @"useCase": useCase};
    return MHKResolveKit(MHKTestCatalog(), config);
}

id MHKTestServerPayments(NSDictionary *u) {
    NSDictionary *p = [u[@"payment"] isKindOfClass:NSDictionary.class] ? u[@"payment"] : nil;
    if (!p) return NSNull.null;
    BOOL booking = [p[@"mode"] isEqualToString:@"booking"];
    NSString *currency = MHKStrOrNil(p[@"currency"]) ?: MHKStrOrNil(MHKDict(MHKArr(u[@"products"]).firstObject)[@"currency"]) ?: @"USD";
    return @{
        @"provider": @"test",
        @"mode": p[@"mode"],
        @"price": booking ? (p[@"price"] ?: @0) : NSNull.null,
        @"currency": currency,
        @"label": p[@"label"] ?: NSNull.null,
    };
}

NSDictionary *MHKTestSession(NSDictionary *u) {
    NSString *flow = MHKFlow(u);
    NSDictionary *s = MHKDict(u[@"session"]);
    return @{
        @"id": @"s_1",
        @"title": [NSString stringWithFormat:@"Test %@", MHKNoun(u)],
        @"kind": [flow isEqualToString:@"one_to_one"] ? @"slot" : [flow isEqualToString:@"queue"] ? @"queue" : flow,
        @"startsAt": @"2026-12-31T10:00:00Z",
        @"durationMin": s[@"durationMin"] ?: @30,
        @"capacity": s[@"capacity"] ?: @1,
        @"seatsLeft": @3,
        @"status": @"scheduled",
        @"hasMeeting": @YES,
    };
}

NSDictionary *MHKTestBooking(NSDictionary *u, NSDictionary *over) {
    NSDictionary *p = [u[@"payment"] isKindOfClass:NSDictionary.class] ? u[@"payment"] : nil;
    NSMutableDictionary *b = [@{
        @"id": @"b_1", @"sessionId": @"s_1", @"name": @"Jordan Reyes", @"email": @"jordan@example.com", @"notes": @"",
        @"status": [MHKFlow(u) isEqualToString:@"queue"] ? @"waiting" : @"booked",
        @"createdAt": @"2026-12-31T09:00:00Z", @"updatedAt": @"2026-12-31T09:00:00Z",
    } mutableCopy];
    if ([p[@"mode"] isEqualToString:@"booking"]) {
        b[@"paymentStatus"] = @"unpaid";
        b[@"amount"] = p[@"price"];
        b[@"currency"] = p[@"currency"];
    } else {
        b[@"paymentStatus"] = @"none";
    }
    if (over) [b addEntriesFromDictionary:over];
    return b;
}

NSDictionary *MHKTestJoin(NSDictionary *u, NSDictionary *over) {
    NSDictionary *conf = MHKDict(u[@"conference"]);
    NSMutableDictionary *j = [@{
        @"domain": @"meethour.io", @"meetingId": @"MHR261231001", @"jwt": @"eyJ.test.sig", @"passcode": @"k3Q9xT2mPa",
        @"displayName": @"Jordan Reyes", @"role": @"guest", @"demo": @YES, @"expiresAt": @"2026-12-31T10:10:00Z",
        @"conference": @{@"toolbar": conf[@"toolbar"] ?: @[], @"config": conf[@"config"] ?: @{}, @"featureFlags": @{}},
    } mutableCopy];
    if (over) [j addEntriesFromDictionary:over];
    return j;
}

MHKStore *MHKTestStore(void) {
    NSUserDefaults *defaults = [[NSUserDefaults alloc] initWithSuiteName:@"io.meethour.starterkit.tests"];
    MHKStore *store = [[MHKStore alloc] initWithService:@"io.meethour.starterkit.tests" defaults:defaults];
    [store clear];
    return store;
}

static void collect(UIView *view, NSMutableArray *out) {
    if (view.hidden || view.alpha == 0) return;
    if ([view isKindOfClass:UILabel.class]) {
        NSString *text = [(UILabel *)view text];
        if (text.length) [out addObject:text];
    } else if ([view isKindOfClass:UIButton.class]) {
        UIButton *b = (UIButton *)view;
        NSString *title = b.configuration.attributedTitle.string ?: b.configuration.title ?: [b titleForState:UIControlStateNormal];
        if (title.length) [out addObject:title];
        NSString *sub = b.configuration.attributedSubtitle.string ?: b.configuration.subtitle;
        if (sub.length) [out addObject:sub];
        return;
    } else if ([view isKindOfClass:UITextField.class]) {
        NSString *text = [(UITextField *)view text];
        if (text.length) [out addObject:text];
        return;
    }
    for (UIView *sub in view.subviews) collect(sub, out);
}

NSArray<NSString *> *MHKTexts(UIView *view) {
    NSMutableArray *out = [NSMutableArray array];
    collect(view, out);
    return out;
}

static void overflow(UIView *view, UIView *root, NSMutableArray *out) {
    if (view.hidden || view.alpha == 0) return;
    if ([view isKindOfClass:UIScrollView.class] && view != root && [(UIScrollView *)view contentSize].width > view.bounds.size.width + 1) {
        return; // a horizontal scroller (the day chips) may be wider than the screen on purpose
    }
    if ([view isKindOfClass:UILabel.class] || [view isKindOfClass:UIButton.class]) {
        CGRect r = [view convertRect:view.bounds toView:root];
        if (CGRectGetMaxX(r) > root.bounds.size.width + 0.5 || CGRectGetMinX(r) < -0.5) {
            NSString *text = [view isKindOfClass:UILabel.class] ? [(UILabel *)view text] : [(UIButton *)view configuration].title;
            [out addObject:[NSString stringWithFormat:@"%@ (%.0f-%.0f > %.0f)", text, CGRectGetMinX(r), CGRectGetMaxX(r), root.bounds.size.width]];
        }
        if ([view isKindOfClass:UIButton.class]) return;
    }
    for (UIView *sub in view.subviews) overflow(sub, root, out);
}

NSArray<NSString *> *MHKOverflow(UIView *root) {
    NSMutableArray *out = [NSMutableArray array];
    overflow(root, root, out);
    return out;
}
