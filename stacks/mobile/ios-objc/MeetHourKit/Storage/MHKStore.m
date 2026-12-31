#import "MHKStore.h"
#import <Security/Security.h>
#import "MHKJSON.h"

static NSString *const kHostCode = @"hostCode";
static NSString *const kBookings = @"bookings";
static NSString *const kOrders = @"orders";
static const NSUInteger kMaxBookings = 5;
static const NSUInteger kMaxOrders = 10;

static NSString *safeKey(NSString *prefix, NSString *identifier) {
    NSRegularExpression *re = [NSRegularExpression regularExpressionWithPattern:@"[^A-Za-z0-9._-]" options:0 error:nil];
    NSString *clean = [re stringByReplacingMatchesInString:MHKStr(identifier) options:0 range:NSMakeRange(0, MHKStr(identifier).length) withTemplate:@"_"];
    return [NSString stringWithFormat:@"%@.%@", prefix, clean];
}

@implementation MHKStore {
    NSString *_service;
    NSUserDefaults *_defaults;
    /// When the keychain refuses (a simulator build without keychain access): kept for this run only.
    NSMutableDictionary<NSString *, NSString *> *_memory;
}

+ (instancetype)shared {
    static MHKStore *store;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        store = [[MHKStore alloc] initWithService:@"io.meethour.starterkit" defaults:NSUserDefaults.standardUserDefaults];
    });
    return store;
}

- (instancetype)initWithService:(NSString *)service defaults:(NSUserDefaults *)defaults {
    if ((self = [super init])) {
        _service = [service copy];
        _defaults = defaults;
        _memory = [NSMutableDictionary dictionary];
    }
    return self;
}

// One keychain entry per key: service "<service>.<key>", the value its password data.
- (NSDictionary *)queryFor:(NSString *)key {
    return @{
        (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: [NSString stringWithFormat:@"%@.%@", _service, key],
        (__bridge id)kSecAttrAccount: key,
    };
}

- (NSString *)get:(NSString *)key {
    @synchronized (self) {
        if (_memory[key]) return _memory[key];
        NSMutableDictionary *q = [[self queryFor:key] mutableCopy];
        q[(__bridge id)kSecReturnData] = @YES;
        q[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
        CFTypeRef result = NULL;
        if (SecItemCopyMatching((__bridge CFDictionaryRef)q, &result) != errSecSuccess || !result) return nil;
        NSData *data = (__bridge_transfer NSData *)result;
        return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    }
}

- (void)set:(NSString *)key value:(NSString *)value {
    @synchronized (self) {
        NSDictionary *q = [self queryFor:key];
        SecItemDelete((__bridge CFDictionaryRef)q);
        NSMutableDictionary *add = [q mutableCopy];
        add[(__bridge id)kSecValueData] = [value dataUsingEncoding:NSUTF8StringEncoding];
        add[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
        OSStatus status = SecItemAdd((__bridge CFDictionaryRef)add, NULL);
        // The keychain can refuse writes (locked device, a build without keychain access): keep it for this run.
        if (status != errSecSuccess) _memory[key] = value;
        else [_memory removeObjectForKey:key];
    }
}

- (void)remove:(NSString *)key {
    @synchronized (self) {
        [_memory removeObjectForKey:key];
        SecItemDelete((__bridge CFDictionaryRef)[self queryFor:key]);
    }
}

- (NSArray<NSDictionary *> *)list:(NSString *)key {
    NSString *raw = [self get:key];
    if (!raw) return @[];
    id list = [NSJSONSerialization JSONObjectWithData:[raw dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    NSMutableArray *out = [NSMutableArray array];
    for (id item in MHKArr(list)) if (MHKStrOrNil(MHKDict(item)[@"id"])) [out addObject:item];
    return out;
}

- (void)setList:(NSArray *)list forKey:(NSString *)key {
    NSData *data = [NSJSONSerialization dataWithJSONObject:list options:0 error:nil];
    [self set:key value:[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]];
}

- (NSString *)hostCode { return [self get:kHostCode]; }

- (void)setHostCode:(NSString *)hostCode {
    if (hostCode.length) [self set:kHostCode value:hostCode];
    else [self remove:kHostCode];
}

- (NSString *)bookingToken:(NSString *)bookingId { return [self get:safeKey(@"booking", bookingId)]; }
- (NSArray<NSDictionary *> *)bookings { return [self list:kBookings]; }

- (void)saveBooking:(NSDictionary *)booking token:(NSString *)token {
    NSString *bookingId = MHKStr(booking[@"id"]);
    [self set:safeKey(@"booking", bookingId) value:token];
    NSMutableArray *list = [NSMutableArray array];
    for (NSDictionary *b in self.bookings) if (![b[@"id"] isEqual:bookingId]) [list addObject:b];
    [list insertObject:booking atIndex:0];
    while (list.count > kMaxBookings) {
        [self remove:safeKey(@"booking", MHKStr(list.lastObject[@"id"]))];
        [list removeLastObject];
    }
    [self setList:list forKey:kBookings];
}

- (void)forgetBooking:(NSString *)bookingId {
    [self remove:safeKey(@"booking", bookingId)];
    NSMutableArray *list = [NSMutableArray array];
    for (NSDictionary *b in self.bookings) if (![b[@"id"] isEqual:bookingId]) [list addObject:b];
    [self setList:list forKey:kBookings];
}

- (NSString *)orderToken:(NSString *)orderId { return [self get:safeKey(@"order", orderId)]; }
- (NSArray<NSDictionary *> *)orders { return [self list:kOrders]; }

- (void)saveOrder:(NSDictionary *)order token:(NSString *)token {
    NSString *orderId = MHKStr(order[@"id"]);
    [self set:safeKey(@"order", orderId) value:token];
    NSMutableArray *list = [NSMutableArray array];
    for (NSDictionary *o in self.orders) if (![o[@"id"] isEqual:orderId]) [list addObject:o];
    [list insertObject:order atIndex:0];
    while (list.count > kMaxOrders) {
        [self remove:safeKey(@"order", MHKStr(list.lastObject[@"id"]))];
        [list removeLastObject];
    }
    [self setList:list forKey:kOrders];
}

- (void)updateOrder:(NSString *)orderId status:(NSString *)status {
    NSMutableArray *list = [NSMutableArray array];
    for (NSDictionary *o in self.orders) {
        if ([o[@"id"] isEqual:orderId]) {
            NSMutableDictionary *m = [o mutableCopy];
            m[@"status"] = status;
            [list addObject:m];
        } else {
            [list addObject:o];
        }
    }
    [self setList:list forKey:kOrders];
}

- (void)forgetOrder:(NSString *)orderId {
    [self remove:safeKey(@"order", orderId)];
    NSMutableArray *list = [NSMutableArray array];
    for (NSDictionary *o in self.orders) if (![o[@"id"] isEqual:orderId]) [list addObject:o];
    [self setList:list forKey:kOrders];
}

- (NSString *)serverAddress {
    return MHKStrOrNil([_defaults stringForKey:[_service stringByAppendingString:@".serverAddress"]]);
}

- (void)setServerAddress:(NSString *)serverAddress {
    NSString *key = [_service stringByAppendingString:@".serverAddress"];
    NSString *clean = [MHKStr(serverAddress) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (clean.length) [_defaults setObject:clean forKey:key];
    else [_defaults removeObjectForKey:key];
}

- (void)clear {
    for (NSDictionary *b in self.bookings) [self remove:safeKey(@"booking", MHKStr(b[@"id"]))];
    for (NSDictionary *o in self.orders) [self remove:safeKey(@"order", MHKStr(o[@"id"]))];
    [self remove:kBookings];
    [self remove:kOrders];
    [self remove:kHostCode];
    self.serverAddress = nil;
}

@end
