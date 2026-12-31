// What the app keeps on the device, in the system keychain:
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status.
// The kit server address chosen in Settings is not a secret: it lives in the app's user defaults.
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface MHKStore : NSObject
+ (instancetype)shared;
/// A store whose keychain entries start with `service` (tests use their own).
- (instancetype)initWithService:(NSString *)service defaults:(NSUserDefaults *)defaults NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

@property (nonatomic, copy, nullable) NSString *hostCode;

- (nullable NSString *)bookingToken:(NSString *)bookingId;
/// { id, title, startsAt, durationMin, name, email }, newest first, the last 5 only.
- (NSArray<NSDictionary *> *)bookings;
- (void)saveBooking:(NSDictionary *)booking token:(NSString *)token;
- (void)forgetBooking:(NSString *)bookingId;

- (nullable NSString *)orderToken:(NSString *)orderId;
/// { id, productName, quantity, amount, currency, status, createdAt, buyerName, buyerEmail }, newest first, the last 10.
- (NSArray<NSDictionary *> *)orders;
- (void)saveOrder:(NSDictionary *)order token:(NSString *)token;
- (void)updateOrder:(NSString *)orderId status:(NSString *)status;
- (void)forgetOrder:(NSString *)orderId;

/// The kit server address set in Settings (nil: kit.config.json apiUrl, else localhost on apiPort).
@property (nonatomic, copy, nullable) NSString *serverAddress;

/// Forget everything (tests).
- (void)clear;
@end

NS_ASSUME_NONNULL_END
