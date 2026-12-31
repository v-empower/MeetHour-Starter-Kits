// App start: one window with the screen stack, starting at the home screen. The kit server is asked for its theme, use
// case and mode at once and whenever the app comes back to the front (the home screen does that); until it answers,
// the bundled kit.config.json + kit/catalog.json are shown.
#import "MHKAppDelegate.h"
#import "MHKAppState.h"
#import "MHKScreens.h"

static BOOL runningTests(void) {
    return NSProcessInfo.processInfo.environment[@"XCTestConfigurationFilePath"] != nil;
}

@implementation MHKAppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    return YES;
}

- (UISceneConfiguration *)application:(UIApplication *)application configurationForConnectingSceneSession:(UISceneSession *)session
                              options:(UISceneConnectionOptions *)options {
    UISceneConfiguration *config = [[UISceneConfiguration alloc] initWithName:@"Default" sessionRole:session.role];
    config.delegateClass = MHKSceneDelegate.class;
    return config;
}

@end

@implementation MHKSceneDelegate

- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)connectionOptions {
    if (![scene isKindOfClass:UIWindowScene.class]) return;
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    MHKAppState *state = MHKAppState.shared;
    if (runningTests()) {
        // The tests build their own screens and states; the app just shows an empty window.
        self.window.rootViewController = [UIViewController new];
    } else {
        UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:[[MHKHomeScreen alloc] initWithState:state]];
        nav.navigationBar.prefersLargeTitles = NO;
        self.window.rootViewController = nav;
        [state refreshServer:nil];
    }
    [self.window makeKeyAndVisible];
}

@end
