// The home banner: the theme photo (served by the kit's web app) under a dark wash, with the theme colours as a
// gradient behind it, so the banner still looks right when the photo cannot load.
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface MHKHeroView : UIView
- (instancetype)initWithColors:(NSArray<NSString *> *)gradient photoURL:(nullable NSString *)photoURL content:(NSArray<UIView *> *)content;
@end

/// Loads an image once per URL (kept in memory), on the main queue.
void MHKLoadImage(NSString *url, void (^done)(UIImage *_Nullable image));

NS_ASSUME_NONNULL_END
