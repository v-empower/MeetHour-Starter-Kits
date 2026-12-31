#import "MHKHeroView.h"
#import "MHKTheme.h"
#import "MHKUI.h"

void MHKLoadImage(NSString *url, void (^done)(UIImage *)) {
    static NSCache<NSString *, UIImage *> *cache;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        cache = [NSCache new];
    });
    UIImage *hit = [cache objectForKey:url];
    NSURL *u = [NSURL URLWithString:url];
    if (hit || !u) {
        done(hit);
        return;
    }
    NSURLRequest *req = [NSURLRequest requestWithURL:u cachePolicy:NSURLRequestUseProtocolCachePolicy timeoutInterval:15];
    [[NSURLSession.sharedSession dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        UIImage *image = data && [(NSHTTPURLResponse *)response statusCode] < 400 ? [UIImage imageWithData:data] : nil;
        if (image) [cache setObject:image forKey:url];
        dispatch_async(dispatch_get_main_queue(), ^{
            done(image);
        });
    }] resume];
}

@implementation MHKHeroView {
    CAGradientLayer *_colors;
    CAGradientLayer *_wash;
    UIImageView *_photo;
}

- (instancetype)initWithColors:(NSArray<NSString *> *)gradient photoURL:(NSString *)photoURL content:(NSArray<UIView *> *)content {
    if ((self = [super initWithFrame:CGRectZero])) {
        self.clipsToBounds = YES;
        _colors = [CAGradientLayer layer];
        NSMutableArray *cg = [NSMutableArray array];
        for (NSString *hex in gradient) [cg addObject:(id)MHKColor(hex).CGColor];
        _colors.colors = cg;
        _colors.startPoint = CGPointMake(0, 0);
        _colors.endPoint = CGPointMake(1, 1);
        [self.layer addSublayer:_colors];

        _photo = [UIImageView new];
        _photo.contentMode = UIViewContentModeScaleAspectFill;
        _photo.clipsToBounds = YES;
        _photo.accessibilityIgnoresInvertColors = YES;
        _photo.isAccessibilityElement = NO;
        [self addSubview:_photo];

        _wash = [CAGradientLayer layer];
        _wash.colors = @[(id)[UIColor colorWithWhite:0 alpha:0.30].CGColor, (id)[UIColor colorWithWhite:0 alpha:0.55].CGColor,
                         (id)[UIColor colorWithWhite:0 alpha:0.78].CGColor];
        [self.layer addSublayer:_wash];

        UIStackView *s = [MHKUI vstack:content spacing:12];
        s.translatesAutoresizingMaskIntoConstraints = NO;
        [self addSubview:s];
        [NSLayoutConstraint activateConstraints:@[
            [self.heightAnchor constraintGreaterThanOrEqualToConstant:420],
            [s.topAnchor constraintGreaterThanOrEqualToAnchor:self.topAnchor constant:56],
            [s.bottomAnchor constraintEqualToAnchor:self.bottomAnchor constant:-32],
            [s.leadingAnchor constraintEqualToAnchor:self.safeAreaLayoutGuide.leadingAnchor constant:22],
            [s.trailingAnchor constraintEqualToAnchor:self.safeAreaLayoutGuide.trailingAnchor constant:-22],
        ]];
        if (photoURL.length) {
            __weak typeof(self) weakSelf = self;
            MHKLoadImage(photoURL, ^(UIImage *image) {
                typeof(self) strongSelf = weakSelf;
                if (strongSelf) strongSelf->_photo.image = image;
            });
        }
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    _colors.frame = self.bounds;
    _wash.frame = self.bounds;
    [CATransaction commit];
    _photo.frame = self.bounds;
    [self.layer insertSublayer:_wash above:_photo.layer];
}

@end
