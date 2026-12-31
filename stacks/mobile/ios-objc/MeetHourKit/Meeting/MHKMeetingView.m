#import "MHKMeetingView.h"
@import MeetHourSDK;
#import "MHKTheme.h"
#import "MHKUI.h"

@interface MHKMeetingView () <MeetHourViewDelegate>
@end

@implementation MHKMeetingView {
    MeetHourView *_meeting;
    UILabel *_sub;
    NSDate *_demoEnds;
    NSTimer *_slowTimer;
    BOOL _slow;
    BOOL _ended;
}

- (instancetype)initWithOptions:(MHKMeetHourOptions *)o
                          title:(NSString *)title
                     leaveLabel:(NSString *)leaveLabel
                         notice:(NSString *)notice
                       demoEnds:(NSDate *)demoEnds
                    actionLabel:(NSString *)actionLabel
                       startSDK:(BOOL)startSDK {
    if ((self = [super initWithFrame:CGRectZero])) {
        UIColor *stage = MHKColor(@"#0b1220");
        self.backgroundColor = stage;
        _demoEnds = demoEnds;

        UILabel *titleLabel = [MHKUI label:title size:16 weight:UIFontWeightBold color:UIColor.whiteColor];
        titleLabel.numberOfLines = 1;
        titleLabel.accessibilityTraits |= UIAccessibilityTraitHeader;
        _sub = [MHKUI label:@"" size:13 weight:UIFontWeightRegular color:MHKColor(@"#cbd5e1")];
        NSMutableArray *texts = [NSMutableArray arrayWithObjects:titleLabel, _sub, nil];
        if (notice.length) {
            UILabel *n = [MHKUI label:notice size:13 weight:UIFontWeightSemibold color:MHKColor(@"#fde68a")];
            n.accessibilityTraits |= UIAccessibilityTraitUpdatesFrequently;
            [texts addObject:n];
        }
        UIStackView *textStack = [MHKUI vstack:texts spacing:2];
        NSMutableArray *barItems = [NSMutableArray arrayWithObject:textStack];
        __weak typeof(self) weakSelf = self;
        if (actionLabel.length) {
            UIButton *action = [self barButton:actionLabel fill:nil stroke:UIColor.whiteColor handler:^{
                if (weakSelf.onAction) weakSelf.onAction();
            }];
            [barItems addObject:action];
        }
        UIButton *leave = [self barButton:leaveLabel fill:MHKColor(@"#dc2626") stroke:nil handler:^{
            [weakSelf hangUpAndEnd];
        }];
        [barItems addObject:leave];
        UIStackView *bar = [MHKUI hstack:barItems spacing:12];
        bar.translatesAutoresizingMaskIntoConstraints = NO;
        bar.accessibilityIdentifier = @"meeting-bar";
        [self addSubview:bar];

        UIView *body = [UIView new];
        body.translatesAutoresizingMaskIntoConstraints = NO;
        body.backgroundColor = stage;
        [self addSubview:body];
        [NSLayoutConstraint activateConstraints:@[
            [bar.topAnchor constraintEqualToAnchor:self.safeAreaLayoutGuide.topAnchor constant:6],
            [bar.leadingAnchor constraintEqualToAnchor:self.safeAreaLayoutGuide.leadingAnchor constant:16],
            [bar.trailingAnchor constraintEqualToAnchor:self.safeAreaLayoutGuide.trailingAnchor constant:-16],
            [body.topAnchor constraintEqualToAnchor:bar.bottomAnchor constant:8],
            [body.leadingAnchor constraintEqualToAnchor:self.leadingAnchor],
            [body.trailingAnchor constraintEqualToAnchor:self.trailingAnchor],
            [body.bottomAnchor constraintEqualToAnchor:self.bottomAnchor],
        ]];
        [self updateSub];
        _slowTimer = [NSTimer scheduledTimerWithTimeInterval:20 repeats:NO block:^(NSTimer *timer) {
            typeof(self) s = weakSelf;
            if (!s) return;
            s->_slow = YES;
            [s updateSub];
        }];

        if (startSDK) {
            // The bar sits above the meeting, not over it: the SDK takes all touches inside its own view.
            _meeting = [[MeetHourView alloc] initWithFrame:CGRectZero];
            _meeting.delegate = self;
            _meeting.translatesAutoresizingMaskIntoConstraints = NO;
            [body addSubview:_meeting];
            [NSLayoutConstraint activateConstraints:@[
                [_meeting.topAnchor constraintEqualToAnchor:body.topAnchor],
                [_meeting.bottomAnchor constraintEqualToAnchor:body.bottomAnchor],
                [_meeting.leadingAnchor constraintEqualToAnchor:body.leadingAnchor],
                [_meeting.trailingAnchor constraintEqualToAnchor:body.trailingAnchor],
            ]];
            MeetHourConferenceOptions *options = [MeetHourConferenceOptions fromBuilder:^(MeetHourConferenceOptionsBuilder *b) {
                b.serverURL = [NSURL URLWithString:o.serverURL];
                b.room = o.room;
                b.token = o.token.length ? o.token : nil;
                b.pcode = o.pcode.length ? o.pcode : nil;
                b.subject = o.subject;
                b.userInfo = [[MeetHourUserInfo alloc] initWithDisplayName:o.displayName andEmail:o.email andAvatar:nil];
                b.welcomePageEnabled = NO;
                b.prejoinPageEnabled = o.prejoinPageEnabled;
                b.disableInviteFunctions = o.disableInviteFunctions;
                if (o.audioMuted) b.audioMuted = o.audioMuted.boolValue;
                if (o.videoMuted) b.videoMuted = o.videoMuted.boolValue;
                [o.featureFlags enumerateKeysAndObjectsUsingBlock:^(NSString *flag, NSNumber *value, BOOL *stop) {
                    [b setFeatureFlag:flag withBoolean:value.boolValue];
                }];
            }];
            [_meeting join:options];
        }
    }
    return self;
}

- (UIButton *)barButton:(NSString *)title fill:(UIColor *)fill stroke:(UIColor *)stroke handler:(void (^)(void))handler {
    UIButtonConfiguration *c = [UIButtonConfiguration filledButtonConfiguration];
    c.baseBackgroundColor = fill ?: UIColor.clearColor;
    c.baseForegroundColor = UIColor.whiteColor;
    c.cornerStyle = UIButtonConfigurationCornerStyleFixed;
    c.background.cornerRadius = 10;
    if (stroke) {
        c.background.strokeColor = stroke;
        c.background.strokeWidth = 1;
    }
    c.contentInsets = NSDirectionalEdgeInsetsMake(8, 14, 8, 14);
    c.attributedTitle = [[NSAttributedString alloc] initWithString:title attributes:@{NSFontAttributeName: [UIFont systemFontOfSize:15 weight:UIFontWeightBold]}];
    UIButton *b = [UIButton buttonWithConfiguration:c primaryAction:[UIAction actionWithHandler:^(__kindof UIAction *a) {
        handler();
    }]];
    b.accessibilityLabel = title;
    [b setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    [b setContentCompressionResistancePriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    return b;
}

- (void)updateSub {
    if (_demoEnds) {
        NSDateFormatter *f = [NSDateFormatter new];
        f.timeStyle = NSDateFormatterShortStyle;
        f.dateStyle = NSDateFormatterNoStyle;
        _sub.text = [NSString stringWithFormat:@"Demo meeting · ends %@", [f stringFromDate:_demoEnds]];
    } else if (!_joined) {
        _sub.text = _slow ? @"This is taking longer than usual…" : @"Connecting…";
    } else {
        _sub.text = @"";
    }
    _sub.hidden = !_sub.text.length;
}

- (void)hangUpAndEnd {
    [_meeting hangUp];
    [self end:nil];
}

- (void)end:(NSString *)error {
    if (_ended) return;
    _ended = YES;
    [_slowTimer invalidate];
    if (self.onEnd) self.onEnd(error);
}

- (void)leave {
    [_slowTimer invalidate];
    _meeting.delegate = nil;
    [_meeting leave];
}

- (void)conferenceJoined:(NSDictionary *)data {
    dispatch_async(dispatch_get_main_queue(), ^{
        self->_joined = YES;
        [self updateSub];
    });
}

- (void)conferenceTerminated:(NSDictionary *)data {
    id error = data[@"error"];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self end:error ? [error description] : nil];
    });
}

@end
