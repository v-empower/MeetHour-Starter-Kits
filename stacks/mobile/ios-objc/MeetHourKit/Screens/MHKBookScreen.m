// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
// A new booking goes to the payment step when it is unpaid (paid sessions, marketplace), else to the waiting room.
#import "MHKScreens.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKJSON.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"

@implementation MHKBookScreen {
    NSArray<NSDate *> *_days;
    NSString *_day;
    NSArray<NSDictionary *> *_slots;
    NSString *_timezone;
    NSArray<NSDictionary *> *_sessions;
    NSString *_pick;
    MHKApiError *_loadError;
    NSString *_error;
    BOOL _busy;
    MHKField *_name, *_email, *_notes;
}

- (instancetype)initWithState:(MHKAppState *)state {
    if ((self = [super initWithState:state])) {
        _days = MHKNextWeekdays(7, NSDate.date);
        _day = MHKYMD(_days.firstObject);
        _pick = @"";
        MHKBookModel *m = MHKBookModelMake(state.useCase);
        _name = [[MHKField alloc] initWithLabel:m.name];
        _name.textField.textContentType = UITextContentTypeName;
        _name.maxLength = 60;
        _email = [[MHKField alloc] initWithLabel:m.email];
        _email.textField.textContentType = UITextContentTypeEmailAddress;
        _email.textField.keyboardType = UIKeyboardTypeEmailAddress;
        _email.textField.autocapitalizationType = UITextAutocapitalizationTypeNone;
        _email.textField.autocorrectionType = UITextAutocorrectionTypeNo;
        if (m.notes) {
            _notes = [[MHKField alloc] initWithLabel:m.notes];
            _notes.maxLength = 500;
        }
        __weak typeof(self) weakSelf = self;
        _name.onReturn = ^{ [weakSelf.view endEditing:YES]; };
        _email.onReturn = ^{ [weakSelf.view endEditing:YES]; };
    }
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    [self load];
}

- (void)load {
    _loadError = nil;
    NSString *flow = MHKFlow(self.state.useCase);
    if ([flow isEqualToString:@"one_to_one"]) {
        _slots = nil;
        [self setNeedsRender];
        NSString *day = _day;
        [self.state.client slotsForDate:day done:^(NSDictionary *json, MHKApiError *error) {
            if (![day isEqualToString:self->_day]) return;
            if (json) [self showSlots:MHKArr(json[@"slots"]) timezone:MHKStrOrNil(json[@"timezone"])];
            else {
                self->_loadError = error;
                [self setNeedsRender];
            }
        }];
    } else if ([flow isEqualToString:@"group"] || [flow isEqualToString:@"webinar"]) {
        [self.state.client sessions:^(NSDictionary *json, MHKApiError *error) {
            if (json) [self showSessions:MHKArr(json[@"sessions"])];
            else {
                self->_loadError = error;
                [self setNeedsRender];
            }
        }];
    }
}

- (void)showSlots:(NSArray<NSDictionary *> *)slots timezone:(NSString *)timezone {
    _slots = slots;
    _timezone = timezone;
    _loadError = nil;
    [self setNeedsRender];
}

- (void)showSessions:(NSArray<NSDictionary *> *)sessions {
    _sessions = sessions;
    _loadError = nil;
    if (!_pick.length) {
        for (NSDictionary *s in sessions) {
            if (MHKNum(s[@"seatsLeft"], 0) > 0) {
                _pick = MHKStr(s[@"id"]);
                break;
            }
        }
    }
    [self setNeedsRender];
}

- (void)fail:(NSString *)message {
    _error = message;
    [self setNeedsRender];
}

- (void)submit {
    NSDictionary *u = self.state.useCase;
    NSString *flow = MHKFlow(u);
    _error = nil;
    NSString *name = [_name.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSString *email = [_email.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    BOOL queue = [flow isEqualToString:@"queue"];
    if (!queue && !_pick.length) return [self fail:[flow isEqualToString:@"one_to_one"] ? @"Please pick a time." : @"Please pick a session."];
    if (!name.length) return [self fail:@"Please enter your name."];
    if ((!queue || email.length) && !MHKValidEmail(email)) return [self fail:@"Please enter a valid e-mail address."];
    [self.view endEditing:YES];
    _busy = YES;
    [self setNeedsRender];
    NSMutableDictionary *body = [@{@"name": name, @"email": email, @"notes": [_notes.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet] ?: @""} mutableCopy];
    if ([flow isEqualToString:@"one_to_one"]) body[@"startsAt"] = _pick;
    if ([flow isEqualToString:@"group"] || [flow isEqualToString:@"webinar"]) body[@"sessionId"] = _pick;
    [self.state.client book:body done:^(NSDictionary *json, MHKApiError *error) {
        if (!json) {
            self->_busy = NO;
            if (error.isUnreachable) self->_loadError = error;
            else self->_error = MHKErrorMessage(error);
            [self setNeedsRender];
            // A taken slot or a full session: show the fresh picture.
            if ([error.code isEqualToString:@"taken"] || [error.code isEqualToString:@"full"]) [self load];
            return;
        }
        NSDictionary *booking = MHKDict(json[@"booking"]), *session = MHKDict(json[@"session"]);
        NSString *token = MHKStr(json[@"guestToken"]);
        NSString *bookingId = MHKStr(booking[@"id"]);
        [self.state.store saveBooking:@{
            @"id": bookingId, @"title": MHKStr(session[@"title"]), @"startsAt": MHKStr(session[@"startsAt"]),
            @"durationMin": @(MHKNum(session[@"durationMin"], 30)), @"name": MHKStr(booking[@"name"]), @"email": MHKStr(booking[@"email"]),
        } token:token];
        // Paid bookings: the payment step first (the seat is held meanwhile).
        MHKBookModel *m = MHKBookModelMake(u);
        UIViewController *next = [[m nextFor:booking] isEqualToString:@"/pay"]
            ? [[MHKPayScreen alloc] initWithState:self.state bookingId:bookingId token:token]
            : [[MHKWaitingScreen alloc] initWithState:self.state bookingId:bookingId token:token];
        [self replaceWith:next];
    }];
}

- (void)render {
    NSDictionary *u = self.state.useCase;
    MHKTokens *t = self.t;
    MHKBookModel *m = MHKBookModelMake(u);
    self.title = m.title;
    __weak typeof(self) weakSelf = self;
    if (m.intro.length) [self.stack addArrangedSubview:[MHKUI muted:m.intro t:t]];
    if (_loadError) {
        [self.stack addArrangedSubview:[MHKProblems loadProblem:_loadError apiBase:self.state.apiBase t:t retry:^{ [weakSelf load]; } settings:^{
            typeof(self) me = weakSelf;
            if (me) [me push:[[MHKSettingsScreen alloc] initWithState:me.state]];
        }]];
    }

    if ([m.picker isEqualToString:@"slots"]) {
        NSMutableArray *chips = [NSMutableArray array];
        NSDateFormatter *wd = [NSDateFormatter new], *dm = [NSDateFormatter new];
        [wd setLocalizedDateFormatFromTemplate:@"EEE"];
        [dm setLocalizedDateFormatFromTemplate:@"dMMM"];
        for (NSDate *d in _days) {
            NSString *key = MHKYMD(d);
            UIButton *chip = [MHKUI chip:[dm stringFromDate:d] sub:[wd stringFromDate:d] selected:[key isEqualToString:_day] disabled:NO t:t action:^{
                typeof(self) me = weakSelf;
                if (!me) return;
                me->_day = key;
                me->_pick = @"";
                [me load];
            }];
            [chip.widthAnchor constraintGreaterThanOrEqualToConstant:76].active = YES;
            [chips addObject:chip];
        }
        UIScrollView *dayScroll = [UIScrollView new];
        dayScroll.showsHorizontalScrollIndicator = NO;
        UIStackView *dayRow = [MHKUI hstack:chips spacing:8];
        dayRow.alignment = UIStackViewAlignmentFill;
        dayRow.translatesAutoresizingMaskIntoConstraints = NO;
        [dayScroll addSubview:dayRow];
        [NSLayoutConstraint activateConstraints:@[
            [dayRow.topAnchor constraintEqualToAnchor:dayScroll.contentLayoutGuide.topAnchor],
            [dayRow.bottomAnchor constraintEqualToAnchor:dayScroll.contentLayoutGuide.bottomAnchor],
            [dayRow.leadingAnchor constraintEqualToAnchor:dayScroll.contentLayoutGuide.leadingAnchor],
            [dayRow.trailingAnchor constraintEqualToAnchor:dayScroll.contentLayoutGuide.trailingAnchor],
            [dayRow.heightAnchor constraintEqualToAnchor:dayScroll.frameLayoutGuide.heightAnchor],
        ]];
        [dayScroll.heightAnchor constraintEqualToConstant:64].active = YES;
        dayScroll.accessibilityLabel = @"Day";
        NSMutableArray *card = [NSMutableArray arrayWithObjects:[MHKUI h2:m.pickerTitle t:t], dayScroll, nil];
        if (!_slots) {
            if (!_loadError) [card addObject:[MHKUI loading:@"Loading…" t:t]];
        } else if (!_slots.count) {
            [card addObject:[MHKUI muted:m.noSlots t:t]];
        } else {
            NSMutableArray *times = [NSMutableArray array];
            for (NSDictionary *slot in _slots) {
                NSString *startsAt = MHKStr(slot[@"startsAt"]);
                BOOL available = MHKIsTrue(slot[@"available"]);
                [times addObject:[MHKUI chip:MHKFormatClock(startsAt, nil) sub:nil selected:[_pick isEqualToString:startsAt] disabled:!available t:t action:^{
                    typeof(self) me = weakSelf;
                    if (!me) return;
                    me->_pick = startsAt;
                    [me setNeedsRender];
                }]];
            }
            UIStackView *grid = [MHKUI grid:times perRow:3 spacing:8];
            grid.accessibilityLabel = @"Time";
            [card addObject:grid];
        }
        NSString *zone = NSTimeZone.localTimeZone.name;
        NSString *note = [NSString stringWithFormat:@"Times in your time zone (%@).", zone];
        if (_timezone.length && ![_timezone isEqualToString:zone]) {
            note = [note stringByAppendingFormat:@" The %@ works in %@.", [MHKStr(u[@"hostLabel"]) lowercaseString], _timezone];
        }
        [card addObject:[MHKUI small:note t:t]];
        [self.stack addArrangedSubview:[MHKUI card:card t:t]];
    } else if ([m.picker isEqualToString:@"sessions"]) {
        NSMutableArray *card = [NSMutableArray arrayWithObject:[MHKUI h2:m.pickerTitle t:t]];
        if (!_sessions) {
            if (!_loadError) [card addObject:[MHKUI loading:@"Loading…" t:t]];
        } else if (!_sessions.count) {
            [card addObject:[MHKUI muted:@"Nothing scheduled yet." t:t]];
        }
        for (NSDictionary *s in _sessions) {
            NSString *sid = MHKStr(s[@"id"]);
            NSInteger seatsLeft = (NSInteger)MHKNum(s[@"seatsLeft"], 0);
            BOOL selected = [_pick isEqualToString:sid];
            BOOL live = [MHKStr(s[@"status"]) isEqualToString:@"live"];
            NSString *seats = MHKSeatsLabel(u, seatsLeft);
            UIView *texts = [MHKUI vstack:@[
                [MHKUI label:MHKStr(s[@"title"]) size:16 weight:UIFontWeightSemibold color:[t color:@"text"]],
                [MHKUI small:[NSString stringWithFormat:@"%@ · %ld min", MHKFormatTime(s[@"startsAt"], nil), (long)MHKNum(s[@"durationMin"], 0)] t:t],
                [MHKUI badge:live ? [@"Live · " stringByAppendingString:seats] : seats tone:live ? MHKToneLive : seatsLeft ? MHKToneNeutral : MHKToneWait t:t],
            ] spacing:4];
            texts.userInteractionEnabled = NO;
            UIControl *row = [UIControl new];
            texts.translatesAutoresizingMaskIntoConstraints = NO;
            [row addSubview:texts];
            [NSLayoutConstraint activateConstraints:@[
                [texts.topAnchor constraintEqualToAnchor:row.topAnchor constant:14],
                [texts.bottomAnchor constraintEqualToAnchor:row.bottomAnchor constant:-14],
                [texts.leadingAnchor constraintEqualToAnchor:row.leadingAnchor constant:14],
                [texts.trailingAnchor constraintEqualToAnchor:row.trailingAnchor constant:-14],
            ]];
            row.layer.cornerRadius = 12;
            row.layer.borderWidth = selected ? 2 : 1;
            row.layer.borderColor = (selected ? [t color:@"primary"] : [t color:@"border"]).CGColor;
            row.backgroundColor = selected ? [t color:@"primarySoft"] : [t color:@"card"];
            row.alpha = seatsLeft ? 1 : 0.55;
            row.enabled = seatsLeft > 0;
            row.isAccessibilityElement = YES;
            row.accessibilityTraits = UIAccessibilityTraitButton | (selected ? UIAccessibilityTraitSelected : 0) | (seatsLeft ? 0 : UIAccessibilityTraitNotEnabled);
            row.accessibilityLabel = [NSString stringWithFormat:@"%@, %@, %ld minutes, %@", MHKStr(s[@"title"]), MHKFormatTime(s[@"startsAt"], nil), (long)MHKNum(s[@"durationMin"], 0), seats];
            [row addAction:[UIAction actionWithHandler:^(__kindof UIAction *a) {
                typeof(self) me = weakSelf;
                if (!me) return;
                me->_pick = sid;
                [me setNeedsRender];
            }] forControlEvents:UIControlEventTouchUpInside];
            [card addObject:row];
        }
        [self.stack addArrangedSubview:[MHKUI card:card t:t]];
    }

    NSMutableArray *form = [NSMutableArray array];
    if (_error) [form addObject:[MHKUI alert:_error tone:MHKToneError t:t]];
    for (MHKField *f in @[_name, _email]) {
        [f applyTokens:t];
        [form addObject:f];
    }
    if (_notes) {
        [_notes applyTokens:t];
        [form addObject:_notes];
    }
    UIButton *submit = [MHKUI button:m.submit style:MHKButtonPrimary t:t action:^{ [weakSelf submit]; }];
    submit.accessibilityIdentifier = @"book-submit";
    if (_busy) [MHKUI setBusy:YES button:submit];
    [form addObject:submit];
    NSString *note = MHKDemoBookedNote(u, self.state.mode);
    if (note) [form addObject:[MHKUI small:note t:t]];
    [self.stack addArrangedSubview:[MHKUI card:form t:t]];
}

@end
