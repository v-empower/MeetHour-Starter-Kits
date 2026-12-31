// Host dashboard › Contacts / Recordings (your Meet Hour account in live mode, samples in demo mode) and Webhooks (the
// latest events the kit received, and a signed test event: POST /api/kit/host/webhook-test).
#import "MHKScreens.h"
#import "MHKFill.h"
#import "MHKJSON.h"
#import "MHKProblems.h"

@implementation MHKHostListScreen {
    NSString *_kind;
    NSArray<NSDictionary *> *_items;
    MHKApiError *_error;
    NSString *_note;
    BOOL _sending;
}

- (instancetype)initWithState:(MHKAppState *)state kind:(NSString *)kind {
    if ((self = [super initWithState:state])) _kind = [kind copy];
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = [_kind isEqualToString:@"contacts"] ? @"Contacts" : [_kind isEqualToString:@"recordings"] ? @"Recordings" : @"Webhooks";
    [self load];
}

- (void)load {
    NSString *code = self.state.hostCode;
    if (!code) {
        [self backTo:MHKHostScreen.class fallback:nil];
        return;
    }
    _error = nil;
    MHKDone done = ^(NSDictionary *json, MHKApiError *error) {
        if (error.isHostAuth) {
            [self.state signOut];
            [self backTo:MHKHostScreen.class fallback:nil];
            return;
        }
        if (json) {
            NSString *key = [self->_kind isEqualToString:@"webhooks"] ? @"events" : self->_kind;
            self->_items = MHKArr(json[key]);
        } else {
            self->_error = error;
        }
        [self setNeedsRender];
    };
    if ([_kind isEqualToString:@"contacts"]) [self.state.client hostContacts:code done:done];
    else if ([_kind isEqualToString:@"recordings"]) [self.state.client hostRecordings:code done:done];
    else [self.state.client hostOverview:code done:done];
}

- (void)sendTest {
    _sending = YES;
    _note = nil;
    [self setNeedsRender];
    [self.state.client hostWebhookTest:self.state.hostCode done:^(NSDictionary *json, MHKApiError *error) {
        self->_sending = NO;
        self->_note = error ? MHKErrorMessage(error) : @"A signed test event was sent to the kit's webhook receiver.";
        [self load];
    }];
}

- (void)render {
    MHKTokens *t = self.t;
    __weak typeof(self) weakSelf = self;
    if ([_kind isEqualToString:@"webhooks"]) {
        [self.stack addArrangedSubview:[MHKUI muted:@"Meet Hour posts meeting events (join, leave, recordings) to <your kit URL>/api/webhooks/meethour, signed with MEETHOUR_WEBHOOK_SECRET." t:t]];
        UIButton *send = [MHKUI button:@"Send a test event" icon:@"zap" style:MHKButtonPrimary small:NO t:t action:^{ [weakSelf sendTest]; }];
        if (_sending) [MHKUI setBusy:YES button:send];
        [self.stack addArrangedSubview:send];
        if (_note) [self.stack addArrangedSubview:[MHKUI alert:_note tone:MHKToneInfo t:t]];
    }
    if (_error) {
        [self.stack addArrangedSubview:[MHKProblems loadProblem:_error apiBase:self.state.apiBase t:t retry:^{ [weakSelf load]; } settings:nil]];
        return;
    }
    if (!_items) {
        [self.stack addArrangedSubview:[MHKUI loading:@"Loading…" t:t]];
        return;
    }
    if (!_items.count) {
        NSString *empty = [_kind isEqualToString:@"recordings"]
            ? ([self.state.mode isEqualToString:@"live"] ? @"No recordings yet." : @"Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).")
            : [_kind isEqualToString:@"contacts"] ? @"No contacts yet." : @"No events yet.";
        [self.stack addArrangedSubview:[MHKUI muted:empty t:t]];
        return;
    }
    for (NSDictionary *item in _items) {
        if ([_kind isEqualToString:@"contacts"]) {
            [self.stack addArrangedSubview:[MHKUI listRow:MHKStr(item[@"name"]) subtitle:MHKStr(item[@"email"]) right:@[] t:t]];
        } else if ([_kind isEqualToString:@"recordings"]) {
            NSMutableArray *parts = [NSMutableArray array];
            if (MHKStrOrNil(item[@"date"])) [parts addObject:item[@"date"]];
            if (MHKStrOrNil(item[@"duration"])) [parts addObject:item[@"duration"]];
            [self.stack addArrangedSubview:[MHKUI listRow:MHKStr(item[@"name"]) subtitle:[parts componentsJoinedByString:@" · "] right:@[] t:t]];
        } else {
            BOOL verified = MHKIsTrue(item[@"verified"]);
            NSString *sub = [NSString stringWithFormat:@"%@%@", MHKFormatTime(item[@"receivedAt"], nil), MHKStrOrNil(item[@"meetingId"]) ? [@" · " stringByAppendingString:item[@"meetingId"]] : @""];
            [self.stack addArrangedSubview:[MHKUI listRow:MHKStr(item[@"type"]) subtitle:sub right:@[[MHKUI badge:verified ? @"Signature checked" : @"Not verified" tone:verified ? MHKToneLive : MHKToneWait t:t]] t:t]];
        }
    }
}

@end
