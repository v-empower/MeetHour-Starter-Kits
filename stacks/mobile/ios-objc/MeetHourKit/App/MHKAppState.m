#import "MHKAppState.h"
#import "MHKFeatures.h"
#import "MHKJSON.h"

NSNotificationName const MHKStateDidChangeNotification = @"MHKStateDidChangeNotification";

@interface MHKAppState ()
@property (nonatomic, strong, readwrite) MHKKit *kit;
@property (nonatomic, strong, readwrite) MHKThemeTokens *tokens;
@property (nonatomic, strong, readwrite) MHKClient *client;
@property (nonatomic, copy, readwrite) NSString *source;
@property (nonatomic, copy, readwrite, nullable) NSString *mode;
@property (nonatomic, copy, readwrite, nullable) NSString *hostCodeHint;
@property (nonatomic, copy, readwrite) NSString *server;
@property (nonatomic, strong, readwrite, nullable) MHKApiError *serverError;
@property (nonatomic, copy, readwrite, nullable) NSString *hostCode;
@end

@implementation MHKAppState {
    NSDictionary *_config;
    MHKTransport _transport;
    BOOL _paymentsSaid;
    NSDictionary *_serverPayments;
    BOOL _refreshing;
}

+ (instancetype)shared {
    static MHKAppState *state;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        MHKKit *kit = MHKBundledKit() ?: [MHKKit kitWithTheme:@{@"key": @"clinic", @"name": @"Meet Hour", @"colors": @{}, @"texts": @{}}
                                                      useCase:@{@"key": @"telehealth", @"flow": @"one_to_one", @"copy": @{}, @"session": @{}}
                                                      appName:@"Meet Hour"];
        state = [[MHKAppState alloc] initWithKit:kit config:MHKBundledConfig() store:MHKStore.shared transport:nil];
    });
    return state;
}

- (instancetype)initWithKit:(MHKKit *)kit config:(NSDictionary *)config store:(MHKStore *)store transport:(MHKTransport)transport {
    if ((self = [super init])) {
        _config = [config copy] ?: @{};
        _store = store;
        _transport = [transport copy];
        _source = @"bundled";
        _server = @"loading";
        _hostCode = store.hostCode;
        [self setKitValue:kit];
        [self makeClient];
    }
    return self;
}

- (void)setKitValue:(MHKKit *)kit {
    _kit = kit;
    _tokens = MHKTokensFor(MHKDict(kit.theme[@"colors"]));
}

- (NSString *)defaultApiBase {
    return MHKResolveApiBase(MHKStr(_config[@"apiUrl"]), @"ios", (NSInteger)MHKNum(_config[@"apiPort"], 0));
}

- (void)makeClient {
    NSString *base = self.store.serverAddress.length ? MHKNormaliseBase(self.store.serverAddress) : self.defaultApiBase;
    _client = [[MHKClient alloc] initWithBaseURL:base transport:_transport];
}

- (NSString *)apiBase { return self.client.baseURL; }
- (NSDictionary *)theme { return self.kit.theme; }
- (NSDictionary *)useCase { return self.kit.useCase; }
- (NSString *)appName { return self.kit.appName; }

- (NSDictionary *)payments {
    return MHKResolvePayments(self.useCase, _paymentsSaid, _serverPayments);
}

- (MHKTokens *)tokensFor:(UITraitCollection *)traits {
    return traits.userInterfaceStyle == UIUserInterfaceStyleDark ? self.tokens.dark : self.tokens.light;
}

- (NSString *)fill:(NSString *)text { return MHKFill(self.useCase, text, nil); }
- (NSString *)fill:(NSString *)text extra:(NSDictionary *)extra { return MHKFill(self.useCase, text, extra); }

- (void)changed {
    [NSNotificationCenter.defaultCenter postNotificationName:MHKStateDidChangeNotification object:self];
}

- (void)applyServerConfig:(NSDictionary *)config {
    MHKKit *fromServer = MHKKitFromServer(config);
    if (fromServer) {
        [self setKitValue:fromServer];
        self.source = @"server";
    }
    self.mode = [MHKStr(config[@"mode"]) isEqualToString:@"live"] ? @"live" : @"demo";
    self.hostCodeHint = MHKStrOrNil(config[@"hostCodeHint"]);
    // A 1.0 server has no "payments": worked out from the use case. null: this use case takes none.
    _paymentsSaid = config[@"payments"] != nil;
    _serverPayments = [config[@"payments"] isKindOfClass:NSDictionary.class] ? config[@"payments"] : nil;
    self.server = @"ok";
    self.serverError = nil;
}

- (void)refreshServer:(void (^)(void))done {
    if (_refreshing) {
        if (done) done();
        return;
    }
    _refreshing = YES;
    MHKClient *client = self.client;
    [client config:^(NSDictionary *json, MHKApiError *error) {
        self->_refreshing = NO;
        if (client != self.client) {
            // The address changed meanwhile: that answer is for the old server.
            if (done) done();
            return;
        }
        if (json) {
            [self applyServerConfig:json];
        } else {
            self.server = error.isUnreachable ? @"unreachable" : @"error";
            self.serverError = error;
        }
        [self changed];
        if (done) done();
    }];
}

- (void)signIn:(NSString *)code done:(void (^)(MHKApiError *))done {
    NSString *clean = [code stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    [self.client hostLogin:clean done:^(NSDictionary *json, MHKApiError *error) {
        if (!error) {
            self.store.hostCode = clean;
            self.hostCode = clean;
            [self changed];
        }
        done(error);
    }];
}

- (void)signOut {
    NSString *code = self.hostCode;
    self.store.hostCode = nil;
    self.hostCode = nil;
    if (code) [self.client hostLogout:code done:^(NSDictionary *json, MHKApiError *error) {}];
    [self changed];
}

- (void)setServerAddress:(NSString *)address {
    self.store.serverAddress = address;
    [self makeClient];
    self.server = @"loading";
    self.serverError = nil;
    _refreshing = NO;
    [self changed];
    [self refreshServer:nil];
}

@end
