// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
// theme's two feature sections and "How it works" (the web kit's home page), this device's bookings, and the shop for
// use cases that sell.
#import "MHKScreens.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKHeroView.h"
#import "MHKJSON.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"
#import "MHKShopPanel.h"

@implementation MHKHomeScreen {
    MHKShopPanel *_shop;
    UIView *_howSection;
    NSString *_shopFor;
}

- (instancetype)initWithState:(MHKAppState *)state {
    if ((self = [super initWithState:state])) self.padded = NO;
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.navigationItem.backButtonDisplayMode = UINavigationItemBackButtonDisplayModeMinimal;
    UIBarButtonItem *settings = [[UIBarButtonItem alloc] initWithImage:[MHKUI icon:@"settings" size:17] style:UIBarButtonItemStylePlain target:self action:@selector(openSettings)];
    settings.accessibilityLabel = @"Settings";
    UIBarButtonItem *host = [[UIBarButtonItem alloc] initWithImage:[MHKUI icon:@"user" size:17] style:UIBarButtonItemStylePlain target:self action:@selector(openHost)];
    host.accessibilityLabel = @"Host dashboard";
    self.navigationItem.rightBarButtonItems = @[settings, host];
}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self setNeedsRender];
    [_shop refreshOrders];
}

- (void)appDidBecomeActive {
    [self.state refreshServer:nil];
    [_shop appDidBecomeActive];
}

- (void)openSettings { [self push:[[MHKSettingsScreen alloc] initWithState:self.state]]; }
- (void)openHost { [self push:[[MHKHostScreen alloc] initWithState:self.state]]; }

- (void)go:(NSString *)target {
    if ([target isEqualToString:@"/book"]) [self push:[[MHKBookScreen alloc] initWithState:self.state]];
    else [self openHost];
}

- (void)render {
    MHKAppState *s = self.state;
    MHKTokens *t = self.t;
    MHKHomeModel *m = MHKHomeModelMake(s.kit, s.payments);
    NSDictionary *u = s.useCase;
    self.title = s.appName;
    __weak typeof(self) weakSelf = self;

    // Hero.
    NSMutableArray *hero = [NSMutableArray array];
    if ([s.mode isEqualToString:@"demo"]) {
        UIView *dot = [UIView new];
        dot.backgroundColor = [t color:@"kicker"];
        dot.layer.cornerRadius = 4;
        [NSLayoutConstraint activateConstraints:@[[dot.widthAnchor constraintEqualToConstant:8], [dot.heightAnchor constraintEqualToConstant:8]]];
        UILabel *ribbonText = [MHKUI label:@"Demo mode: sample data and a 10-minute test meeting" size:13 weight:UIFontWeightRegular color:UIColor.whiteColor];
        UIStackView *ribbon = [MHKUI hstack:@[dot, ribbonText] spacing:8];
        UIView *pill = [UIView new];
        pill.backgroundColor = [UIColor colorWithWhite:1 alpha:0.14];
        pill.layer.cornerRadius = 14;
        pill.layer.borderWidth = 1;
        pill.layer.borderColor = [UIColor colorWithWhite:1 alpha:0.3].CGColor;
        ribbon.translatesAutoresizingMaskIntoConstraints = NO;
        [pill addSubview:ribbon];
        [NSLayoutConstraint activateConstraints:@[
            [ribbon.topAnchor constraintEqualToAnchor:pill.topAnchor constant:5],
            [ribbon.bottomAnchor constraintEqualToAnchor:pill.bottomAnchor constant:-5],
            [ribbon.leadingAnchor constraintEqualToAnchor:pill.leadingAnchor constant:12],
            [ribbon.trailingAnchor constraintEqualToAnchor:pill.trailingAnchor constant:-12],
        ]];
        [hero addObject:[MHKUI hstack:@[pill, [UIView new]] spacing:0]];
    }
    UILabel *kicker = [MHKUI label:m.kicker size:13 weight:UIFontWeightBold color:[t color:@"kicker"]];
    kicker.attributedText = [[NSAttributedString alloc] initWithString:m.kicker attributes:@{NSKernAttributeName: @1.6, NSFontAttributeName: kicker.font, NSForegroundColorAttributeName: [t color:@"kicker"]}];
    UILabel *title = [MHKUI label:m.title size:34 weight:UIFontWeightHeavy color:UIColor.whiteColor];
    title.accessibilityTraits |= UIAccessibilityTraitHeader;
    [hero addObjectsFromArray:@[kicker, title, [MHKUI label:m.lead size:17 weight:UIFontWeightRegular color:MHKColor(@"#f1f5f9")]]];
    [hero addObject:[MHKUI button:m.cta icon:@"arrow-right" style:MHKButtonPrimary small:NO t:t action:^{ [weakSelf go:m.ctaTarget]; }]];
    [hero addObject:[MHKUI button:@"How it works" style:MHKButtonOnDark t:t action:^{ [weakSelf scrollToHow]; }]];
    [self.stack addArrangedSubview:[[MHKHeroView alloc] initWithColors:MHKHeroGradient(MHKDict(s.theme[@"colors"])) photoURL:MHKPhotoURL(s.theme, s.apiBase) content:hero]];

    // Problems and this device's bookings.
    NSMutableArray *top = [NSMutableArray array];
    if ([s.server isEqualToString:@"unreachable"]) {
        [top addObject:[MHKProblems serverUnreachable:s.serverError apiBase:s.apiBase t:t retry:^{ [weakSelf.state refreshServer:nil]; } settings:^{ [weakSelf openSettings]; }]];
    } else if ([s.server isEqualToString:@"error"] && s.serverError) {
        [top addObject:[MHKUI alert:s.serverError.message tone:MHKToneError t:t]];
    }
    NSMutableArray *recent = [NSMutableArray array];
    NSDate *hourAgo = [NSDate dateWithTimeIntervalSinceNow:-3600];
    for (NSDictionary *b in s.store.bookings) {
        NSDate *start = MHKParseISO(b[@"startsAt"]);
        if (start && [[start dateByAddingTimeInterval:MHKNum(b[@"durationMin"], 30) * 60] compare:hourAgo] == NSOrderedDescending) [recent addObject:b];
    }
    if (recent.count) {
        NSMutableArray *rows = [NSMutableArray arrayWithObject:[MHKUI h2:[NSString stringWithFormat:@"Your %@", MHKNounPlural(u)] t:t]];
        for (NSDictionary *b in recent) {
            NSString *bookingId = MHKStr(b[@"id"]);
            [rows addObject:[MHKUI navRow:MHKStr(b[@"title"]) subtitle:MHKFormatTime(b[@"startsAt"], nil) icon:@"calendar" t:t action:^{
                typeof(self) me = weakSelf;
                if (me) [me push:[[MHKWaitingScreen alloc] initWithState:me.state bookingId:bookingId token:nil]];
            }]];
        }
        [top addObject:[MHKUI card:rows t:t]];
    }
    if (top.count) [self.stack addArrangedSubview:[MHKUI section:top background:nil]];

    // The shop (live shopping, fundraising).
    if (m.shop) {
        NSString *key = MHKStr(u[@"key"]);
        if (!_shop || ![_shopFor isEqualToString:key]) {
            _shop = [[MHKShopPanel alloc] initWithState:s tokens:^MHKTokens * { return weakSelf.t ?: weakSelf.state.tokens.light; }];
            _shopFor = key;
            NSDictionary *buyer = nil;
            for (NSDictionary *b in s.store.bookings) if (MHKStrOrNil(b[@"name"]) || MHKStrOrNil(b[@"email"])) { buyer = b; break; }
            [_shop prefillName:buyer[@"name"] email:buyer[@"email"]];
            [_shop load];
        } else {
            [_shop render];
        }
        [self.stack addArrangedSubview:[MHKUI section:@[_shop.view] background:nil]];
    } else {
        _shop = nil;
    }

    // The theme's features.
    NSMutableArray *features = [NSMutableArray arrayWithObjects:[MHKUI h2:m.featuresTitle t:t], [MHKUI muted:m.featuresText t:t], nil];
    for (MHKTile *f in m.features) {
        [features addObject:[MHKUI card:@[[MHKUI iconTile:f[@"icon"] t:t], [MHKUI h3:f[@"title"] t:t], [MHKUI muted:f[@"text"] t:t]] t:t]];
    }
    [self.stack addArrangedSubview:[MHKUI section:features background:[t color:@"surface"]]];

    // How it works.
    NSMutableArray *how = [NSMutableArray arrayWithObjects:[MHKUI h2:@"How it works" t:t], [MHKUI muted:m.howText t:t], nil];
    [m.steps enumerateObjectsUsingBlock:^(MHKTile *step, NSUInteger i, BOOL *stop) {
        [how addObject:[MHKUI card:@[[MHKUI stepNumber:(NSInteger)i + 1 t:t], [MHKUI h3:step[@"title"] t:t], [MHKUI muted:step[@"text"] t:t]] t:t]];
    }];
    _howSection = [MHKUI section:how background:nil];
    [self.stack addArrangedSubview:_howSection];

    // In every meeting (the dark band).
    UILabel *videoTitle = [MHKUI label:m.videoTitle size:21 weight:UIFontWeightBold color:[t color:@"bandText"]];
    videoTitle.accessibilityTraits |= UIAccessibilityTraitHeader;
    NSMutableArray *band = [NSMutableArray arrayWithObjects:videoTitle, [MHKUI label:m.videoText size:16 weight:UIFontWeightRegular color:[t color:@"bandMuted"]], nil];
    for (MHKTile *f in m.videoFeatures) {
        UIView *tile = [UIView new];
        tile.backgroundColor = [UIColor colorWithWhite:1 alpha:0.12];
        tile.layer.cornerRadius = 12;
        UIImageView *iv = [MHKUI iconView:f[@"icon"] size:20 color:UIColor.whiteColor];
        iv.translatesAutoresizingMaskIntoConstraints = NO;
        [tile addSubview:iv];
        [NSLayoutConstraint activateConstraints:@[
            [tile.widthAnchor constraintEqualToConstant:44], [tile.heightAnchor constraintEqualToConstant:44],
            [iv.centerXAnchor constraintEqualToAnchor:tile.centerXAnchor], [iv.centerYAnchor constraintEqualToAnchor:tile.centerYAnchor],
        ]];
        UIView *card = [MHKUI vstack:@[
            [MHKUI hstack:@[tile, [UIView new]] spacing:0],
            [MHKUI label:f[@"title"] size:17 weight:UIFontWeightSemibold color:[t color:@"bandText"]],
            [MHKUI label:f[@"text"] size:16 weight:UIFontWeightRegular color:[t color:@"bandMuted"]],
        ] spacing:8];
        UIView *box = [MHKUI section:@[card] background:[UIColor colorWithWhite:1 alpha:0.06]];
        box.layer.cornerRadius = 16;
        box.layer.borderWidth = 1;
        box.layer.borderColor = [UIColor colorWithWhite:1 alpha:0.14].CGColor;
        box.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(0, 18, 0, 18);
        box.insetsLayoutMarginsFromSafeArea = NO;
        [band addObject:box];
    }
    [band addObject:[MHKUI label:m.summary size:16 weight:UIFontWeightRegular color:[t color:@"bandText"]]];
    [band addObject:[MHKUI button:m.cta style:MHKButtonPrimary t:t action:^{ [weakSelf go:m.ctaTarget]; }]];
    [self.stack addArrangedSubview:[MHKUI section:band background:[t color:@"bandBg"]]];

    // Footer: no Meet Hour credit for white-label kits.
    NSDateComponents *now = [NSCalendar.currentCalendar components:NSCalendarUnitYear fromDate:NSDate.date];
    NSString *copyright = [NSString stringWithFormat:@"© %ld %@%@", (long)now.year, s.appName, [s.mode isEqualToString:@"demo"] ? @" · Demo mode" : @""];
    UIButton *hostLink = [UIButton buttonWithType:UIButtonTypeSystem];
    [hostLink setTitle:m.hostLink forState:UIControlStateNormal];
    hostLink.titleLabel.font = [UIFont systemFontOfSize:14 weight:UIFontWeightSemibold];
    hostLink.titleLabel.numberOfLines = 0;
    hostLink.contentHorizontalAlignment = UIControlContentHorizontalAlignmentLeading;
    [hostLink setTitleColor:[t color:@"link"] forState:UIControlStateNormal];
    [hostLink addAction:[UIAction actionWithHandler:^(__kindof UIAction *a) { [weakSelf openHost]; }] forControlEvents:UIControlEventPrimaryActionTriggered];
    UILabel *credit = [MHKUI small:m.credit t:t];
    credit.accessibilityIdentifier = @"credit";
    UIView *footer = [MHKUI section:@[[MHKUI label:copyright size:14 weight:UIFontWeightRegular color:[t color:@"text"]], credit, hostLink] background:[t color:@"bg"]];
    UIView *line = [UIView new];
    line.backgroundColor = [t color:@"border"];
    line.translatesAutoresizingMaskIntoConstraints = NO;
    [footer addSubview:line];
    [NSLayoutConstraint activateConstraints:@[
        [line.topAnchor constraintEqualToAnchor:footer.topAnchor], [line.heightAnchor constraintEqualToConstant:1.0 / UIScreen.mainScreen.scale],
        [line.leadingAnchor constraintEqualToAnchor:footer.leadingAnchor], [line.trailingAnchor constraintEqualToAnchor:footer.trailingAnchor],
    ]];
    [self.stack addArrangedSubview:footer];
}

- (void)scrollToHow {
    if (!_howSection) return;
    CGRect r = [_howSection convertRect:_howSection.bounds toView:self.scrollView];
    CGFloat maxY = MAX(0, self.scrollView.contentSize.height - self.scrollView.bounds.size.height);
    [self.scrollView setContentOffset:CGPointMake(0, MIN(maxY, MAX(0, r.origin.y))) animated:YES];
}

@end
