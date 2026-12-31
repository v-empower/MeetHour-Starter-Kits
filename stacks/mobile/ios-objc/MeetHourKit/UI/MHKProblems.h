// What to show when something goes wrong, in words a developer trying the kit can act on: the kit server is not
// running or the address is wrong, an answer that is not a kit server, the demo meeting service is down, a plan or a
// payment is missing.
#import <UIKit/UIKit.h>
#import "MHKClient.h"
#import "MHKUI.h"

NS_ASSUME_NONNULL_BEGIN

@interface MHKProblems : NSObject
/// The kit server did not answer: where the app looked, how to start the server, and the way to Settings.
+ (UIView *)serverUnreachable:(nullable MHKApiError *)error apiBase:(NSString *)apiBase t:(MHKTokens *)t retry:(MHKAction)retry settings:(nullable MHKAction)settings;
/// A screen's data could not be loaded.
+ (UIView *)loadProblem:(nullable MHKApiError *)error apiBase:(NSString *)apiBase t:(MHKTokens *)t retry:(MHKAction)retry settings:(nullable MHKAction)settings;
/// Joining failed (demo service down, plan required, too early ...).
+ (UIView *)joinProblem:(MHKApiError *)error t:(MHKTokens *)t retry:(MHKAction)retry back:(MHKAction)back;
@end

NS_ASSUME_NONNULL_END
