#import <UIKit/UIKit.h>
#import "MHKAppDelegate.h"

int main(int argc, char *argv[]) {
    NSString *appDelegateClassName;
    @autoreleasepool {
        appDelegateClassName = NSStringFromClass(MHKAppDelegate.class);
    }
    return UIApplicationMain(argc, argv, nil, appDelegateClassName);
}
