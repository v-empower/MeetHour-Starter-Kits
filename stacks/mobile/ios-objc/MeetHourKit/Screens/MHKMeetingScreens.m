// The meetings: the guest's (POST /bookings/{id}/join) and the host's (POST /host/sessions/{id}/join, or /observe for
// the silent observer), each opened full screen with the Meet Hour SDK under the meeting bar. Not admitted yet: back to
// the waiting room; not paid yet (402): the payment step. Leaving: the ended screen. Use cases that sell get a shop
// button in the bar, opening the shop in a sheet over the meeting.
#import "MHKScreens.h"
#import "MHKFeatures.h"
#import "MHKJSON.h"
#import "MHKMeetingView.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"
#import "MHKShopPanel.h"

/// The shop in a sheet over the meeting (in the app's own colours; the meeting itself is always dark).
@interface MHKShopSheetScreen : MHKScreen
@property (nonatomic, copy) NSString *prefillName, *prefillEmail;
@end

@implementation MHKShopSheetScreen {
    MHKShopPanel *_shop;
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = MHKShopModelMake(self.state.useCase, self.state.payments, @[]).title;
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(close)];
}
- (void)close {
    [self dismissViewControllerAnimated:YES completion:nil];
}
- (void)appDidBecomeActive {
    [_shop appDidBecomeActive];
}
- (void)render {
    if (!_shop) {
        __weak typeof(self) weakSelf = self;
        _shop = [[MHKShopPanel alloc] initWithState:self.state tokens:^MHKTokens * { return weakSelf.t ?: weakSelf.state.tokens.light; }];
        [_shop prefillName:self.prefillName email:self.prefillEmail];
        [_shop load];
    } else {
        [_shop render];
    }
    [self.stack addArrangedSubview:_shop.view];
}
@end

/// What the guest's and the host's meetings share: loading, a problem, or the meeting full screen.
@interface MHKMeetingHost : NSObject
+ (void)present:(MHKMeetingView *)meeting in:(MHKScreen *)screen;
@end

@implementation MHKMeetingHost
+ (void)present:(MHKMeetingView *)meeting in:(MHKScreen *)screen {
    meeting.translatesAutoresizingMaskIntoConstraints = NO;
    [screen.view addSubview:meeting];
    [NSLayoutConstraint activateConstraints:@[
        [meeting.topAnchor constraintEqualToAnchor:screen.view.topAnchor],
        [meeting.bottomAnchor constraintEqualToAnchor:screen.view.bottomAnchor],
        [meeting.leadingAnchor constraintEqualToAnchor:screen.view.leadingAnchor],
        [meeting.trailingAnchor constraintEqualToAnchor:screen.view.trailingAnchor],
    ]];
    [screen.navigationController setNavigationBarHidden:YES animated:YES];
    [screen setNeedsStatusBarAppearanceUpdate];
}
@end

@implementation MHKVisitScreen {
    NSString *_bookingId, *_token;
    NSDictionary *_join;
    MHKApiError *_problem;
    MHKMeetingView *_meeting;
    NSDictionary *_buyer;
}

- (instancetype)initWithState:(MHKAppState *)state bookingId:(NSString *)bookingId token:(NSString *)token {
    if ((self = [super initWithState:state])) {
        _bookingId = [bookingId copy];
        _token = token.length ? [token copy] : [state.store bookingToken:bookingId];
        _startsSDK = YES;
    }
    return self;
}

- (UIStatusBarStyle)preferredStatusBarStyle {
    return _meeting ? UIStatusBarStyleLightContent : UIStatusBarStyleDefault;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = MHKVisitModelMake(self.state.useCase, self.state.payments).title;
    [self load];
}

- (void)viewWillDisappear:(BOOL)animated {
    [super viewWillDisappear:animated];
    if (self.isMovingFromParentViewController || self.isBeingDismissed) [_meeting leave];
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    if (_meeting) [self.navigationController setNavigationBarHidden:YES animated:animated];
}

- (void)load {
    _problem = nil;
    [self setNeedsRender];
    [self.state.client join:_bookingId token:_token done:^(NSDictionary *json, MHKApiError *error) {
        if (json) {
            [self showJoin:MHKDict(json[@"join"])];
            return;
        }
        if ([error.code isEqualToString:@"not_admitted"]) {
            [self replaceWith:[[MHKWaitingScreen alloc] initWithState:self.state bookingId:self->_bookingId token:self->_token]];
        } else if (error.isPaymentRequired) {
            // Paid bookings: not paid yet, so the payment step.
            [self replaceWith:[[MHKPayScreen alloc] initWithState:self.state bookingId:self->_bookingId token:self->_token]];
        } else {
            self->_problem = error;
            [self setNeedsRender];
        }
    }];
}

- (void)showJoin:(NSDictionary *)join {
    _join = join;
    MHKVisitModel *m = MHKVisitModelMake(self.state.useCase, self.state.payments);
    MHKMeetHourOptions *options = MHKOptionsForJoin(join, nil, nil, nil);
    _meeting = [[MHKMeetingView alloc] initWithOptions:options title:m.title leaveLabel:m.leave notice:nil demoEnds:MHKDemoEndsAt(join)
                                           actionLabel:m.shopButton startSDK:self.startsSDK];
    __weak typeof(self) weakSelf = self;
    _meeting.onEnd = ^(NSString *error) {
        typeof(self) me = weakSelf;
        if (!me) return;
        [me replaceWith:[[MHKEndedScreen alloc] initWithState:me.state host:NO bookingId:me->_bookingId token:me->_token]];
    };
    if (m.shopButton) {
        // The shop's order form starts with the booking's name and e-mail.
        [self.state.client booking:_bookingId token:_token done:^(NSDictionary *json, MHKApiError *error) {
            typeof(self) me = weakSelf;
            if (me && json) me->_buyer = MHKDict(json[@"booking"]);
        }];
        _meeting.onAction = ^{ [weakSelf openShop]; };
    }
    [MHKMeetingHost present:_meeting in:self];
}

- (void)openShop {
    MHKShopSheetScreen *sheet = [[MHKShopSheetScreen alloc] initWithState:self.state];
    sheet.prefillName = MHKStr(_buyer[@"name"]);
    sheet.prefillEmail = MHKStr(_buyer[@"email"]);
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:sheet];
    nav.modalPresentationStyle = UIModalPresentationPageSheet;
    [self presentViewController:nav animated:YES completion:nil];
}

- (void)render {
    MHKTokens *t = self.t;
    __weak typeof(self) weakSelf = self;
    if (_problem) {
        [self.stack addArrangedSubview:[MHKProblems joinProblem:_problem t:t retry:^{ [weakSelf load]; } back:^{
            typeof(self) me = weakSelf;
            if (!me) return;
            if (me.navigationController.viewControllers.count > 1) [me.navigationController popViewControllerAnimated:YES];
            else [me backToRoot];
        }]];
    } else if (!_join) {
        [self.stack addArrangedSubview:[MHKUI loading:[NSString stringWithFormat:@"Getting your %@ ready…", MHKNoun(self.state.useCase)] t:t]];
    }
}

@end

@implementation MHKHostSessionScreen {
    NSString *_sessionId;
    BOOL _observe;
    NSDictionary *_join;
    MHKApiError *_problem;
    MHKMeetingView *_meeting;
}

- (instancetype)initWithState:(MHKAppState *)state sessionId:(NSString *)sessionId observe:(BOOL)observe {
    if ((self = [super initWithState:state])) {
        _sessionId = [sessionId copy];
        _observe = observe;
        _startsSDK = YES;
    }
    return self;
}

- (UIStatusBarStyle)preferredStatusBarStyle {
    return _meeting ? UIStatusBarStyleLightContent : UIStatusBarStyleDefault;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = _observe ? MHKObserverCopy(self.state.useCase)[@"title"] : [NSString stringWithFormat:@"%@ view", MHKStr(self.state.useCase[@"hostLabel"])];
    [self load];
}

- (void)viewWillDisappear:(BOOL)animated {
    [super viewWillDisappear:animated];
    if (self.isMovingFromParentViewController) [_meeting leave];
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}

- (void)load {
    _problem = nil;
    [self setNeedsRender];
    NSString *code = self.state.hostCode;
    if (!code.length) {
        [self backTo:MHKHostScreen.class fallback:nil];
        return;
    }
    MHKDone done = ^(NSDictionary *json, MHKApiError *error) {
        if (json) {
            [self showJoin:MHKDict(json[@"join"])];
            return;
        }
        if (error.isHostAuth) {
            [self.state signOut];
            [self backTo:MHKHostScreen.class fallback:nil];
            return;
        }
        self->_problem = error;
        [self setNeedsRender];
    };
    // The observer's name is the kit server's ("Quality reviewer"); the host joins as the use case's host label.
    if (_observe) [self.state.client hostObserve:code session:_sessionId name:nil done:done];
    else [self.state.client hostJoin:code session:_sessionId name:MHKStr(self.state.useCase[@"hostLabel"]) done:done];
}

- (void)showJoin:(NSDictionary *)join {
    _join = join;
    NSDictionary *u = self.state.useCase;
    __weak typeof(self) weakSelf = self;
    if (_observe) {
        MHKObserveModel *m = MHKObserveModelMake(u, join);
        _meeting = [[MHKMeetingView alloc] initWithOptions:m.options title:m.title leaveLabel:@"Leave" notice:m.notice demoEnds:MHKDemoEndsAt(join)
                                               actionLabel:nil startSDK:self.startsSDK];
    } else {
        _meeting = [[MHKMeetingView alloc] initWithOptions:MHKOptionsForJoin(join, nil, nil, nil)
                                                     title:[NSString stringWithFormat:@"%@ view", MHKStr(u[@"hostLabel"])]
                                                leaveLabel:@"Leave" notice:nil demoEnds:MHKDemoEndsAt(join) actionLabel:nil startSDK:self.startsSDK];
    }
    _meeting.onEnd = ^(NSString *error) {
        typeof(self) me = weakSelf;
        if (me) [me replaceWith:[[MHKEndedScreen alloc] initWithState:me.state host:YES bookingId:nil token:nil]];
    };
    [MHKMeetingHost present:_meeting in:self];
}

- (void)render {
    MHKTokens *t = self.t;
    __weak typeof(self) weakSelf = self;
    if (_problem) {
        [self.stack addArrangedSubview:[MHKProblems joinProblem:_problem t:t retry:^{ [weakSelf load]; } back:^{
            [weakSelf backTo:MHKHostScreen.class fallback:nil];
        }]];
    } else if (!_join) {
        [self.stack addArrangedSubview:[MHKUI loading:_observe ? MHKObserveModelMake(self.state.useCase, @{}).loading : @"Starting…" t:t]];
    }
}

@end

@implementation MHKEndedScreen {
    BOOL _host;
    NSString *_bookingId, *_token;
}

- (instancetype)initWithState:(MHKAppState *)state host:(BOOL)host bookingId:(NSString *)bookingId token:(NSString *)token {
    if ((self = [super initWithState:state])) {
        _host = host;
        _bookingId = [bookingId copy];
        _token = [token copy];
    }
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.navigationItem.hidesBackButton = YES;
}

- (void)render {
    NSDictionary *u = self.state.useCase;
    MHKTokens *t = self.t;
    __weak typeof(self) weakSelf = self;
    NSString *noun = MHKNoun(u);
    NSMutableArray *views = [NSMutableArray arrayWithObjects:[MHKUI iconTile:@"check" t:t], [MHKUI h1:[self.state fill:MHKCopy(u, @"visit")[@"ended"]] t:t], nil];
    if (_host) {
        [views addObject:[MHKUI muted:[NSString stringWithFormat:@"You left the %@. %@s who are still in it can carry on until it ends.", noun, MHKStr(u[@"guestLabel"])] t:t]];
        [views addObject:[MHKUI button:@"Back to the dashboard" style:MHKButtonPrimary t:t action:^{ [weakSelf backTo:MHKHostScreen.class fallback:nil]; }]];
    } else {
        [views addObject:[MHKUI muted:[NSString stringWithFormat:@"You can close the app, or book another %@.", noun] t:t]];
        [views addObject:[MHKUI button:@"Back to home" style:MHKButtonPrimary t:t action:^{ [weakSelf backToRoot]; }]];
        if (_bookingId) {
            NSString *bookingId = _bookingId, *token = _token;
            [views addObject:[MHKUI button:@"Rejoin" icon:@"video" style:MHKButtonGhost small:NO t:t action:^{
                typeof(self) me = weakSelf;
                if (me) [me replaceWith:[[MHKVisitScreen alloc] initWithState:me.state bookingId:bookingId token:token]];
            }]];
        }
        if (MHKHasBooking(u)) {
            [views addObject:[MHKUI button:[self.state fill:MHKDict(u[@"copy"])[@"cta"]] style:MHKButtonGhost t:t action:^{
                typeof(self) me = weakSelf;
                if (me) [me replaceWith:[[MHKBookScreen alloc] initWithState:me.state]];
            }]];
        }
    }
    [self.stack addArrangedSubview:[MHKUI card:views t:t]];
}

@end
