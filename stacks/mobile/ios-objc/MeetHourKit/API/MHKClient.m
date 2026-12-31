#import "MHKClient.h"
#import "MHKJSON.h"

@implementation MHKApiError

+ (instancetype)errorWithMessage:(NSString *)message code:(NSString *)code status:(NSInteger)status url:(NSString *)url body:(NSDictionary *)body {
    MHKApiError *e = [self new];
    e->_message = [message copy] ?: @"";
    e->_code = [code copy] ?: @"unknown";
    e->_status = status;
    e->_url = [url copy] ?: @"";
    e->_body = [body copy] ?: @{};
    return e;
}

- (BOOL)isUnreachable { return [self.code isEqualToString:@"network"] || [self.code isEqualToString:@"timeout"]; }
- (BOOL)isDemoUnavailable { return [self.code isEqualToString:@"demo_unavailable"]; }
- (BOOL)isHostAuth { return [self.code isEqualToString:@"host_auth"] || self.status == 401; }
- (BOOL)isPaymentRequired {
    return [self.code isEqualToString:@"payment_required"] || (self.status == 402 && ![self.code isEqualToString:@"plan_required"]);
}
- (BOOL)isPlanRequired { return [self.code isEqualToString:@"plan_required"]; }

- (NSString *)description {
    return [NSString stringWithFormat:@"<MHKApiError %@ %ld %@: %@>", self.code, (long)self.status, self.url, self.message];
}

@end

NSString *MHKPlanName(id plan) {
    NSString *p = MHKStrOrNil(plan);
    if (!p) return @"";
    return [[[p substringToIndex:1] uppercaseString] stringByAppendingString:[p substringFromIndex:1]];
}

static BOOL ownMessage(MHKApiError *e) {
    return e.message.length && ![e.message hasPrefix:@"The kit server answered"];
}

NSString *MHKPlanRequiredMessage(MHKApiError *e) {
    if (ownMessage(e)) return e.message;
    NSString *name = MHKPlanName(e.body[@"plan"]);
    return name.length ? [NSString stringWithFormat:@"This needs the Meet Hour %@ plan.", name] : @"This needs a Meet Hour plan with this feature.";
}

NSString *MHKErrorMessage(MHKApiError *e) {
    if (!e) return @"";
    if (e.isPlanRequired) return MHKPlanRequiredMessage(e);
    if (e.isPaymentRequired) return ownMessage(e) ? e.message : @"Please pay to join.";
    return e.message;
}

NSString *MHKNormaliseBase(NSString *url) {
    NSString *trimmed = [MHKStr(url) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    while ([trimmed hasSuffix:@"/"]) trimmed = [trimmed substringToIndex:trimmed.length - 1];
    if (!trimmed.length) return trimmed;
    NSString *lower = trimmed.lowercaseString;
    return [lower hasPrefix:@"http://"] || [lower hasPrefix:@"https://"] ? trimmed : [@"http://" stringByAppendingString:trimmed];
}

NSString *MHKResolveApiBase(NSString *explicitURL, NSString *os, NSInteger port) {
    NSString *given = [MHKStr(explicitURL) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (given.length) return MHKNormaliseBase(given);
    NSInteger p = port > 0 ? port : 3000;
    return [os isEqualToString:@"android"] ? [NSString stringWithFormat:@"http://10.0.2.2:%ld", (long)p]
                                           : [NSString stringWithFormat:@"http://localhost:%ld", (long)p];
}

static NSString *pathId(NSString *value) {
    NSMutableCharacterSet *allowed = [NSMutableCharacterSet alphanumericCharacterSet];
    [allowed addCharactersInString:@"-._~"];
    return [MHKStr(value) stringByAddingPercentEncodingWithAllowedCharacters:allowed] ?: @"";
}

/// One session for every kit API call: no cookies, no cache (the kit API is always asked again).
static NSURLSession *MHKSession(void) {
    static NSURLSession *session;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
        config.URLCache = nil;
        config.HTTPCookieStorage = nil;
        config.HTTPShouldSetCookies = NO;
        session = [NSURLSession sessionWithConfiguration:config];
    });
    return session;
}

@implementation MHKClient {
    MHKTransport _transport;
}

- (instancetype)initWithBaseURL:(NSString *)baseURL {
    return [self initWithBaseURL:baseURL transport:nil];
}

- (instancetype)initWithBaseURL:(NSString *)baseURL transport:(MHKTransport)transport {
    if ((self = [super init])) {
        _baseURL = MHKNormaliseBase(baseURL);
        _timeout = 15;
        _transport = transport ? (MHKTransport)[transport copy] : (MHKTransport)^(NSURLRequest *request, MHKTransportDone done) {
            [[MHKSession() dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
                done(data, [response isKindOfClass:NSHTTPURLResponse.class] ? (NSHTTPURLResponse *)response : nil, error);
            }] resume];
        };
    }
    return self;
}

- (void)request:(NSString *)path method:(NSString *)method body:(id)body headers:(NSDictionary<NSString *, NSString *> *)headers done:(MHKDone)done {
    NSString *base = self.baseURL;
    NSString *url = [base stringByAppendingString:path];
    MHKDone finish = ^(NSDictionary *json, MHKApiError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            done(json, error);
        });
    };
    NSURL *u = [NSURL URLWithString:url];
    if (!u || !base.length) {
        finish(nil, [MHKApiError errorWithMessage:[NSString stringWithFormat:@"Can't reach the kit server at %@.", base.length ? base : @"(no address)"]
                                             code:@"network" status:0 url:url body:nil]);
        return;
    }
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:u cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:self.timeout];
    req.HTTPMethod = method;
    [req setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    if ([method isEqualToString:@"POST"]) {
        [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
        req.HTTPBody = [NSJSONSerialization dataWithJSONObject:body ?: @{} options:0 error:nil];
    }
    [headers enumerateKeysAndObjectsUsingBlock:^(NSString *key, NSString *value, BOOL *stop) {
        if (value.length) [req setValue:value forHTTPHeaderField:key];
    }];

    _transport(req, ^(NSData *data, NSHTTPURLResponse *response, NSError *error) {
        if (error || !response) {
            BOOL timedOut = error.code == NSURLErrorTimedOut;
            NSString *message = timedOut ? [NSString stringWithFormat:@"The kit server at %@ did not answer in time.", base]
                                         : [NSString stringWithFormat:@"Can't reach the kit server at %@.", base];
            finish(nil, [MHKApiError errorWithMessage:message code:timedOut ? @"timeout" : @"network" status:0 url:url body:nil]);
            return;
        }
        NSInteger status = response.statusCode;
        NSDictionary *json = data.length ? MHKParseObject(data) : @{};
        if (status < 200 || status >= 300) {
            NSString *code = MHKStrOrNil(json[@"error"]) ?: [NSString stringWithFormat:@"http_%ld", (long)status];
            NSString *message = MHKStrOrNil(json[@"message"]) ?: [NSString stringWithFormat:@"The kit server answered %ld.", (long)status];
            finish(nil, [MHKApiError errorWithMessage:message code:code status:status url:url body:json]);
            return;
        }
        if (!json) {
            finish(nil, [MHKApiError errorWithMessage:[NSString stringWithFormat:@"The kit server at %@ did not answer with JSON. Is apiUrl pointing at the kit's web app?", base]
                                                 code:@"bad_response" status:status url:url body:nil]);
            return;
        }
        finish(json, nil);
    });
}

- (void)get:(NSString *)path headers:(NSDictionary *)headers done:(MHKDone)done {
    [self request:path method:@"GET" body:nil headers:headers done:done];
}

- (void)post:(NSString *)path body:(id)body headers:(NSDictionary *)headers done:(MHKDone)done {
    [self request:path method:@"POST" body:body ?: @{} headers:headers done:done];
}

static NSDictionary *guest(NSString *token) { return token.length ? @{@"X-Booking-Token": token} : @{}; }
static NSDictionary *host(NSString *code) { return code.length ? @{@"X-Host-Code": code} : @{}; }

- (void)health:(MHKDone)done { [self get:@"/api/kit/health" headers:nil done:done]; }
- (void)config:(MHKDone)done { [self get:@"/api/kit/config" headers:nil done:done]; }

- (void)slotsForDate:(NSString *)ymd done:(MHKDone)done {
    [self get:[NSString stringWithFormat:@"/api/kit/slots?date=%@", pathId(ymd)] headers:nil done:done];
}

- (void)sessions:(MHKDone)done { [self get:@"/api/kit/sessions" headers:nil done:done]; }
- (void)book:(NSDictionary *)body done:(MHKDone)done { [self post:@"/api/kit/bookings" body:body headers:nil done:done]; }

- (void)booking:(NSString *)bookingId token:(NSString *)token done:(MHKDone)done {
    [self get:[NSString stringWithFormat:@"/api/kit/bookings/%@", pathId(bookingId)] headers:guest(token) done:done];
}

- (void)checkin:(NSString *)bookingId token:(NSString *)token done:(MHKDone)done {
    [self post:[NSString stringWithFormat:@"/api/kit/bookings/%@/checkin", pathId(bookingId)] body:nil headers:guest(token) done:done];
}

- (void)join:(NSString *)bookingId token:(NSString *)token done:(MHKDone)done {
    [self post:[NSString stringWithFormat:@"/api/kit/bookings/%@/join", pathId(bookingId)] body:nil headers:guest(token) done:done];
}

- (void)pay:(NSString *)bookingId token:(NSString *)token returnUrl:(NSString *)returnUrl done:(MHKDone)done {
    [self post:[NSString stringWithFormat:@"/api/kit/bookings/%@/pay", pathId(bookingId)]
          body:returnUrl.length ? @{@"returnUrl": returnUrl} : @{}
       headers:guest(token)
          done:done];
}

- (void)products:(MHKDone)done { [self get:@"/api/kit/products" headers:nil done:done]; }
- (void)order:(NSDictionary *)body done:(MHKDone)done { [self post:@"/api/kit/orders" body:body headers:nil done:done]; }

- (void)getOrder:(NSString *)orderId token:(NSString *)orderToken done:(MHKDone)done {
    [self get:[NSString stringWithFormat:@"/api/kit/orders/%@", pathId(orderId)]
        headers:orderToken.length ? @{@"X-Order-Token": orderToken} : @{}
           done:done];
}

- (void)hostLogin:(NSString *)code done:(MHKDone)done { [self post:@"/api/kit/host/login" body:@{@"code": code ?: @""} headers:nil done:done]; }
- (void)hostLogout:(NSString *)code done:(MHKDone)done { [self post:@"/api/kit/host/logout" body:nil headers:host(code) done:done]; }
- (void)hostOverview:(NSString *)code done:(MHKDone)done { [self get:@"/api/kit/host/overview" headers:host(code) done:done]; }

- (void)hostAdmit:(NSString *)code booking:(NSString *)bookingId done:(MHKDone)done {
    [self post:[NSString stringWithFormat:@"/api/kit/host/bookings/%@/admit", pathId(bookingId)] body:nil headers:host(code) done:done];
}

- (void)hostJoin:(NSString *)code session:(NSString *)sessionId name:(NSString *)name done:(MHKDone)done {
    [self post:[NSString stringWithFormat:@"/api/kit/host/sessions/%@/join", pathId(sessionId)]
          body:name.length ? @{@"name": name} : @{}
       headers:host(code)
          done:done];
}

- (void)hostObserve:(NSString *)code session:(NSString *)sessionId name:(NSString *)name done:(MHKDone)done {
    [self post:[NSString stringWithFormat:@"/api/kit/host/sessions/%@/observe", pathId(sessionId)]
          body:name.length ? @{@"name": name} : @{}
       headers:host(code)
          done:done];
}

- (void)hostCreateSession:(NSString *)code body:(NSDictionary *)body done:(MHKDone)done {
    [self post:@"/api/kit/host/sessions" body:body headers:host(code) done:done];
}

- (void)hostConference:(NSString *)code done:(MHKDone)done { [self get:@"/api/kit/host/conference" headers:host(code) done:done]; }
- (void)hostSaveConference:(NSString *)code body:(NSDictionary *)body done:(MHKDone)done {
    [self post:@"/api/kit/host/conference" body:body headers:host(code) done:done];
}
- (void)hostResetConference:(NSString *)code done:(MHKDone)done { [self post:@"/api/kit/host/conference/reset" body:nil headers:host(code) done:done]; }
- (void)hostWebhookTest:(NSString *)code done:(MHKDone)done { [self post:@"/api/kit/host/webhook-test" body:nil headers:host(code) done:done]; }
- (void)hostContacts:(NSString *)code done:(MHKDone)done { [self get:@"/api/kit/host/contacts" headers:host(code) done:done]; }
- (void)hostRecordings:(NSString *)code done:(MHKDone)done { [self get:@"/api/kit/host/recordings" headers:host(code) done:done]; }

@end
