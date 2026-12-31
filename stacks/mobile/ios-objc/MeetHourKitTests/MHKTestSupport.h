// Shared test helpers: a kit API that answers from a table (and records what it was asked), waiting for an answer on
// the main queue, kits for every theme × use case, and reading what a rendered screen shows.
#import <XCTest/XCTest.h>
#import "MHKAppState.h"
#import "MHKClient.h"
#import "MHKKit.h"

NS_ASSUME_NONNULL_BEGIN

/// A stand-in kit server: path → (status, body). Unknown paths answer 404 not_found, like the kit API.
@interface MHKFakeServer : NSObject
@property (nonatomic, strong, readonly) NSMutableArray<NSURLRequest *> *requests;
/// body: a dictionary (sent as JSON) or a string (sent as it is).
- (void)answer:(NSString *)path status:(NSInteger)status body:(id)body;
/// The request fails before any answer (NSURLErrorCannotConnectToHost, NSURLErrorTimedOut ...).
- (void)fail:(NSString *)path code:(NSInteger)urlErrorCode;
- (MHKTransport)transport;
- (nullable NSDictionary *)jsonBodyOf:(NSURLRequest *)request;
@end

@interface MHKResult : NSObject
@property (nonatomic, copy, nullable) NSDictionary *json;
@property (nonatomic, strong, nullable) MHKApiError *error;
@end

/// Calls the client and waits (on the main run loop) for its answer.
MHKResult *MHKAwait(void (^call)(MHKDone done));
/// Spins the main run loop until the condition holds (or the timeout).
BOOL MHKWaitUntil(NSTimeInterval timeout, BOOL (^condition)(void));

NSDictionary *MHKTestCatalog(void);
NSArray<NSString *> *MHKTestThemes(void);
NSArray<NSString *> *MHKTestUseCases(void);
/// The "My brand" used by the tests.
NSDictionary *MHKTestBrand(void);
MHKKit *MHKTestKit(NSString *theme, NSString *useCase);
/// What the kit server's GET /api/kit/config says about payments for this use case (no Stripe key: test payments).
id MHKTestServerPayments(NSDictionary *useCase);
/// A session, a booking and a join answer for a use case, the way the kit server builds them.
NSDictionary *MHKTestSession(NSDictionary *useCase);
NSDictionary *MHKTestBooking(NSDictionary *useCase, NSDictionary *_Nullable over);
NSDictionary *MHKTestJoin(NSDictionary *useCase, NSDictionary *_Nullable over);
/// A fresh keychain store for the tests.
MHKStore *MHKTestStore(void);

/// Every text a view shows (labels, buttons, text fields' values), depth first.
NSArray<NSString *> *MHKTexts(UIView *view);
/// Labels or buttons that stick out to the right of the root view (cut off), as "text (maxX > width)".
NSArray<NSString *> *MHKOverflow(UIView *root);

NS_ASSUME_NONNULL_END
