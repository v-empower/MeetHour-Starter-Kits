// Host dashboard: sign in with the host code (X-Host-Code, kept in the keychain), see who is waiting and admit them,
// start a session as host (moderator), watch one silently (quality review), add sessions (classes, webinars), see
// orders (use cases that sell) and who has paid (paid bookings), and open contacts, recordings and webhooks. Live mode
// marks sessions whose Meet Hour meeting is scheduled. Refreshes every 5 seconds while it is on screen.
#import "MHKScreens.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKJSON.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"

@implementation MHKHostScreen {
    MHKField *_code;
    NSString *_signInError, *_notice;
    BOOL _signingIn;
    NSDictionary *_overview;
    MHKApiError *_error;
    NSString *_actionError, *_note;
    NSTimer *_timer;
    // New session (classes, webinars).
    MHKField *_newTitle, *_newSeats;
    NSArray<NSDate *> *_days;
    NSString *_newDay;
    NSInteger _newMinutes, _newDuration;
    NSString *_newError;
    BOOL _adding;
}

- (instancetype)initWithState:(MHKAppState *)state {
    if ((self = [super initWithState:state])) {
        _code = [[MHKField alloc] initWithLabel:@"Host code"];
        _code.textField.secureTextEntry = YES;
        _code.textField.autocapitalizationType = UITextAutocapitalizationTypeNone;
        _code.textField.autocorrectionType = UITextAutocorrectionTypeNo;
        _code.textField.textContentType = UITextContentTypePassword;
        _code.textField.returnKeyType = UIReturnKeyGo;
        __weak typeof(self) weakSelf = self;
        _code.onReturn = ^{ [weakSelf signIn]; };
        _newTitle = [[MHKField alloc] initWithLabel:@"Title"];
        _newTitle.maxLength = 120;
        _newSeats = [[MHKField alloc] initWithLabel:@"Seats"];
        _newSeats.textField.keyboardType = UIKeyboardTypeNumberPad;
        _newSeats.maxLength = 5;
        _newSeats.text = [NSString stringWithFormat:@"%ld", (long)MHKNum(MHKDict(state.useCase[@"session"])[@"capacity"], 10)];
        _days = MHKNextDays(14, NSDate.date);
        NSInteger nextHour = [NSCalendar.currentCalendar component:NSCalendarUnitHour fromDate:NSDate.date] + 1;
        _newDay = MHKYMD(_days[nextHour >= 21 ? 1 : 0]);
        _newMinutes = MIN(MAX(nextHour, 8), 20) * 60;
        _newDuration = (NSInteger)MHKNum(MHKDict(state.useCase[@"session"])[@"durationMin"], 30);
    }
    return self;
}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self startPolling];
}

- (void)viewWillDisappear:(BOOL)animated {
    [super viewWillDisappear:animated];
    [_timer invalidate];
    _timer = nil;
}

- (void)startPolling {
    [_timer invalidate];
    _timer = nil;
    if (!self.state.hostCode) return;
    [self load];
    __weak typeof(self) weakSelf = self;
    _timer = [NSTimer scheduledTimerWithTimeInterval:5 repeats:YES block:^(NSTimer *timer) { [weakSelf load]; }];
}

- (void)updateBarButton {
    if (self.state.hostCode) {
        self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithTitle:@"Sign out" style:UIBarButtonItemStylePlain target:self action:@selector(signOut)];
    } else {
        self.navigationItem.rightBarButtonItem = nil;
    }
}

- (void)signOut {
    [_timer invalidate];
    _timer = nil;
    _overview = nil;
    [self.state signOut];
}

- (void)signIn {
    _signInError = nil;
    NSString *code = [_code.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!code.length) return;
    [self.view endEditing:YES];
    _signingIn = YES;
    [self setNeedsRender];
    [self.state signIn:code done:^(MHKApiError *error) {
        self->_signingIn = NO;
        if (error) {
            self->_signInError = error.isHostAuth ? @"That host code is not right." : error.message;
            [self setNeedsRender];
            return;
        }
        self->_notice = nil;
        self->_code.text = @"";
        [self startPolling];
    }];
}

- (void)load {
    NSString *code = self.state.hostCode;
    if (!code) return;
    [self.state.client hostOverview:code done:^(NSDictionary *json, MHKApiError *error) {
        if (json) {
            [self showOverview:json];
        } else if (error.isHostAuth) {
            self->_notice = @"The host code changed on the kit server. Please sign in again.";
            [self signOut];
        } else {
            self->_error = error;
            [self setNeedsRender];
        }
    }];
}

- (void)showOverview:(NSDictionary *)overview {
    BOOL same = [overview isEqual:_overview] && !_error;
    _overview = overview;
    _error = nil;
    if (!same) [self setNeedsRender];
}

- (void)act:(void (^)(MHKDone done))call done:(NSString *)doneNote {
    _actionError = nil;
    _note = nil;
    call(^(NSDictionary *json, MHKApiError *error) {
        if (error) self->_actionError = MHKErrorMessage(error);
        else if (doneNote) self->_note = doneNote;
        [self setNeedsRender];
        [self load];
    });
}

- (void)start:(NSString *)sessionId observe:(BOOL)observe {
    [self push:[[MHKHostSessionScreen alloc] initWithState:self.state sessionId:sessionId observe:observe]];
}

- (void)addSession {
    _newError = nil;
    NSString *title = [_newTitle.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSArray<NSString *> *ymd = [_newDay componentsSeparatedByString:@"-"];
    NSDateComponents *c = [NSDateComponents new];
    c.year = ymd[0].integerValue;
    c.month = ymd[1].integerValue;
    c.day = ymd[2].integerValue;
    c.hour = _newMinutes / 60;
    c.minute = _newMinutes % 60;
    NSDate *startsAt = [NSCalendar.currentCalendar dateFromComponents:c];
    if (!title.length) _newError = @"Enter a title.";
    else if ([startsAt timeIntervalSinceNow] < 0) _newError = @"Pick a start time in the future.";
    if (_newError) {
        [self setNeedsRender];
        return;
    }
    [self.view endEditing:YES];
    _adding = YES;
    [self setNeedsRender];
    NSDictionary *body = @{
        @"title": title,
        @"startsAt": MHKISOString(startsAt),
        @"durationMin": @(_newDuration),
        @"capacity": @(MAX(1, _newSeats.text.integerValue)),
    };
    [self.state.client hostCreateSession:self.state.hostCode body:body done:^(NSDictionary *json, MHKApiError *error) {
        self->_adding = NO;
        if (error) {
            self->_newError = MHKErrorMessage(error);
        } else {
            self->_note = [NSString stringWithFormat:@"%@ added.", title];
            self->_newTitle.text = @"";
        }
        [self setNeedsRender];
        [self load];
    }];
}

- (void)render {
    NSDictionary *u = self.state.useCase;
    MHKTokens *t = self.t;
    [self updateBarButton];
    self.title = [self.state fill:MHKCopy(u, @"host")[@"title"]];
    if (!self.state.hostCode) [self renderSignIn:t];
    else [self renderDashboard:t];
}

- (void)renderSignIn:(MHKTokens *)t {
    MHKAppState *s = self.state;
    __weak typeof(self) weakSelf = self;
    if ([s.server isEqualToString:@"unreachable"]) {
        [self.stack addArrangedSubview:[MHKProblems serverUnreachable:s.serverError apiBase:s.apiBase t:t retry:^{ [weakSelf.state refreshServer:nil]; } settings:^{
            typeof(self) me = weakSelf;
            if (me) [me push:[[MHKSettingsScreen alloc] initWithState:me.state]];
        }]];
    }
    if (s.hostCodeHint && !_code.text.length) _code.text = s.hostCodeHint;
    NSString *hint = s.hostCodeHint ? [NSString stringWithFormat:@" In demo mode it is \"%@\".", s.hostCodeHint] : @"";
    NSMutableArray *views = [NSMutableArray arrayWithObjects:
        [MHKUI h1:[s fill:MHKCopy(s.useCase, @"host")[@"title"]] t:t],
        [MHKUI muted:[NSString stringWithFormat:@"Enter the host code (HOST_ACCESS_CODE in the kit server's .env).%@", hint] t:t], nil];
    if (_notice) [views addObject:[MHKUI alert:_notice tone:MHKToneInfo t:t]];
    if (_signInError) [views addObject:[MHKUI alert:_signInError tone:MHKToneError t:t]];
    [_code applyTokens:t];
    [views addObject:_code];
    UIButton *go = [MHKUI button:@"Sign in" style:MHKButtonPrimary t:t action:^{ [weakSelf signIn]; }];
    go.accessibilityIdentifier = @"host-sign-in";
    if (_signingIn) [MHKUI setBusy:YES button:go];
    [views addObject:go];
    [self.stack addArrangedSubview:[MHKUI card:views t:t]];
}

- (UIButton *)observeButton:(MHKHostModel *)m session:(NSString *)sessionId t:(MHKTokens *)t {
    __weak typeof(self) weakSelf = self;
    UIButton *b = [MHKUI button:m.observeButton icon:@"eye" style:MHKButtonSecondary small:YES t:t action:^{ [weakSelf start:sessionId observe:YES]; }];
    b.accessibilityLabel = [NSString stringWithFormat:@"%@: %@", m.observeButton, m.observeHint];
    b.accessibilityIdentifier = [@"observe-" stringByAppendingString:sessionId];
    return b;
}

- (void)renderDashboard:(MHKTokens *)t {
    MHKAppState *s = self.state;
    NSDictionary *u = s.useCase;
    __weak typeof(self) weakSelf = self;
    if (_error && !_overview) {
        [self.stack addArrangedSubview:[MHKProblems loadProblem:_error apiBase:s.apiBase t:t retry:^{ [weakSelf load]; } settings:nil]];
        return;
    }
    if (!_overview) {
        [self.stack addArrangedSubview:[MHKUI loading:@"Loading…" t:t]];
        return;
    }
    NSString *mode = MHKStrOrNil(_overview[@"mode"]) ?: s.mode;
    MHKHostModel *m = MHKHostModelMake(u, s.payments, mode);
    if (m.planBadge) [self.stack addArrangedSubview:[MHKUI badge:m.planBadge tone:MHKToneWait t:t]];
    [self.stack addArrangedSubview:[MHKUI muted:[mode isEqualToString:@"demo"] ? @"Demo mode: sample data and 10-minute test meetings." : @"Live: meetings on your Meet Hour account." t:t]];
    if (m.observeButton) [self.stack addArrangedSubview:[MHKUI small:[NSString stringWithFormat:@"%@: %@", m.observeButton, m.observeHint] t:t]];
    if (_error.isUnreachable) [self.stack addArrangedSubview:[MHKUI alert:@"The kit server stopped answering. Still trying…" tone:MHKToneError t:t]];
    if (_actionError) [self.stack addArrangedSubview:[MHKUI alert:_actionError tone:MHKToneError t:t]];
    if (_note) [self.stack addArrangedSubview:[MHKUI alert:_note tone:MHKToneInfo t:t]];

    NSArray *waiting = MHKArr(_overview[@"waiting"]);
    if ([m showWaiting:(NSInteger)waiting.count]) {
        UIView *count = [MHKUI badge:[NSString stringWithFormat:@"%lu", (unsigned long)waiting.count] tone:MHKToneWait t:t];
        UILabel *heading = [MHKUI h2:m.waitingTitle t:t];
        [heading setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
        NSMutableArray *rows = [NSMutableArray arrayWithObject:[MHKUI hstack:@[heading, count] spacing:10]];
        if (!waiting.count) [rows addObject:[MHKUI muted:@"Nobody is waiting." t:t]];
        for (NSDictionary *w in waiting) {
            NSDictionary *b = MHKDict(w[@"booking"]), *session = MHKDict(w[@"session"]);
            NSString *bookingId = MHKStr(b[@"id"]), *sessionId = MHKStr(session[@"id"]), *name = MHKStr(b[@"name"]);
            NSString *sub = [NSString stringWithFormat:@"%@ · %@%@", MHKStr(session[@"title"]), MHKFormatTime(session[@"startsAt"], nil),
                                                       MHKStrOrNil(b[@"notes"]) ? [@"\n" stringByAppendingString:b[@"notes"]] : @""];
            NSMutableArray *right = [NSMutableArray array];
            UIButton *admit = [MHKUI button:m.admit icon:nil style:MHKButtonPrimary small:YES t:t action:^{
                typeof(self) me = weakSelf;
                if (!me) return;
                [me act:^(MHKDone done) { [me.state.client hostAdmit:me.state.hostCode booking:bookingId done:done]; } done:[NSString stringWithFormat:@"%@ can join now.", name]];
            }];
            admit.accessibilityIdentifier = [@"admit-" stringByAppendingString:bookingId];
            [right addObject:admit];
            [right addObject:[MHKUI button:m.join icon:nil style:MHKButtonGhost small:YES t:t action:^{ [weakSelf start:sessionId observe:NO]; }]];
            if (m.observeButton) [right addObject:[self observeButton:m session:sessionId t:t]];
            [rows addObject:[MHKUI listRow:name subtitle:sub right:right t:t]];
        }
        [self.stack addArrangedSubview:[MHKUI card:rows t:t]];
    }

    NSArray *upcoming = MHKArr(_overview[@"upcoming"]);
    NSMutableArray *rows = [NSMutableArray arrayWithObject:[MHKUI h2:m.upcomingTitle t:t]];
    if (!upcoming.count) [rows addObject:[MHKUI muted:m.empty t:t]];
    for (NSDictionary *item in upcoming) {
        NSDictionary *session = MHKDict(item[@"session"]);
        NSArray *bookings = MHKArr(item[@"bookings"]);
        NSString *sessionId = MHKStr(session[@"id"]);
        NSMutableArray *guests = [NSMutableArray array];
        for (NSDictionary *b in bookings) [guests addObject:[m guestLine:MHKDict(b)]];
        NSString *who = guests.count ? [guests componentsJoinedByString:@", "] : [NSString stringWithFormat:@"No %@s yet", [MHKStr(u[@"guestLabel"]) lowercaseString]];
        NSString *sub = [NSString stringWithFormat:@"%@ · %ld min · %@", MHKFormatTime(session[@"startsAt"], nil), (long)MHKNum(session[@"durationMin"], 0), who];
        NSMutableArray *right = [NSMutableArray array];
        NSMutableArray *badges = [NSMutableArray array];
        if ([MHKStr(session[@"status"]) isEqualToString:@"live"]) [badges addObject:[MHKUI badge:@"Live" tone:MHKToneLive t:t]];
        NSString *scheduled = [m scheduled:session];
        if (scheduled) [badges addObject:[MHKUI badge:scheduled tone:MHKToneNeutral t:t]];
        UIButton *startButton = [MHKUI button:m.join icon:nil style:MHKButtonPrimary small:YES t:t action:^{ [weakSelf start:sessionId observe:NO]; }];
        startButton.accessibilityIdentifier = [@"start-" stringByAppendingString:sessionId];
        [right addObject:startButton];
        if (m.observeButton) [right addObject:[self observeButton:m session:sessionId t:t]];
        UIView *row = [MHKUI listRow:MHKStr(session[@"title"]) subtitle:sub right:right t:t];
        if (badges.count) {
            UIStackView *inner = (UIStackView *)row.subviews.firstObject;
            if ([inner isKindOfClass:UIStackView.class]) [inner insertArrangedSubview:[MHKUI vstack:badges spacing:6] atIndex:inner.arrangedSubviews.count - 1];
        }
        [rows addObject:row];
    }
    [self.stack addArrangedSubview:[MHKUI card:rows t:t]];

    if (m.orders) [self.stack addArrangedSubview:[self ordersCard:MHKArr(_overview[@"orders"]) copy:m.orders t:t]];

    if (m.canAdd) {
        [self.stack addArrangedSubview:[self newSessionCard:t]];
    } else {
        [self.stack addArrangedSubview:[MHKUI surfaceCard:@[
            [MHKUI h2:@"Share your booking page" t:t],
            [MHKUI muted:[NSString stringWithFormat:@"%@s book in this app or on the web page (/book). You see them here as soon as they book%@.",
                                                    MHKStr(u[@"guestLabel"]), MHKIsTrue(u[@"admit"]) ? @" or check in" : @""] t:t],
        ] t:t]];
    }

    NSArray *events = MHKArr(_overview[@"events"]);
    NSMutableArray *more = [NSMutableArray arrayWithObject:[MHKUI h2:@"More" t:t]];
    [more addObject:[MHKUI navRow:@"Webhooks" subtitle:events.count ? [NSString stringWithFormat:@"%lu recent events", (unsigned long)events.count] : @"No events yet" icon:@"zap" t:t action:^{
        typeof(self) me = weakSelf;
        if (me) [me push:[[MHKHostListScreen alloc] initWithState:me.state kind:@"webhooks"]];
    }]];
    [more addObject:[MHKUI navRow:@"Contacts" subtitle:@"Your Meet Hour contacts" icon:@"users" t:t action:^{
        typeof(self) me = weakSelf;
        if (me) [me push:[[MHKHostListScreen alloc] initWithState:me.state kind:@"contacts"]];
    }]];
    if ([MHKArr(u[@"pages"]) containsObject:@"recordings"]) {
        [more addObject:[MHKUI navRow:@"Recordings" subtitle:@"Recorded meetings" icon:@"film" t:t action:^{
            typeof(self) me = weakSelf;
            if (me) [me push:[[MHKHostListScreen alloc] initWithState:me.state kind:@"recordings"]];
        }]];
    }
    [more addObject:[MHKUI small:@"Meeting settings (toolbar, colours, joining) are on the web host dashboard (/host)." t:t]];
    [self.stack addArrangedSubview:[MHKUI card:more t:t]];
    [self.stack addArrangedSubview:[MHKUI small:[NSString stringWithFormat:@"Signed in on this device. Kit server: %@", s.apiBase] t:t]];
}

/// The latest orders (live shopping) or gifts (fundraising).
- (UIView *)ordersCard:(NSArray *)orders copy:(NSDictionary *)copy t:(MHKTokens *)t {
    NSString *currency = nil;
    long sum = 0;
    for (NSDictionary *o in orders) {
        if (![MHKStr(o[@"status"]) isEqualToString:@"paid"]) continue;
        if (!currency) currency = MHKStr(o[@"currency"]);
        if ([MHKStr(o[@"currency"]) isEqualToString:currency]) sum += (long)MHKNum(o[@"amount"], 0);
    }
    UILabel *heading = [MHKUI h2:copy[@"title"] t:t];
    [heading setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    NSMutableArray *head = [NSMutableArray arrayWithObjects:heading, [MHKUI badge:[NSString stringWithFormat:@"%lu", (unsigned long)orders.count] tone:MHKToneNeutral t:t], nil];
    NSMutableArray *rows = [NSMutableArray arrayWithObject:[MHKUI hstack:head spacing:10]];
    if (currency.length && sum) [rows addObject:[MHKUI badge:[NSString stringWithFormat:@"%@ %@", copy[@"paid"], MHKFormatMoney(sum, currency, nil)] tone:MHKToneLive t:t]];
    if (!orders.count) [rows addObject:[MHKUI muted:copy[@"empty"] t:t]];
    for (NSDictionary *o in orders) {
        NSInteger q = (NSInteger)MHKNum(o[@"quantity"], 1);
        BOOL paid = [MHKStr(o[@"status"]) isEqualToString:@"paid"];
        NSString *title = q > 1 ? [NSString stringWithFormat:@"%@ × %ld", MHKStr(o[@"productName"]), (long)q] : MHKStr(o[@"productName"]);
        NSString *sub = [NSString stringWithFormat:@"%@ · %@\n%@", MHKStr(o[@"buyerName"]), MHKStr(o[@"buyerEmail"]), MHKFormatTime(o[@"createdAt"], nil)];
        [rows addObject:[MHKUI listRow:title subtitle:sub right:@[
            [MHKUI label:MHKFormatMoney(MHKNum(o[@"amount"], 0), o[@"currency"], nil) size:15 weight:UIFontWeightBold color:[t color:@"muted"]],
            [MHKUI badge:paid ? copy[@"paid"] : copy[@"unpaid"] tone:paid ? MHKToneLive : MHKToneWait t:t],
        ] t:t]];
    }
    return [MHKUI card:rows t:t];
}

/// Add a class or webinar: title, day, time, length and seats.
- (UIView *)newSessionCard:(MHKTokens *)t {
    NSDictionary *u = self.state.useCase;
    __weak typeof(self) weakSelf = self;
    NSMutableArray *views = [NSMutableArray arrayWithObject:[MHKUI h2:[NSString stringWithFormat:@"New %@", MHKNoun(u)] t:t]];
    if (_newError) [views addObject:[MHKUI alert:_newError tone:MHKToneError t:t]];
    [_newTitle applyTokens:t];
    [views addObject:_newTitle];
    [views addObject:[MHKUI label:@"Day" size:14 weight:UIFontWeightSemibold color:[t color:@"text"]]];
    NSDateFormatter *wd = [NSDateFormatter new], *dm = [NSDateFormatter new];
    [wd setLocalizedDateFormatFromTemplate:@"EEE"];
    [dm setLocalizedDateFormatFromTemplate:@"dMMM"];
    NSMutableArray *chips = [NSMutableArray array];
    for (NSDate *d in _days) {
        NSString *key = MHKYMD(d);
        [chips addObject:[MHKUI chip:[dm stringFromDate:d] sub:[wd stringFromDate:d] selected:[key isEqualToString:_newDay] disabled:NO t:t action:^{
            typeof(self) me = weakSelf;
            if (!me) return;
            me->_newDay = key;
            [me setNeedsRender];
        }]];
    }
    [views addObject:[MHKUI grid:chips perRow:4 spacing:8]];
    MHKStepperView *time = [[MHKStepperView alloc] initWithLabel:@"Starts at" t:t];
    time.step = 15;
    time.minimum = 0;
    time.maximum = 23 * 60 + 45;
    time.value = _newMinutes;
    time.display = ^NSString *(NSInteger v) { return [NSString stringWithFormat:@"%02ld:%02ld", (long)(v / 60), (long)(v % 60)]; };
    time.onChange = ^(NSInteger v) {
        typeof(self) me = weakSelf;
        if (me) me->_newMinutes = v;
    };
    [views addObject:time];
    MHKStepperView *length = [[MHKStepperView alloc] initWithLabel:@"Length (minutes)" t:t];
    length.step = 15;
    length.minimum = 15;
    length.maximum = 480;
    length.value = _newDuration;
    length.onChange = ^(NSInteger v) {
        typeof(self) me = weakSelf;
        if (me) me->_newDuration = v;
    };
    [views addObject:length];
    [_newSeats applyTokens:t];
    [views addObject:_newSeats];
    [views addObject:[MHKUI small:@"Times on this device's clock." t:t]];
    UIButton *add = [MHKUI button:[NSString stringWithFormat:@"Add %@", MHKNoun(u)] style:MHKButtonPrimary t:t action:^{ [weakSelf addSession]; }];
    if (_adding) [MHKUI setBusy:YES button:add];
    [views addObject:add];
    return [MHKUI card:views t:t];
}

@end
