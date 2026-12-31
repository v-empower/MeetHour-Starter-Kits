// The base of every screen: a scroll view with a vertical stack, rebuilt by -render from the screen's state (like a
// React render), again when the kit changes (the kit server answered, the theme changed) and when the phone switches
// between light and dark. Text fields are kept by the screens, so a render never loses what someone typed, and a render
// waits while a field is being edited.
#import <UIKit/UIKit.h>
#import "MHKAppState.h"
#import "MHKUI.h"

NS_ASSUME_NONNULL_BEGIN

@interface MHKScreen : UIViewController
- (instancetype)initWithState:(MHKAppState *)state NS_DESIGNATED_INITIALIZER;
- (instancetype)initWithNibName:(nullable NSString *)nibNameOrNil bundle:(nullable NSBundle *)nibBundleOrNil NS_UNAVAILABLE;
- (instancetype)initWithCoder:(NSCoder *)coder NS_UNAVAILABLE;

@property (nonatomic, strong, readonly) MHKAppState *state;
/// The tokens for the current light / dark appearance.
@property (nonatomic, readonly) MHKTokens *t;
@property (nonatomic, strong, readonly) UIScrollView *scrollView;
/// The content: subclasses add their views here in -render.
@property (nonatomic, strong, readonly) UIStackView *stack;
/// NO: content goes edge to edge (the home screen's hero and bands).
@property (nonatomic) BOOL padded;

/// Subclasses build their content into self.stack (it is emptied first). Call -setNeedsRender to ask for one.
- (void)render;
- (void)setNeedsRender;
/// Renders now (tests).
- (void)renderNow;
/// Called when the app comes back to the front (a Stripe Checkout page in the browser, a kit server started meanwhile).
- (void)appDidBecomeActive;

// Navigation, with the web kit's paths in mind: push a screen, replace this one, back to the start.
- (void)push:(UIViewController *)vc;
- (void)replaceWith:(UIViewController *)vc;
- (void)backToRoot;
/// Back to the first screen of this class in the stack, else replace this one with `fallback`.
- (void)backTo:(Class)screenClass fallback:(UIViewController *_Nullable (^_Nullable)(void))fallback;
- (void)openURL:(NSString *)url;
@end

NS_ASSUME_NONNULL_END
