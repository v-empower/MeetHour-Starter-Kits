// The shop (live shopping, fundraising: payment.mode "products"), on the home screen and over the meeting: the kit's
// products (GET /api/kit/products), an order form (name, e-mail, quantity) that places the order (POST /api/kit/orders),
// and this device's orders with their status (GET /api/kit/orders/{id} with the order's token, kept in the keychain).
// Test payments are paid at once; with Stripe the app opens Checkout in the system browser and asks for the orders
// again when it comes back to the front.
#import <UIKit/UIKit.h>
#import "MHKAppState.h"

NS_ASSUME_NONNULL_BEGIN

@interface MHKShopPanel : NSObject
- (instancetype)initWithState:(MHKAppState *)state tokens:(MHKTokens * (^)(void))tokens;
/// The panel's own view: add it to a screen's stack; it renders itself.
@property (nonatomic, strong, readonly) UIStackView *view;
/// Name and e-mail to start the order form with (the latest booking's), never over what was typed.
- (void)prefillName:(nullable NSString *)name email:(nullable NSString *)email;
- (void)load;
- (void)refreshOrders;
/// Renders again (the screen's appearance changed).
- (void)render;
/// The app is back in front: after Stripe Checkout, ask for the orders again.
- (void)appDidBecomeActive;
/// Tests: products as the kit server would answer.
- (void)showProducts:(NSArray<NSDictionary *> *)products;
@end

NS_ASSUME_NONNULL_END
