#import "MHKShopPanel.h"
#import "MHKFeatures.h"
#import "MHKFill.h"
#import "MHKHeroView.h"
#import "MHKJSON.h"
#import "MHKProblems.h"
#import "MHKScreenModels.h"
#import "MHKUI.h"

@implementation MHKShopPanel {
    MHKAppState *_state;
    MHKTokens * (^_tokens)(void);
    NSArray<NSDictionary *> *_products;
    MHKApiError *_loadError;
    NSString *_open;
    NSInteger _quantity;
    BOOL _busy, _refreshing, _away, _renderPending;
    NSString *_error, *_note;
    NSArray<NSDictionary *> *_orders;
    MHKField *_name, *_email;
}

- (instancetype)initWithState:(MHKAppState *)state tokens:(MHKTokens * (^)(void))tokens {
    if ((self = [super init])) {
        _state = state;
        _tokens = [tokens copy];
        _view = [MHKUI vstack:@[] spacing:14];
        _view.accessibilityIdentifier = @"shop";
        _quantity = 1;
        _orders = state.store.orders;
        MHKShopModel *m = MHKShopModelMake(state.useCase, state.payments, @[]);
        _name = [[MHKField alloc] initWithLabel:m.nameLabel];
        _name.textField.textContentType = UITextContentTypeName;
        _name.maxLength = 60;
        _email = [[MHKField alloc] initWithLabel:m.emailLabel];
        _email.textField.textContentType = UITextContentTypeEmailAddress;
        _email.textField.keyboardType = UIKeyboardTypeEmailAddress;
        _email.textField.autocapitalizationType = UITextAutocapitalizationTypeNone;
        _email.textField.autocorrectionType = UITextAutocorrectionTypeNo;
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(editingEnded:) name:UITextFieldTextDidEndEditingNotification object:nil];
        [self render];
    }
    return self;
}

- (void)dealloc {
    [NSNotificationCenter.defaultCenter removeObserver:self];
}

- (void)editingEnded:(NSNotification *)n {
    if ((n.object == _name.textField || n.object == _email.textField) && _renderPending) {
        _renderPending = NO;
        dispatch_async(dispatch_get_main_queue(), ^{
            [self render];
        });
    }
}

- (void)prefillName:(NSString *)name email:(NSString *)email {
    NSString *n = [MHKStr(name) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSString *e = [MHKStr(email) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!_name.text.length) _name.text = n;
    if (!_email.text.length) _email.text = e;
}

- (void)load {
    _loadError = nil;
    [_state.client products:^(NSDictionary *json, MHKApiError *error) {
        if (json) self->_products = MHKArr(json[@"products"]);
        else self->_loadError = error;
        [self render];
    }];
    [self refreshOrders];
}

- (void)showProducts:(NSArray<NSDictionary *> *)products {
    _products = products;
    _loadError = nil;
    [self render];
}

- (void)refreshOrders {
    _orders = _state.store.orders;
    NSArray *open = MHKOrdersToRefresh(_orders);
    if (!open.count) {
        _away = NO;
        [self render];
        return;
    }
    dispatch_group_t group = dispatch_group_create();
    for (NSDictionary *o in open) {
        NSString *orderId = MHKStr(o[@"id"]);
        NSString *token = [_state.store orderToken:orderId];
        if (!token) continue;
        dispatch_group_enter(group);
        [_state.client getOrder:orderId token:token done:^(NSDictionary *json, MHKApiError *error) {
            if (json) [self->_state.store updateOrder:orderId status:MHKStr(MHKDict(json[@"order"])[@"status"])];
            // Gone from the kit server (a fresh store): forget it here too.
            else if (error.status == 404) [self->_state.store forgetOrder:orderId];
            dispatch_group_leave(group);
        }];
    }
    dispatch_group_notify(group, dispatch_get_main_queue(), ^{
        self->_orders = self->_state.store.orders;
        if (!MHKOrdersToRefresh(self->_orders).count) self->_away = NO;
        self->_refreshing = NO;
        [self render];
    });
}

- (void)appDidBecomeActive {
    if (_away) [self refreshOrders];
}

- (void)choose:(NSDictionary *)product {
    _open = MHKStr(product[@"id"]);
    _quantity = 1;
    _error = nil;
    _note = nil;
    [self render];
}

- (void)buy:(NSDictionary *)product {
    _error = nil;
    _note = nil;
    NSString *problem = MHKBuyerProblem(_name.text, _email.text);
    if (problem) {
        _error = problem;
        [self render];
        return;
    }
    [_name.textField resignFirstResponder];
    [_email.textField resignFirstResponder];
    _busy = YES;
    [self render];
    NSDictionary *body = @{
        @"productId": MHKStr(product[@"id"]),
        @"quantity": @(MHKClampQuantity(_quantity)),
        @"name": [_name.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet],
        @"email": [_email.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet],
    };
    [_state.client order:body done:^(NSDictionary *json, MHKApiError *error) {
        self->_busy = NO;
        if (!json) {
            self->_error = MHKErrorMessage(error);
            [self render];
            return;
        }
        NSDictionary *o = MHKDict(json[@"order"]);
        [self->_state.store saveOrder:@{
            @"id": MHKStr(o[@"id"]), @"productName": MHKStr(o[@"productName"]), @"quantity": @(MHKNum(o[@"quantity"], 1)),
            @"amount": @(MHKNum(o[@"amount"], 0)), @"currency": MHKStr(o[@"currency"]), @"status": MHKStr(o[@"status"]),
            @"createdAt": MHKStr(o[@"createdAt"]), @"buyerName": MHKStr(o[@"buyerName"]), @"buyerEmail": MHKStr(o[@"buyerEmail"]),
        } token:MHKStr(json[@"orderToken"])];
        self->_orders = self->_state.store.orders;
        MHKOutcome *out = MHKOrderOutcome(json);
        MHKShopModel *copy = MHKShopModelMake(self->_state.useCase, self->_state.payments, @[]);
        self->_open = nil;
        if (out.kind == MHKOutcomePaid) {
            self->_note = copy.ordered;
        } else if (out.kind == MHKOutcomeCheckout) {
            self->_note = copy.back;
            self->_away = YES;
            NSURL *url = [NSURL URLWithString:out.url];
            if (url) [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
        } else {
            self->_note = copy.unpaid;
        }
        [self render];
    }];
}

- (void)render {
    if (_name.textField.isFirstResponder || _email.textField.isFirstResponder) {
        _renderPending = YES;
        return;
    }
    for (UIView *v in _view.arrangedSubviews) {
        [_view removeArrangedSubview:v];
        [v removeFromSuperview];
    }
    MHKTokens *t = _tokens();
    [_name applyTokens:t];
    [_email applyTokens:t];
    MHKShopModel *m = MHKShopModelMake(_state.useCase, _state.payments, _products ?: @[]);
    __weak typeof(self) weakSelf = self;
    [_view addArrangedSubview:[MHKUI h2:m.title t:t]];
    if (m.testNotice) [_view addArrangedSubview:[MHKUI small:m.testNotice t:t]];
    if (_loadError) {
        [_view addArrangedSubview:[MHKProblems loadProblem:_loadError apiBase:_state.apiBase t:t retry:^{ [weakSelf load]; } settings:nil]];
    }
    if (_note) [_view addArrangedSubview:[MHKUI alert:_note tone:MHKToneInfo t:t]];
    if (!_products) {
        if (!_loadError) [_view addArrangedSubview:[MHKUI loading:@"Loading…" t:t]];
    } else if (!_products.count) {
        [_view addArrangedSubview:[MHKUI muted:@"Nothing on offer right now." t:t]];
    }
    [_products enumerateObjectsUsingBlock:^(NSDictionary *p, NSUInteger i, BOOL *stop) {
        NSDictionary *item = m.items[i];
        NSMutableArray *texts = [NSMutableArray arrayWithObject:[MHKUI h3:item[@"name"] t:t]];
        if ([item[@"description"] length]) [texts addObject:[MHKUI small:item[@"description"] t:t]];
        [texts addObject:[MHKUI label:item[@"price"] size:17 weight:UIFontWeightBold color:[t color:@"text"]]];
        UIView *art = [MHKUI iconTile:MHKStrOrNil(self->_state.theme[@"icon"]) ?: @"shopping-bag" t:t];
        UIStackView *head = [MHKUI hstack:@[art, [MHKUI vstack:texts spacing:2]] spacing:14];
        head.alignment = UIStackViewAlignmentTop;
        NSString *imageUrl = MHKStrOrNil(p[@"imageUrl"]);
        if (imageUrl) {
            UIImageView *photo = [UIImageView new];
            photo.contentMode = UIViewContentModeScaleAspectFill;
            photo.clipsToBounds = YES;
            photo.layer.cornerRadius = 12;
            photo.translatesAutoresizingMaskIntoConstraints = NO;
            [NSLayoutConstraint activateConstraints:@[[photo.widthAnchor constraintEqualToConstant:56], [photo.heightAnchor constraintEqualToConstant:56]]];
            MHKLoadImage(imageUrl, ^(UIImage *image) { photo.image = image; });
            [head removeArrangedSubview:art];
            [art removeFromSuperview];
            [head insertArrangedSubview:photo atIndex:0];
        }
        NSMutableArray *parts = [NSMutableArray arrayWithObject:head];
        if ([self->_open isEqualToString:MHKStr(p[@"id"])]) {
            if (self->_error) [parts addObject:[MHKUI alert:self->_error tone:MHKToneError t:t]];
            [parts addObject:self->_name];
            [parts addObject:self->_email];
            MHKStepperView *qty = [[MHKStepperView alloc] initWithLabel:m.quantity t:t];
            qty.minimum = 1;
            qty.maximum = MHKMaxQuantity;
            qty.value = self->_quantity;
            UIButton *order = [MHKUI button:[m orderButtonFor:p quantity:self->_quantity] style:MHKButtonPrimary t:t action:^{
                [weakSelf buy:p];
            }];
            order.accessibilityIdentifier = [@"buy-" stringByAppendingString:MHKStr(p[@"id"])];
            qty.onChange = ^(NSInteger v) {
                typeof(self) s = weakSelf;
                if (!s) return;
                s->_quantity = v;
                UIButtonConfiguration *c = order.configuration;
                c.title = [m orderButtonFor:p quantity:v];
                order.configuration = c;
                order.accessibilityLabel = c.title;
            };
            [parts addObject:qty];
            if (self->_busy) [MHKUI setBusy:YES button:order];
            [parts addObject:order];
            UIButton *cancel = [MHKUI button:@"Cancel" icon:nil style:MHKButtonGhost small:YES t:t action:^{
                typeof(self) s = weakSelf;
                if (!s) return;
                s->_open = nil;
                [s render];
            }];
            cancel.enabled = !self->_busy;
            [parts addObject:cancel];
        } else {
            UIButton *buy = [MHKUI button:m.buy style:MHKButtonSecondary t:t action:^{ [weakSelf choose:p]; }];
            buy.accessibilityLabel = item[@"buyLabel"];
            [parts addObject:buy];
        }
        [self->_view addArrangedSubview:[MHKUI card:parts t:t]];
    }];
    if (_orders.count) {
        NSMutableArray *rows = [NSMutableArray arrayWithObject:[MHKUI h3:m.ordersTitle t:t]];
        for (NSDictionary *o in _orders) {
            NSInteger q = (NSInteger)MHKNum(o[@"quantity"], 1);
            NSString *title = q > 1 ? [NSString stringWithFormat:@"%@ × %ld", MHKStr(o[@"productName"]), (long)q] : MHKStr(o[@"productName"]);
            BOOL paid = [MHKStr(o[@"status"]) isEqualToString:@"paid"];
            NSString *sub = [NSString stringWithFormat:@"%@ · %@", MHKFormatMoney(MHKNum(o[@"amount"], 0), o[@"currency"], nil), MHKFormatTime(o[@"createdAt"], nil)];
            [rows addObject:[MHKUI listRow:title subtitle:sub right:@[[MHKUI badge:paid ? m.paid : m.unpaid tone:paid ? MHKToneLive : MHKToneWait t:t]] t:t]];
        }
        if (MHKOrdersToRefresh(_orders).count) {
            [rows addObject:[MHKUI small:m.back t:t]];
            UIButton *refresh = [MHKUI button:@"Refresh" icon:@"refresh-cw" style:MHKButtonGhost small:YES t:t action:^{
                typeof(self) s = weakSelf;
                if (!s) return;
                s->_refreshing = YES;
                [s render];
                [s refreshOrders];
            }];
            if (_refreshing) [MHKUI setBusy:YES button:refresh];
            [rows addObject:refresh];
        }
        [_view addArrangedSubview:[MHKUI card:rows t:t]];
    }
}

@end
