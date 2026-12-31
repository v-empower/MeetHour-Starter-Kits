// The Meet Hour meeting with the official iOS SDK (MeetHourSDK › MeetHourView), under a slim bar with the title and a
// Leave button (the web kit's meeting bar). The options come from the kit API's join answer (MHKJoinOptions); leaving,
// from the bar or from the meeting's own hang-up button, calls onEnd. The bar can carry a notice (the silent observer's
// "visible to others" in demo mode) and one more button (the shop in live shopping and fundraising).
#import <UIKit/UIKit.h>
#import "MHKJoinOptions.h"

NS_ASSUME_NONNULL_BEGIN

@interface MHKMeetingView : UIView
/// startSDK NO: the bar only (tests); YES: MeetHourView joins at once.
- (instancetype)initWithOptions:(MHKMeetHourOptions *)options
                          title:(NSString *)title
                     leaveLabel:(NSString *)leaveLabel
                         notice:(nullable NSString *)notice
                       demoEnds:(nullable NSDate *)demoEnds
                    actionLabel:(nullable NSString *)actionLabel
                       startSDK:(BOOL)startSDK;
@property (nonatomic, copy, nullable) void (^onAction)(void);
/// Called once: the person left (error nil) or the meeting ended with an error.
@property (nonatomic, copy, nullable) void (^onEnd)(NSString *_Nullable error);
@property (nonatomic, readonly) BOOL joined;
/// Hangs up and leaves (the view is going away).
- (void)leave;
@end

NS_ASSUME_NONNULL_END
