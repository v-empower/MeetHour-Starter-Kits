// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Asks the kit server every 4 seconds while on screen.
#import "MHKScreens.h"
#import "MHKFill.h"
#import "MHKJSON.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"

@implementation MHKWaitingScreen {
    NSString *_bookingId;
    NSString *_token;
    BOOL _noToken;
    NSDictionary *_booking, *_session;
    MHKApiError *_error;
    NSString *_actionError;
    BOOL _busy, _opened;
    NSTimer *_timer;
}

- (instancetype)initWithState:(MHKAppState *)state bookingId:(NSString *)bookingId token:(NSString *)token {
    if ((self = [super initWithState:state])) {
        _bookingId = [bookingId copy];
        _token = token.length ? [token copy] : [state.store bookingToken:bookingId];
        _noToken = !_token.length;
    }
    return self;
}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    _opened = NO;
    if (_noToken) return;
    [self refresh];
    [_timer invalidate];
    __weak typeof(self) weakSelf = self;
    _timer = [NSTimer scheduledTimerWithTimeInterval:4 repeats:YES block:^(NSTimer *timer) { [weakSelf refresh]; }];
}

- (void)viewWillDisappear:(BOOL)animated {
    [super viewWillDisappear:animated];
    [_timer invalidate];
    _timer = nil;
}

- (void)refresh {
    [self.state.client booking:_bookingId token:_token done:^(NSDictionary *json, MHKApiError *error) {
        if (json) {
            [self showBooking:MHKDict(json[@"booking"]) session:MHKDict(json[@"session"])];
        } else {
            self->_error = error;
            if (error.status == 404) [self.state.store forgetBooking:self->_bookingId];
            [self setNeedsRender];
        }
    }];
}

- (void)showBooking:(NSDictionary *)booking session:(NSDictionary *)session {
    BOOL same = [booking isEqual:_booking] && [session isEqual:_session] && !_error;
    _booking = booking;
    _session = session;
    _error = nil;
    // Admitted (and paid): straight in. Already joined once (back from the meeting): the button instead.
    MHKWaitingModel *m = MHKWaitingModelMake(self.state.useCase, booking, session, self.state.payments, self.state.mode);
    if (m.autoOpen && self.view.window) {
        [self openMeeting];
        return;
    }
    if (!same) [self setNeedsRender];
}

- (void)openMeeting {
    if (_opened) return;
    _opened = YES;
    [self replaceWith:[[MHKVisitScreen alloc] initWithState:self.state bookingId:_bookingId token:_token]];
}

- (void)pay {
    [self push:[[MHKPayScreen alloc] initWithState:self.state bookingId:_bookingId token:_token]];
}

- (void)checkin {
    _actionError = nil;
    _busy = YES;
    [self setNeedsRender];
    [self.state.client checkin:_bookingId token:_token done:^(NSDictionary *json, MHKApiError *error) {
        self->_busy = NO;
        if (error) self->_actionError = MHKErrorMessage(error);
        [self setNeedsRender];
        [self refresh];
    }];
}

- (void)render {
    NSDictionary *u = self.state.useCase;
    MHKTokens *t = self.t;
    self.title = MHKStrOrNil(MHKCopy(u, @"waiting")[@"title"]) ? [self.state fill:MHKCopy(u, @"waiting")[@"title"]] : @"Waiting room";
    __weak typeof(self) weakSelf = self;
    MHKAction home = ^{ [weakSelf backToRoot]; };
    if (_noToken) {
        [self.stack addArrangedSubview:[MHKUI card:@[
            [MHKUI h2:[NSString stringWithFormat:@"This %@ is not on this device", MHKNoun(u)] t:t],
            [MHKUI muted:[NSString stringWithFormat:@"Book again, or open the %@ on the device you booked it with.", MHKNoun(u)] t:t],
            [MHKUI button:@"Back to home" style:MHKButtonGhost t:t action:home],
        ] t:t]];
        return;
    }
    if (_error && !_booking) {
        if (_error.status == 404) {
            [self.stack addArrangedSubview:[MHKUI card:@[
                [MHKUI h2:@"This booking was not found" t:t],
                [MHKUI muted:@"It may have been removed on the kit server. You can book again." t:t],
                [MHKUI button:@"Back to home" style:MHKButtonGhost t:t action:home],
            ] t:t]];
        } else {
            [self.stack addArrangedSubview:[MHKProblems loadProblem:_error apiBase:self.state.apiBase t:t retry:^{ [weakSelf refresh]; } settings:nil]];
        }
        return;
    }
    if (!_booking) {
        [self.stack addArrangedSubview:[MHKUI loading:@"Loading…" t:t]];
        return;
    }
    MHKWaitingModel *m = MHKWaitingModelMake(u, _booking, _session, self.state.payments, self.state.mode);
    if (_error.isUnreachable) [self.stack addArrangedSubview:[MHKUI alert:@"The kit server stopped answering. Still trying…" tone:MHKToneError t:t]];
    NSMutableArray *main = [NSMutableArray arrayWithObject:[MHKUI h1:m.title t:t]];
    if (m.pulse) [main addObject:[MHKUI pulse:t]];
    [main addObject:[MHKUI muted:m.text t:t]];
    if (m.live) [main addObject:[MHKUI badge:@"Live now" tone:MHKToneLive t:t]];
    if (m.badge) [main addObject:[MHKUI badge:m.badge tone:MHKToneWait t:t]];
    if (m.button) {
        NSString *action = m.action;
        UIButton *b = [MHKUI button:m.button icon:[action isEqualToString:@"pay"] ? @"credit-card" : nil style:MHKButtonPrimary small:NO t:t action:^{
            typeof(self) me = weakSelf;
            if (!me) return;
            if ([action isEqualToString:@"pay"]) [me pay];
            else if ([action isEqualToString:@"checkin"]) [me checkin];
            else [me openMeeting];
        }];
        b.accessibilityIdentifier = @"waiting-action";
        if ([action isEqualToString:@"checkin"] && _busy) [MHKUI setBusy:YES button:b];
        [main addObject:b];
    }
    if (m.testNotice) [main addObject:[MHKUI small:m.testNotice t:t]];
    if (m.demoNote) [main addObject:[MHKUI alert:m.demoNote tone:MHKToneInfo t:t]];
    if (_actionError) [main addObject:[MHKUI alert:_actionError tone:MHKToneError t:t]];
    [self.stack addArrangedSubview:[MHKUI card:main t:t]];

    NSMutableArray *details = [NSMutableArray arrayWithObjects:[MHKUI h2:MHKStr(_session[@"title"]) t:t], [MHKUI keyValue:m.rows t:t], nil];
    for (NSString *tip in m.tips) [details addObject:[MHKUI body:[@"•  " stringByAppendingString:tip] t:t]];
    [details addObject:[MHKUI small:[NSString stringWithFormat:@"This %@ is saved on this device: open it again from the home screen.", MHKNoun(u)] t:t]];
    [self.stack addArrangedSubview:[MHKUI card:details t:t]];
}

@end
