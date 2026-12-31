#import "MHKUI.h"
#import "MHKJSON.h"

static UIFont *scaled(CGFloat size, UIFontWeight weight, UIFontTextStyle style) {
    return [[UIFontMetrics metricsForTextStyle:style] scaledFontForFont:[UIFont systemFontOfSize:size weight:weight] maximumPointSize:size * 1.8];
}

@implementation MHKUI

+ (UILabel *)label:(NSString *)text size:(CGFloat)size weight:(UIFontWeight)weight color:(UIColor *)color {
    UILabel *l = [UILabel new];
    l.text = text ?: @"";
    l.numberOfLines = 0;
    l.textColor = color;
    l.font = scaled(size, weight, size >= 20 ? UIFontTextStyleTitle2 : UIFontTextStyleBody);
    l.adjustsFontForContentSizeCategory = YES;
    l.lineBreakMode = NSLineBreakByWordWrapping;
    return l;
}

+ (UILabel *)h1:(NSString *)text t:(MHKTokens *)t {
    UILabel *l = [self label:text size:26 weight:UIFontWeightBold color:[t color:@"text"]];
    l.accessibilityTraits |= UIAccessibilityTraitHeader;
    return l;
}

+ (UILabel *)h2:(NSString *)text t:(MHKTokens *)t {
    UILabel *l = [self label:text size:21 weight:UIFontWeightBold color:[t color:@"text"]];
    l.accessibilityTraits |= UIAccessibilityTraitHeader;
    return l;
}

+ (UILabel *)h3:(NSString *)text t:(MHKTokens *)t {
    return [self label:text size:17 weight:UIFontWeightSemibold color:[t color:@"text"]];
}

+ (UILabel *)body:(NSString *)text t:(MHKTokens *)t {
    return [self label:text size:16 weight:UIFontWeightRegular color:[t color:@"text"]];
}

+ (UILabel *)muted:(NSString *)text t:(MHKTokens *)t {
    return [self label:text size:16 weight:UIFontWeightRegular color:[t color:@"muted"]];
}

+ (UILabel *)small:(NSString *)text t:(MHKTokens *)t {
    return [self label:text size:14 weight:UIFontWeightRegular color:[t color:@"muted"]];
}

+ (UIButton *)button:(NSString *)title style:(MHKButtonStyle)style t:(MHKTokens *)t action:(MHKAction)action {
    return [self button:title icon:nil style:style small:NO t:t action:action];
}

+ (UIButton *)button:(NSString *)title icon:(NSString *)icon style:(MHKButtonStyle)style small:(BOOL)small t:(MHKTokens *)t action:(MHKAction)action {
    UIButtonConfiguration *c = [UIButtonConfiguration filledButtonConfiguration];
    UIColor *bg = UIColor.clearColor, *fg = [t color:@"text"], *stroke = nil;
    switch (style) {
        case MHKButtonPrimary:
            bg = [t color:@"primary"];
            fg = [t color:@"onPrimary"];
            break;
        case MHKButtonSecondary:
            bg = [t color:@"primarySoft"];
            fg = [t color:@"link"];
            stroke = [t color:@"border"];
            break;
        case MHKButtonGhost:
            bg = UIColor.clearColor;
            fg = [t color:@"link"];
            stroke = [t color:@"border"];
            break;
        case MHKButtonOnDark:
            bg = [UIColor colorWithWhite:1 alpha:0.12];
            fg = UIColor.whiteColor;
            stroke = [UIColor colorWithWhite:1 alpha:0.7];
            break;
        case MHKButtonDanger:
            bg = [t color:@"danger"];
            fg = UIColor.whiteColor;
            break;
    }
    c.baseBackgroundColor = bg;
    c.baseForegroundColor = fg;
    c.cornerStyle = UIButtonConfigurationCornerStyleFixed;
    c.background.cornerRadius = small ? 10 : 12;
    if (stroke) {
        c.background.strokeColor = stroke;
        c.background.strokeWidth = 1;
    }
    c.contentInsets = small ? NSDirectionalEdgeInsetsMake(8, 12, 8, 12) : NSDirectionalEdgeInsetsMake(14, 18, 14, 18);
    c.title = title;
    UIFont *font = scaled(small ? 15 : 17, UIFontWeightSemibold, UIFontTextStyleBody);
    c.titleTextAttributesTransformer = ^NSDictionary<NSAttributedStringKey, id> *(NSDictionary<NSAttributedStringKey, id> *in) {
        NSMutableDictionary *out = [in mutableCopy];
        out[NSFontAttributeName] = font;
        return out;
    };
    c.titleLineBreakMode = NSLineBreakByWordWrapping;
    if (icon.length) {
        c.image = [self icon:icon size:small ? 14 : 16];
        c.imagePadding = 8;
        c.imagePlacement = [icon isEqualToString:@"arrow-right"] ? NSDirectionalRectEdgeTrailing : NSDirectionalRectEdgeLeading;
    }
    UIButton *b = [UIButton buttonWithConfiguration:c primaryAction:nil];
    if (action) {
        MHKAction copy = [action copy];
        [b addAction:[UIAction actionWithHandler:^(__kindof UIAction *a) {
            copy();
        }] forControlEvents:UIControlEventPrimaryActionTriggered];
    }
    b.accessibilityLabel = title;
    if (!small) [b.heightAnchor constraintGreaterThanOrEqualToConstant:48].active = YES;
    return b;
}

+ (void)setBusy:(BOOL)busy button:(UIButton *)button {
    UIButtonConfiguration *c = button.configuration;
    c.showsActivityIndicator = busy;
    button.configuration = c;
    button.userInteractionEnabled = !busy;
    button.accessibilityValue = busy ? @"Please wait" : nil;
}

+ (UIStackView *)vstack:(NSArray<UIView *> *)views spacing:(CGFloat)spacing {
    UIStackView *s = [[UIStackView alloc] initWithArrangedSubviews:views];
    s.axis = UILayoutConstraintAxisVertical;
    s.spacing = spacing;
    s.alignment = UIStackViewAlignmentFill;
    return s;
}

+ (UIStackView *)hstack:(NSArray<UIView *> *)views spacing:(CGFloat)spacing {
    UIStackView *s = [[UIStackView alloc] initWithArrangedSubviews:views];
    s.axis = UILayoutConstraintAxisHorizontal;
    s.spacing = spacing;
    s.alignment = UIStackViewAlignmentCenter;
    return s;
}

+ (UIStackView *)grid:(NSArray<UIView *> *)views perRow:(NSInteger)perRow spacing:(CGFloat)spacing {
    NSMutableArray *rows = [NSMutableArray array];
    for (NSUInteger i = 0; i < views.count; i += perRow) {
        NSMutableArray *row = [[views subarrayWithRange:NSMakeRange(i, MIN((NSUInteger)perRow, views.count - i))] mutableCopy];
        while ((NSInteger)row.count < perRow) [row addObject:[UIView new]];
        UIStackView *h = [self hstack:row spacing:spacing];
        h.distribution = UIStackViewDistributionFillEqually;
        h.alignment = UIStackViewAlignmentFill;
        [rows addObject:h];
    }
    return [self vstack:rows spacing:spacing];
}

+ (UIView *)boxed:(NSArray<UIView *> *)views background:(UIColor *)bg border:(UIColor *)border radius:(CGFloat)radius inset:(CGFloat)inset spacing:(CGFloat)spacing {
    UIView *box = [UIView new];
    box.backgroundColor = bg;
    box.layer.cornerRadius = radius;
    box.layer.cornerCurve = kCACornerCurveContinuous;
    if (border) {
        box.layer.borderWidth = 1;
        box.layer.borderColor = border.CGColor;
    }
    UIStackView *s = [self vstack:views spacing:spacing];
    s.translatesAutoresizingMaskIntoConstraints = NO;
    [box addSubview:s];
    [NSLayoutConstraint activateConstraints:@[
        [s.topAnchor constraintEqualToAnchor:box.topAnchor constant:inset],
        [s.bottomAnchor constraintEqualToAnchor:box.bottomAnchor constant:-inset],
        [s.leadingAnchor constraintEqualToAnchor:box.leadingAnchor constant:inset],
        [s.trailingAnchor constraintEqualToAnchor:box.trailingAnchor constant:-inset],
    ]];
    return box;
}

+ (UIView *)card:(NSArray<UIView *> *)views t:(MHKTokens *)t {
    return [self boxed:views background:[t color:@"card"] border:[t color:@"border"] radius:16 inset:18 spacing:12];
}

+ (UIView *)surfaceCard:(NSArray<UIView *> *)views t:(MHKTokens *)t {
    return [self boxed:views background:[t color:@"surface"] border:[t color:@"border"] radius:16 inset:18 spacing:12];
}

+ (UIView *)section:(NSArray<UIView *> *)views background:(UIColor *)background {
    UIView *band = [UIView new];
    band.backgroundColor = background ?: UIColor.clearColor;
    UIStackView *s = [self vstack:views spacing:14];
    s.translatesAutoresizingMaskIntoConstraints = NO;
    [band addSubview:s];
    [NSLayoutConstraint activateConstraints:@[
        [s.topAnchor constraintEqualToAnchor:band.topAnchor constant:28],
        [s.bottomAnchor constraintEqualToAnchor:band.bottomAnchor constant:-28],
        [s.leadingAnchor constraintEqualToAnchor:band.layoutMarginsGuide.leadingAnchor constant:0],
        [s.trailingAnchor constraintEqualToAnchor:band.layoutMarginsGuide.trailingAnchor constant:0],
    ]];
    band.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(0, 20, 0, 20);
    band.insetsLayoutMarginsFromSafeArea = YES;
    return band;
}

+ (UIView *)alert:(NSString *)text tone:(MHKTone)tone t:(MHKTokens *)t {
    BOOL error = tone == MHKToneError;
    UILabel *l = [self label:text size:15 weight:UIFontWeightRegular color:error ? [t color:@"dangerText"] : [t color:@"text"]];
    UIImageView *icon = [self iconView:error ? @"alert-triangle" : @"info" size:16 color:error ? [t color:@"dangerText"] : [t color:@"link"]];
    [icon setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    UIStackView *row = [self hstack:@[icon, l] spacing:10];
    row.alignment = UIStackViewAlignmentFirstBaseline;
    UIView *box = [self boxed:@[row] background:error ? [t color:@"dangerSurface"] : [t color:@"primarySoft"]
                       border:error ? [t color:@"danger"] : [t color:@"border"] radius:12 inset:12 spacing:0];
    box.accessibilityElements = @[l];
    l.accessibilityTraits |= UIAccessibilityTraitUpdatesFrequently;
    return box;
}

+ (UIView *)badge:(NSString *)text tone:(MHKTone)tone t:(MHKTokens *)t {
    NSString *bg = @"surface", *fg = @"text", *border = @"border";
    if (tone == MHKToneWait) { bg = @"waitBg"; fg = @"waitText"; border = @"waitBorder"; }
    if (tone == MHKToneLive) { bg = @"liveBg"; fg = @"liveText"; border = @"liveBorder"; }
    if (tone == MHKToneError) { bg = @"dangerSurface"; fg = @"dangerText"; border = @"danger"; }
    UILabel *l = [self label:text size:13 weight:UIFontWeightSemibold color:[t color:fg]];
    UIView *pill = [self boxed:@[l] background:[t color:bg] border:[t color:border] radius:999 inset:0 spacing:0];
    pill.layer.cornerRadius = 12;
    for (NSLayoutConstraint *c in pill.constraints) {
        if (c.firstAttribute == NSLayoutAttributeLeading || c.firstAttribute == NSLayoutAttributeTrailing) c.constant = c.firstAttribute == NSLayoutAttributeLeading ? 10 : -10;
        if (c.firstAttribute == NSLayoutAttributeTop || c.firstAttribute == NSLayoutAttributeBottom) c.constant = c.firstAttribute == NSLayoutAttributeTop ? 4 : -4;
    }
    UIView *rest = [UIView new];
    [rest setContentHuggingPriority:UILayoutPriorityDefaultLow - 1 forAxis:UILayoutConstraintAxisHorizontal];
    [pill setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    UIStackView *row = [self hstack:@[pill, rest] spacing:0];
    row.accessibilityElements = @[l];
    return row;
}

+ (UIView *)keyValue:(NSArray<NSArray<NSString *> *> *)rows t:(MHKTokens *)t {
    NSMutableArray *lines = [NSMutableArray array];
    for (NSArray<NSString *> *pair in rows) {
        UILabel *k = [self label:pair.firstObject size:15 weight:UIFontWeightRegular color:[t color:@"muted"]];
        UILabel *v = [self label:pair.count > 1 ? pair[1] : @"" size:15 weight:UIFontWeightSemibold color:[t color:@"text"]];
        v.textAlignment = NSTextAlignmentRight;
        [k setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
        [k setContentCompressionResistancePriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
        UIStackView *row = [self hstack:@[k, v] spacing:12];
        row.alignment = UIStackViewAlignmentFirstBaseline;
        row.isAccessibilityElement = YES;
        row.accessibilityLabel = [NSString stringWithFormat:@"%@: %@", pair.firstObject, pair.count > 1 ? pair[1] : @""];
        [lines addObject:row];
    }
    return [self vstack:lines spacing:8];
}

+ (UIView *)listRow:(NSString *)title subtitle:(NSString *)subtitle right:(NSArray<UIView *> *)right t:(MHKTokens *)t {
    NSMutableArray *views = [NSMutableArray arrayWithObject:[self h3:title t:t]];
    if (subtitle.length) [views addObject:[self small:subtitle t:t]];
    if (right.count) {
        UIStackView *actions = [self grid:right perRow:right.count > 2 ? 2 : (NSInteger)right.count spacing:8];
        [views addObject:actions];
    }
    return [self boxed:views background:[t color:@"card"] border:[t color:@"border"] radius:12 inset:14 spacing:6];
}

+ (UIView *)navRow:(NSString *)title subtitle:(NSString *)subtitle icon:(NSString *)icon t:(MHKTokens *)t action:(MHKAction)action {
    NSMutableArray *texts = [NSMutableArray arrayWithObject:[self label:title size:16 weight:UIFontWeightSemibold color:[t color:@"text"]]];
    if (subtitle.length) [texts addObject:[self small:subtitle t:t]];
    UIStackView *textStack = [self vstack:texts spacing:2];
    UIImageView *chevron = [self iconView:@"chevron-right" size:14 color:[t color:@"muted"]];
    [chevron setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    NSMutableArray *parts = [NSMutableArray array];
    if (icon.length) [parts addObject:[self tile:icon t:t]];
    [parts addObjectsFromArray:@[textStack, chevron]];
    UIStackView *row = [self hstack:parts spacing:12];
    UIControl *control = [UIControl new];
    row.userInteractionEnabled = NO;
    row.translatesAutoresizingMaskIntoConstraints = NO;
    [control addSubview:row];
    control.backgroundColor = [t color:@"card"];
    control.layer.cornerRadius = 12;
    control.layer.borderWidth = 1;
    control.layer.borderColor = [t color:@"border"].CGColor;
    [NSLayoutConstraint activateConstraints:@[
        [row.topAnchor constraintEqualToAnchor:control.topAnchor constant:12],
        [row.bottomAnchor constraintEqualToAnchor:control.bottomAnchor constant:-12],
        [row.leadingAnchor constraintEqualToAnchor:control.leadingAnchor constant:12],
        [row.trailingAnchor constraintEqualToAnchor:control.trailingAnchor constant:-12],
    ]];
    MHKAction copy = [action copy];
    [control addAction:[UIAction actionWithHandler:^(__kindof UIAction *a) {
        copy();
    }] forControlEvents:UIControlEventTouchUpInside];
    control.isAccessibilityElement = YES;
    control.accessibilityTraits = UIAccessibilityTraitButton;
    control.accessibilityLabel = title;
    control.accessibilityHint = subtitle;
    return control;
}

+ (UIView *)loading:(NSString *)text t:(MHKTokens *)t {
    UIActivityIndicatorView *spinner = [[UIActivityIndicatorView alloc] initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleMedium];
    spinner.color = [t color:@"muted"];
    [spinner startAnimating];
    UIStackView *row = [self hstack:@[spinner, [self muted:text t:t]] spacing:10];
    row.alignment = UIStackViewAlignmentCenter;
    return row;
}

+ (UIView *)iconTile:(NSString *)icon t:(MHKTokens *)t {
    UIView *tile = [self tile:icon t:t];
    UIView *wrap = [self hstack:@[tile, [UIView new]] spacing:0];
    [tile setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    return wrap;
}

+ (UIView *)tile:(NSString *)icon t:(MHKTokens *)t {
    UIView *tile = [UIView new];
    tile.backgroundColor = [t color:@"primarySoft"];
    tile.layer.cornerRadius = 12;
    UIImageView *iv = [self iconView:icon size:20 color:[t color:@"link"]];
    iv.translatesAutoresizingMaskIntoConstraints = NO;
    [tile addSubview:iv];
    tile.translatesAutoresizingMaskIntoConstraints = NO;
    [NSLayoutConstraint activateConstraints:@[
        [tile.widthAnchor constraintEqualToConstant:44],
        [tile.heightAnchor constraintEqualToConstant:44],
        [iv.centerXAnchor constraintEqualToAnchor:tile.centerXAnchor],
        [iv.centerYAnchor constraintEqualToAnchor:tile.centerYAnchor],
    ]];
    [tile setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    [tile setContentCompressionResistancePriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    return tile;
}

+ (UIView *)stepNumber:(NSInteger)n t:(MHKTokens *)t {
    UILabel *l = [self label:[NSString stringWithFormat:@"%ld", (long)n] size:16 weight:UIFontWeightBold color:[t color:@"onPrimary"]];
    l.textAlignment = NSTextAlignmentCenter;
    l.backgroundColor = [t color:@"primary"];
    l.layer.cornerRadius = 17;
    l.layer.masksToBounds = YES;
    l.translatesAutoresizingMaskIntoConstraints = NO;
    [NSLayoutConstraint activateConstraints:@[[l.widthAnchor constraintEqualToConstant:34], [l.heightAnchor constraintEqualToConstant:34]]];
    return [self hstack:@[l, [UIView new]] spacing:0];
}

+ (UIView *)pulse:(MHKTokens *)t {
    NSMutableArray *dots = [NSMutableArray array];
    for (int i = 0; i < 3; i++) {
        UIView *dot = [UIView new];
        dot.backgroundColor = [t color:@"primary"];
        dot.layer.cornerRadius = 6;
        dot.translatesAutoresizingMaskIntoConstraints = NO;
        [NSLayoutConstraint activateConstraints:@[[dot.widthAnchor constraintEqualToConstant:12], [dot.heightAnchor constraintEqualToConstant:12]]];
        CABasicAnimation *a = [CABasicAnimation animationWithKeyPath:@"opacity"];
        a.fromValue = @1;
        a.toValue = @0.25;
        a.duration = 0.7;
        a.autoreverses = YES;
        a.repeatCount = HUGE_VALF;
        a.beginTime = CACurrentMediaTime() + i * 0.23;
        [dot.layer addAnimation:a forKey:@"pulse"];
        [dots addObject:dot];
    }
    [dots addObject:[UIView new]];
    UIStackView *row = [self hstack:dots spacing:8];
    row.isAccessibilityElement = YES;
    row.accessibilityLabel = @"Waiting";
    return row;
}

+ (UIView *)spacer:(CGFloat)height {
    UIView *v = [UIView new];
    [v.heightAnchor constraintEqualToConstant:height].active = YES;
    return v;
}

+ (NSString *)symbolFor:(NSString *)feather {
    static NSDictionary *map;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        map = @{
            @"activity": @"waveform.path.ecg", @"alert-triangle": @"exclamationmark.triangle.fill", @"arrow-right": @"arrow.right",
            @"award": @"rosette", @"bar-chart-2": @"chart.bar", @"bell": @"bell", @"book": @"book.closed", @"book-open": @"book",
            @"briefcase": @"briefcase", @"calendar": @"calendar", @"camera": @"camera", @"check": @"checkmark",
            @"chevron-right": @"chevron.right", @"clipboard": @"list.clipboard", @"clock": @"clock", @"code": @"chevron.left.forwardslash.chevron.right",
            @"coffee": @"cup.and.saucer", @"compass": @"safari", @"cpu": @"cpu", @"credit-card": @"creditcard", @"droplet": @"drop",
            @"edit-3": @"pencil", @"eye": @"eye", @"file-text": @"doc.text", @"film": @"film", @"gift": @"gift",
            @"git-branch": @"arrow.triangle.branch", @"globe": @"globe", @"headphones": @"headphones", @"heart": @"heart",
            @"home": @"house", @"image": @"photo", @"info": @"info.circle.fill", @"key": @"key", @"layers": @"square.stack.3d.up",
            @"lock": @"lock", @"map": @"map", @"map-pin": @"mappin.and.ellipse", @"message-circle": @"message", @"mic": @"mic",
            @"minus": @"minus", @"monitor": @"display", @"moon": @"moon", @"music": @"music.note", @"play-circle": @"play.circle",
            @"plus": @"plus", @"plus-square": @"plus.square", @"radio": @"dot.radiowaves.left.and.right", @"refresh-cw": @"arrow.clockwise",
            @"scissors": @"scissors", @"settings": @"gearshape", @"share-2": @"square.and.arrow.up", @"shield": @"shield",
            @"shopping-bag": @"bag", @"sliders": @"slider.horizontal.3", @"smartphone": @"iphone", @"smile": @"face.smiling",
            @"star": @"star", @"sun": @"sun.max", @"sunrise": @"sunrise", @"target": @"target", @"trending-up": @"chart.line.uptrend.xyaxis",
            @"umbrella": @"umbrella", @"user": @"person", @"user-check": @"person.badge.shield.checkmark", @"users": @"person.2",
            @"video": @"video", @"wind": @"wind", @"zap": @"bolt", @"server": @"server.rack",
        };
    });
    return map[feather] ?: @"checkmark.circle";
}

+ (UIImage *)icon:(NSString *)feather size:(CGFloat)size {
    UIImageSymbolConfiguration *c = [UIImageSymbolConfiguration configurationWithPointSize:size weight:UIImageSymbolWeightSemibold];
    return [UIImage systemImageNamed:[self symbolFor:feather] withConfiguration:c] ?: [UIImage systemImageNamed:@"circle" withConfiguration:c];
}

+ (UIImageView *)iconView:(NSString *)feather size:(CGFloat)size color:(UIColor *)color {
    UIImageView *iv = [[UIImageView alloc] initWithImage:[self icon:feather size:size]];
    iv.tintColor = color;
    iv.contentMode = UIViewContentModeScaleAspectFit;
    iv.isAccessibilityElement = NO;
    return iv;
}

+ (UIButton *)chip:(NSString *)label sub:(NSString *)sub selected:(BOOL)selected disabled:(BOOL)disabled t:(MHKTokens *)t action:(MHKAction)action {
    UIButtonConfiguration *c = [UIButtonConfiguration filledButtonConfiguration];
    c.baseBackgroundColor = selected ? [t color:@"primary"] : [t color:@"card"];
    c.baseForegroundColor = selected ? [t color:@"onPrimary"] : [t color:@"text"];
    c.background.strokeColor = selected ? [t color:@"primary"] : [t color:@"border"];
    c.background.strokeWidth = 1;
    c.cornerStyle = UIButtonConfigurationCornerStyleFixed;
    c.background.cornerRadius = 10;
    c.contentInsets = NSDirectionalEdgeInsetsMake(10, 6, 10, 6);
    c.titleAlignment = UIButtonConfigurationTitleAlignmentCenter;
    NSMutableDictionary *attrs = [@{NSFontAttributeName: scaled(16, UIFontWeightSemibold, UIFontTextStyleBody)} mutableCopy];
    if (disabled) attrs[NSStrikethroughStyleAttributeName] = @(NSUnderlineStyleSingle);
    c.attributedTitle = [[NSAttributedString alloc] initWithString:label attributes:attrs];
    if (sub.length) {
        c.attributedSubtitle = [[NSAttributedString alloc] initWithString:sub attributes:@{NSFontAttributeName: scaled(13, UIFontWeightRegular, UIFontTextStyleCaption1)}];
    }
    UIButton *b = [UIButton buttonWithConfiguration:c primaryAction:nil];
    b.enabled = !disabled;
    if (disabled) b.alpha = 0.5;
    MHKAction copy = [action copy];
    [b addAction:[UIAction actionWithHandler:^(__kindof UIAction *a) {
        copy();
    }] forControlEvents:UIControlEventPrimaryActionTriggered];
    b.accessibilityLabel = sub.length ? [NSString stringWithFormat:@"%@ %@%@", sub, label, disabled ? @", taken" : @""] : [label stringByAppendingString:disabled ? @", taken" : @""];
    if (selected) b.accessibilityTraits |= UIAccessibilityTraitSelected;
    return b;
}

@end

@implementation MHKField

- (instancetype)initWithLabel:(NSString *)label {
    if ((self = [super initWithFrame:CGRectZero])) {
        _label = [MHKUI label:label size:14 weight:UIFontWeightSemibold color:UIColor.labelColor];
        _textField = [UITextField new];
        _textField.borderStyle = UITextBorderStyleNone;
        _textField.layer.cornerRadius = 12;
        _textField.layer.borderWidth = 1;
        _textField.font = scaled(17, UIFontWeightRegular, UIFontTextStyleBody);
        _textField.adjustsFontForContentSizeCategory = YES;
        _textField.leftView = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 14, 10)];
        _textField.leftViewMode = UITextFieldViewModeAlways;
        _textField.rightView = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 14, 10)];
        _textField.rightViewMode = UITextFieldViewModeAlways;
        _textField.accessibilityLabel = label;
        _textField.delegate = self;
        [_textField.heightAnchor constraintGreaterThanOrEqualToConstant:48].active = YES;
        UIStackView *s = [MHKUI vstack:@[_label, _textField] spacing:6];
        s.translatesAutoresizingMaskIntoConstraints = NO;
        [self addSubview:s];
        [NSLayoutConstraint activateConstraints:@[
            [s.topAnchor constraintEqualToAnchor:self.topAnchor],
            [s.bottomAnchor constraintEqualToAnchor:self.bottomAnchor],
            [s.leadingAnchor constraintEqualToAnchor:self.leadingAnchor],
            [s.trailingAnchor constraintEqualToAnchor:self.trailingAnchor],
        ]];
        _label.isAccessibilityElement = NO;
    }
    return self;
}

- (NSString *)text { return self.textField.text ?: @""; }
- (void)setText:(NSString *)text { self.textField.text = text; }

- (void)applyTokens:(MHKTokens *)t {
    self.label.textColor = [t color:@"text"];
    self.textField.textColor = [t color:@"text"];
    self.textField.backgroundColor = [t color:@"card"];
    self.textField.layer.borderColor = [t color:@"border"].CGColor;
    self.textField.tintColor = [t color:@"link"];
}

- (BOOL)textFieldShouldReturn:(UITextField *)textField {
    if (self.onReturn) self.onReturn();
    else [textField resignFirstResponder];
    return YES;
}

- (BOOL)textField:(UITextField *)textField shouldChangeCharactersInRange:(NSRange)range replacementString:(NSString *)string {
    if (self.maxLength <= 0) return YES;
    return (NSInteger)(textField.text.length - range.length + string.length) <= self.maxLength;
}

@end

@implementation MHKStepperView {
    UILabel *_valueLabel;
    UIButton *_minus, *_plus;
    NSString *_title;
}

- (instancetype)initWithLabel:(NSString *)label t:(MHKTokens *)t {
    if ((self = [super initWithFrame:CGRectZero])) {
        _title = [label copy];
        _minimum = NSIntegerMin;
        _maximum = NSIntegerMax;
        _step = 1;
        __weak typeof(self) weakSelf = self;
        _minus = [MHKUI button:@"" icon:@"minus" style:MHKButtonGhost small:YES t:t action:^{ [weakSelf nudge:-1]; }];
        _plus = [MHKUI button:@"" icon:@"plus" style:MHKButtonGhost small:YES t:t action:^{ [weakSelf nudge:1]; }];
        _minus.accessibilityLabel = [@"Less: " stringByAppendingString:label];
        _plus.accessibilityLabel = [@"More: " stringByAppendingString:label];
        for (UIButton *b in @[_minus, _plus]) {
            [NSLayoutConstraint activateConstraints:@[[b.widthAnchor constraintEqualToConstant:48], [b.heightAnchor constraintEqualToConstant:44]]];
        }
        _valueLabel = [MHKUI label:@"" size:18 weight:UIFontWeightBold color:[t color:@"text"]];
        _valueLabel.textAlignment = NSTextAlignmentCenter;
        [_valueLabel.widthAnchor constraintGreaterThanOrEqualToConstant:72].active = YES;
        UIStackView *row = [MHKUI hstack:@[_minus, _valueLabel, _plus, [UIView new]] spacing:10];
        UIStackView *s = [MHKUI vstack:@[[MHKUI label:label size:14 weight:UIFontWeightSemibold color:[t color:@"text"]], row] spacing:6];
        s.translatesAutoresizingMaskIntoConstraints = NO;
        [self addSubview:s];
        [NSLayoutConstraint activateConstraints:@[
            [s.topAnchor constraintEqualToAnchor:self.topAnchor],
            [s.bottomAnchor constraintEqualToAnchor:self.bottomAnchor],
            [s.leadingAnchor constraintEqualToAnchor:self.leadingAnchor],
            [s.trailingAnchor constraintEqualToAnchor:self.trailingAnchor],
        ]];
        self.isAccessibilityElement = NO;
        _valueLabel.accessibilityTraits = UIAccessibilityTraitAdjustable;
        [self refresh];
    }
    return self;
}

- (void)setValue:(NSInteger)value {
    _value = value;
    [self refresh];
}

- (void)setDisplay:(NSString *(^)(NSInteger))display {
    _display = [display copy];
    [self refresh];
}

- (void)setMinimum:(NSInteger)minimum { _minimum = minimum; [self refresh]; }
- (void)setMaximum:(NSInteger)maximum { _maximum = maximum; [self refresh]; }

- (void)nudge:(NSInteger)direction {
    NSInteger next = MAX(self.minimum, MIN(self.maximum, self.value + direction * self.step));
    if (next == self.value) return;
    self.value = next;
    if (self.onChange) self.onChange(next);
}

- (void)refresh {
    _valueLabel.text = self.display ? self.display(self.value) : [NSString stringWithFormat:@"%ld", (long)self.value];
    _valueLabel.accessibilityLabel = _title;
    _valueLabel.accessibilityValue = _valueLabel.text;
    _minus.enabled = self.value - self.step >= self.minimum;
    _plus.enabled = self.value + self.step <= self.maximum;
    _minus.alpha = _minus.enabled ? 1 : 0.4;
    _plus.alpha = _plus.enabled ? 1 : 0.4;
}

@end
