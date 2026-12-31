#import "MHKScreen.h"

@implementation MHKScreen {
    BOOL _renderQueued;
    BOOL _renderPending;
    BOOL _editing;
}

- (instancetype)initWithState:(MHKAppState *)state {
    if ((self = [super initWithNibName:nil bundle:nil])) {
        _state = state;
        _padded = YES;
    }
    return self;
}

- (void)dealloc {
    [NSNotificationCenter.defaultCenter removeObserver:self];
}

- (MHKTokens *)t {
    return [self.state tokensFor:self.traitCollection];
}

- (void)viewDidLoad {
    [super viewDidLoad];
    _scrollView = [UIScrollView new];
    _scrollView.translatesAutoresizingMaskIntoConstraints = NO;
    _scrollView.alwaysBounceVertical = YES;
    _scrollView.keyboardDismissMode = UIScrollViewKeyboardDismissModeInteractive;
    [self.view addSubview:_scrollView];
    _stack = [MHKUI vstack:@[] spacing:14];
    _stack.translatesAutoresizingMaskIntoConstraints = NO;
    [_scrollView addSubview:_stack];
    UILayoutGuide *content = _scrollView.contentLayoutGuide;
    UILayoutGuide *frame = _scrollView.frameLayoutGuide;
    CGFloat inset = self.padded ? 20 : 0;
    [NSLayoutConstraint activateConstraints:@[
        [_scrollView.topAnchor constraintEqualToAnchor:self.view.topAnchor],
        [_scrollView.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],
        [_scrollView.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [_scrollView.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        [_stack.topAnchor constraintEqualToAnchor:content.topAnchor constant:inset],
        [_stack.bottomAnchor constraintEqualToAnchor:content.bottomAnchor constant:-(self.padded ? 32 : 0)],
        [_stack.leadingAnchor constraintEqualToAnchor:frame.leadingAnchor constant:inset],
        [_stack.trailingAnchor constraintEqualToAnchor:frame.trailingAnchor constant:-inset],
    ]];
    if (!self.padded) _stack.spacing = 0;
    NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
    [nc addObserver:self selector:@selector(stateChanged:) name:MHKStateDidChangeNotification object:self.state];
    [nc addObserver:self selector:@selector(becameActive) name:UIApplicationDidBecomeActiveNotification object:nil];
    [nc addObserver:self selector:@selector(editingBegan:) name:UITextFieldTextDidBeginEditingNotification object:nil];
    [nc addObserver:self selector:@selector(editingEnded:) name:UITextFieldTextDidEndEditingNotification object:nil];
    [nc addObserver:self selector:@selector(keyboard:) name:UIKeyboardWillChangeFrameNotification object:nil];
    [nc addObserver:self selector:@selector(keyboard:) name:UIKeyboardWillHideNotification object:nil];
    [nc addObserver:self selector:@selector(revealField) name:UIKeyboardDidShowNotification object:nil];
    if (@available(iOS 17.0, *)) {
        [self registerForTraitChanges:@[UITraitUserInterfaceStyle.class] withAction:@selector(appearanceChanged)];
    }
    [self renderNow];
}

- (void)traitCollectionDidChange:(UITraitCollection *)previous {
    [super traitCollectionDidChange:previous];
    if (@available(iOS 17.0, *)) return;
    if (previous.userInterfaceStyle != self.traitCollection.userInterfaceStyle) [self appearanceChanged];
}

- (void)appearanceChanged {
    [self renderNow];
}

- (void)stateChanged:(NSNotification *)n {
    [self setNeedsRender];
}

- (void)becameActive {
    if (self.isViewLoaded && self.view.window) [self appDidBecomeActive];
}

- (void)appDidBecomeActive {}

- (BOOL)ownsField:(NSNotification *)n {
    return [n.object isKindOfClass:UIView.class] && [(UIView *)n.object isDescendantOfView:self.view];
}

- (void)editingBegan:(NSNotification *)n {
    if (![self ownsField:n]) return;
    _editing = YES;
    // The keyboard may already be up (moving from one field to the next).
    dispatch_async(dispatch_get_main_queue(), ^{
        [self revealField];
    });
}

/// Scrolls the field being typed in above the keyboard.
- (void)revealField {
    if (!self.isViewLoaded || !self.view.window || self.scrollView.contentInset.bottom <= 0) return;
    UIView *field = [self firstResponderIn:self.view];
    if (!field) return;
    CGRect r = [field convertRect:field.bounds toView:self.scrollView];
    [self.scrollView scrollRectToVisible:CGRectInset(r, 0, -24) animated:YES];
}

- (void)editingEnded:(NSNotification *)n {
    if (![self ownsField:n]) return;
    _editing = NO;
    if (_renderPending) {
        _renderPending = NO;
        [self setNeedsRender];
    }
}

- (void)keyboard:(NSNotification *)n {
    if (!self.isViewLoaded) return;
    CGRect end = [n.userInfo[UIKeyboardFrameEndUserInfoKey] CGRectValue];
    CGRect local = [self.view convertRect:end fromView:nil];
    CGFloat overlap = [n.name isEqualToString:UIKeyboardWillHideNotification] ? 0 : MAX(0, CGRectGetMaxY(self.view.bounds) - CGRectGetMinY(local) - self.view.safeAreaInsets.bottom);
    UIEdgeInsets insets = self.scrollView.contentInset;
    insets.bottom = overlap;
    self.scrollView.contentInset = insets;
    self.scrollView.verticalScrollIndicatorInsets = insets;
    [self revealField];
}

- (UIView *)firstResponderIn:(UIView *)view {
    if (view.isFirstResponder) return view;
    for (UIView *sub in view.subviews) {
        UIView *found = [self firstResponderIn:sub];
        if (found) return found;
    }
    return nil;
}

- (void)setNeedsRender {
    if (!self.isViewLoaded) return;
    if (_editing) {
        _renderPending = YES;
        return;
    }
    if (_renderQueued) return;
    _renderQueued = YES;
    dispatch_async(dispatch_get_main_queue(), ^{
        self->_renderQueued = NO;
        [self renderNow];
    });
}

- (void)renderNow {
    if (!self.isViewLoaded) return;
    MHKTokens *t = self.t;
    self.view.backgroundColor = [t color:@"bg"];
    [self styleNavigationBar:t];
    for (UIView *v in self.stack.arrangedSubviews) {
        [self.stack removeArrangedSubview:v];
        [v removeFromSuperview];
    }
    [self render];
}

- (void)render {}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self styleNavigationBar:self.t];
}

- (void)styleNavigationBar:(MHKTokens *)t {
    UINavigationBar *bar = self.navigationController.navigationBar;
    if (!bar || self.navigationController.topViewController != self) return;
    UINavigationBarAppearance *a = [UINavigationBarAppearance new];
    [a configureWithOpaqueBackground];
    a.backgroundColor = [t color:@"card"];
    a.shadowColor = [t color:@"border"];
    a.titleTextAttributes = @{NSForegroundColorAttributeName: [t color:@"text"], NSFontAttributeName: [UIFont systemFontOfSize:17 weight:UIFontWeightBold]};
    self.navigationItem.standardAppearance = a;
    self.navigationItem.scrollEdgeAppearance = a;
    self.navigationItem.compactAppearance = a;
    bar.tintColor = [t color:@"link"];
}

- (void)push:(UIViewController *)vc {
    [self.navigationController pushViewController:vc animated:YES];
}

- (void)replaceWith:(UIViewController *)vc {
    UINavigationController *nav = self.navigationController;
    if (!nav) return;
    NSMutableArray *stack = [nav.viewControllers mutableCopy];
    NSUInteger i = [stack indexOfObject:self];
    if (i == NSNotFound) [stack addObject:vc];
    else [stack replaceObjectAtIndex:i withObject:vc];
    [nav setViewControllers:stack animated:YES];
}

- (void)backToRoot {
    [self.navigationController popToRootViewControllerAnimated:YES];
}

- (void)backTo:(Class)screenClass fallback:(UIViewController *(^)(void))fallback {
    for (UIViewController *vc in self.navigationController.viewControllers) {
        if ([vc isKindOfClass:screenClass] && vc != self) {
            [self.navigationController popToViewController:vc animated:YES];
            return;
        }
    }
    UIViewController *next = fallback ? fallback() : nil;
    if (next) [self replaceWith:next];
    else [self backToRoot];
}

- (void)openURL:(NSString *)url {
    NSURL *u = [NSURL URLWithString:url];
    if (u) [UIApplication.sharedApplication openURL:u options:@{} completionHandler:nil];
}

@end
