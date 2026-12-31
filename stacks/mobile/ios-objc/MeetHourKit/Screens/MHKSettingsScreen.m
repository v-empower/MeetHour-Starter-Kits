// Settings: the kit server address. Empty = kit.config.json "apiUrl", else localhost on "apiPort" (the iOS Simulator
// shares the computer's network). On a phone, put your computer's address here (http://192.168.1.20:3000) or your
// deployed kit's URL. "Check" asks GET /api/kit/health.
#import "MHKScreens.h"
#import "MHKJSON.h"

@implementation MHKSettingsScreen {
    MHKField *_address;
    NSString *_result;
    BOOL _resultIsError, _checking;
}

- (instancetype)initWithState:(MHKAppState *)state {
    if ((self = [super initWithState:state])) {
        _address = [[MHKField alloc] initWithLabel:@"Kit server address"];
        _address.textField.keyboardType = UIKeyboardTypeURL;
        _address.textField.autocapitalizationType = UITextAutocapitalizationTypeNone;
        _address.textField.autocorrectionType = UITextAutocorrectionTypeNo;
        _address.textField.textContentType = UITextContentTypeURL;
        _address.textField.placeholder = state.defaultApiBase;
        _address.textField.returnKeyType = UIReturnKeyDone;
        _address.text = state.store.serverAddress ?: @"";
        _address.textField.accessibilityIdentifier = @"server-address";
        __weak typeof(self) weakSelf = self;
        _address.onReturn = ^{ [weakSelf save]; };
    }
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = @"Settings";
}

- (void)save {
    [self.view endEditing:YES];
    [self.state setServerAddress:_address.text];
    [self check];
}

- (void)reset {
    _address.text = @"";
    [self save];
}

- (void)check {
    _checking = YES;
    _result = nil;
    [self setNeedsRender];
    [self.state.client health:^(NSDictionary *json, MHKApiError *error) {
        self->_checking = NO;
        if (json) {
            self->_resultIsError = NO;
            self->_result = [NSString stringWithFormat:@"The kit server answers: %@ mode, theme %@, use case %@ (kit API %@).", MHKStr(json[@"mode"]),
                                                       MHKStr(json[@"theme"]), MHKStr(json[@"useCase"]), MHKStr(json[@"version"])];
        } else {
            self->_resultIsError = YES;
            self->_result = MHKErrorMessage(error);
        }
        [self setNeedsRender];
    }];
}

- (void)render {
    MHKTokens *t = self.t;
    MHKAppState *s = self.state;
    __weak typeof(self) weakSelf = self;
    [_address applyTokens:t];
    NSMutableArray *views = [NSMutableArray arrayWithObjects:
        [MHKUI h2:@"Kit server" t:t],
        [MHKUI muted:@"The app talks to the kit's web app (its kit API). On the iOS Simulator that is localhost; on a phone, enter your computer's address (http://<computer IP>:<port>) or your deployed kit's URL." t:t],
        _address,
        [MHKUI small:[NSString stringWithFormat:@"Now: %@. Empty: %@ (kit.config.json).", s.apiBase, s.defaultApiBase] t:t], nil];
    UIButton *save = [MHKUI button:@"Save and check" style:MHKButtonPrimary t:t action:^{ [weakSelf save]; }];
    save.accessibilityIdentifier = @"settings-save";
    if (_checking) [MHKUI setBusy:YES button:save];
    [views addObject:save];
    if (s.store.serverAddress.length) [views addObject:[MHKUI button:@"Use kit.config.json" style:MHKButtonGhost t:t action:^{ [weakSelf reset]; }]];
    if (_result) [views addObject:[MHKUI alert:_result tone:_resultIsError ? MHKToneError : MHKToneInfo t:t]];
    [self.stack addArrangedSubview:[MHKUI card:views t:t]];

    NSString *version = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"";
    [self.stack addArrangedSubview:[MHKUI card:@[
        [MHKUI h2:@"This app" t:t],
        [MHKUI keyValue:@[
            @[@"App", s.appName],
            @[@"Theme", MHKStr(s.theme[@"name"])],
            @[@"Use case", MHKStr(s.useCase[@"name"])],
            @[@"Mode", s.mode ?: @"(server not reached)"],
            @[@"From", [s.source isEqualToString:@"server"] ? @"the kit server" : @"the bundled kit.config.json"],
            @[@"Version", version],
        ] t:t],
        [MHKUI small:@"Meetings open with the Meet Hour iOS SDK (MeetHourSDK)." t:t],
    ] t:t]];
}

@end
