// Payment step (paid bookings: paid sessions, marketplace): what the booking costs and a Pay button. Test payments (no
// STRIPE_SECRET_KEY on the kit server) are marked paid at once and say so; with Stripe the app opens Checkout in the
// system browser and asks for the booking again (GET /bookings/{id}) when it comes back to the front. Once paid, on to
// the waiting room, where the person joins.
#import "MHKScreens.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKJSON.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"

@implementation MHKPayScreen {
    NSString *_bookingId, *_token;
    BOOL _noToken;
    NSDictionary *_booking, *_session;
    MHKApiError *_error;
    NSString *_actionError, *_note;
    BOOL _busy, _checking, _away;
}

- (instancetype)initWithState:(MHKAppState *)state bookingId:(NSString *)bookingId token:(NSString *)token {
    if ((self = [super initWithState:state])) {
        _bookingId = [bookingId copy];
        _token = token.length ? [token copy] : [state.store bookingToken:bookingId];
        _noToken = !_token.length;
    }
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = MHKPayCopy(self.state.useCase)[@"title"];
    if (!_noToken) [self refresh];
}

- (void)appDidBecomeActive {
    // Back from Stripe Checkout in the browser: is it paid now?
    if (_away) [self refresh];
}

- (void)refresh {
    [self.state.client booking:_bookingId token:_token done:^(NSDictionary *json, MHKApiError *error) {
        self->_checking = NO;
        if (json) {
            [self showBooking:MHKDict(json[@"booking"]) session:MHKDict(json[@"session"])];
        } else {
            self->_error = error;
            [self setNeedsRender];
        }
    }];
}

- (void)showBooking:(NSDictionary *)booking session:(NSDictionary *)session {
    _booking = booking;
    _session = session;
    _error = nil;
    if (MHKIsPaid(booking)) {
        _away = NO;
        _note = nil;
    }
    [self setNeedsRender];
}

- (void)pay {
    _actionError = nil;
    _note = nil;
    _busy = YES;
    [self setNeedsRender];
    [self.state.client pay:_bookingId token:_token returnUrl:nil done:^(NSDictionary *json, MHKApiError *error) {
        self->_busy = NO;
        if (!json) {
            self->_actionError = MHKErrorMessage(error);
            [self setNeedsRender];
            // Nothing to pay after all (paid elsewhere, or the kit stopped taking payments): show the fresh booking.
            if ([error.code isEqualToString:@"no_payment"]) [self refresh];
            return;
        }
        MHKOutcome *out = MHKPayOutcome(json);
        self->_booking = out.value;
        if (out.kind == MHKOutcomeCheckout) {
            MHKPayModel *copy = MHKPayModelMake(self.state.useCase, out.value, self.state.payments, self.state.mode);
            self->_note = copy.back;
            self->_away = YES;
            [self openURL:out.url];
        }
        [self setNeedsRender];
    }];
}

- (void)goOn {
    [self replaceWith:[[MHKWaitingScreen alloc] initWithState:self.state bookingId:_bookingId token:_token]];
}

- (void)render {
    NSDictionary *u = self.state.useCase;
    MHKTokens *t = self.t;
    __weak typeof(self) weakSelf = self;
    MHKAction home = ^{ [weakSelf backToRoot]; };
    if (_noToken) {
        [self.stack addArrangedSubview:[MHKUI card:@[
            [MHKUI h2:[NSString stringWithFormat:@"This %@ is not on this device", MHKNoun(u)] t:t],
            [MHKUI muted:@"Open it on the device you booked it with, or book again." t:t],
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
    MHKPayModel *m = MHKPayModelMake(u, _booking, self.state.payments, self.state.mode);
    NSMutableArray *main = [NSMutableArray arrayWithObjects:
        [MHKUI h2:MHKStr(_session[@"title"]) t:t],
        [MHKUI muted:[NSString stringWithFormat:@"%@ · %ld min", MHKFormatTime(_session[@"startsAt"], nil), (long)MHKNum(_session[@"durationMin"], 0)] t:t], nil];
    NSMutableArray *priceRow = [NSMutableArray array];
    if (m.amount) {
        UILabel *amount = [MHKUI label:m.amount size:30 weight:UIFontWeightHeavy color:[t color:@"text"]];
        amount.accessibilityLabel = m.label ? [NSString stringWithFormat:@"%@: %@", m.label, m.amount] : m.amount;
        [amount setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
        [priceRow addObject:amount];
    }
    if (m.label) {
        UILabel *label = [MHKUI muted:m.label t:t];
        [label setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
        [priceRow addObject:label];
    }
    [priceRow addObject:[UIView new]];
    UIStackView *price = [MHKUI hstack:priceRow spacing:12];
    price.alignment = UIStackViewAlignmentFirstBaseline;
    [main addObject:price];
    [main addObject:[MHKUI badge:m.status tone:m.paid ? MHKToneLive : MHKToneWait t:t]];
    if (m.paid) {
        UIButton *next = [MHKUI button:@"Continue" icon:@"arrow-right" style:MHKButtonPrimary small:NO t:t action:^{ [weakSelf goOn]; }];
        next.accessibilityIdentifier = @"pay-continue";
        [main addObject:next];
    } else {
        [main addObject:[MHKUI muted:m.required t:t]];
        UIButton *pay = [MHKUI button:m.button icon:@"credit-card" style:MHKButtonPrimary small:NO t:t action:^{ [weakSelf pay]; }];
        pay.accessibilityIdentifier = @"pay";
        if (_busy) [MHKUI setBusy:YES button:pay];
        [main addObject:pay];
    }
    if (m.testNotice) [main addObject:[MHKUI alert:m.testNotice tone:MHKToneInfo t:t]];
    if (_note) [main addObject:[MHKUI alert:_note tone:MHKToneInfo t:t]];
    if (!m.paid && _away) {
        UIButton *check = [MHKUI button:@"Refresh" icon:@"refresh-cw" style:MHKButtonGhost small:NO t:t action:^{
            typeof(self) me = weakSelf;
            if (!me) return;
            me->_checking = YES;
            [me setNeedsRender];
            [me refresh];
        }];
        if (_checking) [MHKUI setBusy:YES button:check];
        [main addObject:check];
    }
    if (_actionError) [main addObject:[MHKUI alert:_actionError tone:MHKToneError t:t]];
    [self.stack addArrangedSubview:[MHKUI card:main t:t]];

    NSMutableArray *rows = [NSMutableArray arrayWithObject:@[@"Name", MHKStr(_booking[@"name"])]];
    if (MHKStrOrNil(_booking[@"email"])) [rows addObject:@[@"E-mail", _booking[@"email"]]];
    NSMutableArray *details = [NSMutableArray arrayWithObjects:[MHKUI keyValue:rows t:t],
        [MHKUI small:[NSString stringWithFormat:@"Your place is held while you pay. This %@ is saved on this device.", MHKNoun(u)] t:t], nil];
    if (m.demoNote) [details addObject:[MHKUI small:m.demoNote t:t]];
    [self.stack addArrangedSubview:[MHKUI card:details t:t]];
}

@end
