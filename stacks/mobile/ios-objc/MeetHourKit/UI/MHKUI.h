// The app's building blocks, in the theme's tokens (light or dark): text styles, buttons, cards, alerts, badges, form
// fields, chips, a − value + stepper, key/value rows and list rows. The same parts as the React Native app's
// components/ui.tsx, made with UIKit stack views.
#import <UIKit/UIKit.h>
#import "MHKTheme.h"

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, MHKButtonStyle) {
    MHKButtonPrimary,
    MHKButtonSecondary,
    MHKButtonGhost,
    /// White outline on the hero / dark band.
    MHKButtonOnDark,
    MHKButtonDanger,
};

typedef NS_ENUM(NSInteger, MHKTone) {
    MHKToneNeutral,
    MHKToneInfo,
    MHKToneError,
    MHKToneWait,
    MHKToneLive,
};

typedef void (^MHKAction)(void);

@interface MHKUI : NSObject
+ (UILabel *)label:(nullable NSString *)text size:(CGFloat)size weight:(UIFontWeight)weight color:(UIColor *)color;
+ (UILabel *)h1:(nullable NSString *)text t:(MHKTokens *)t;
+ (UILabel *)h2:(nullable NSString *)text t:(MHKTokens *)t;
+ (UILabel *)h3:(nullable NSString *)text t:(MHKTokens *)t;
+ (UILabel *)body:(nullable NSString *)text t:(MHKTokens *)t;
+ (UILabel *)muted:(nullable NSString *)text t:(MHKTokens *)t;
+ (UILabel *)small:(nullable NSString *)text t:(MHKTokens *)t;

+ (UIButton *)button:(NSString *)title style:(MHKButtonStyle)style t:(MHKTokens *)t action:(nullable MHKAction)action;
+ (UIButton *)button:(NSString *)title icon:(nullable NSString *)icon style:(MHKButtonStyle)style small:(BOOL)small t:(MHKTokens *)t action:(nullable MHKAction)action;
/// Shows a spinner and "Please wait…" while busy (and ignores taps).
+ (void)setBusy:(BOOL)busy button:(UIButton *)button;

+ (UIStackView *)vstack:(NSArray<UIView *> *)views spacing:(CGFloat)spacing;
+ (UIStackView *)hstack:(NSArray<UIView *> *)views spacing:(CGFloat)spacing;
/// Views in rows that wrap at `perRow` (chips, small buttons).
+ (UIStackView *)grid:(NSArray<UIView *> *)views perRow:(NSInteger)perRow spacing:(CGFloat)spacing;
+ (UIView *)card:(NSArray<UIView *> *)views t:(MHKTokens *)t;
+ (UIView *)surfaceCard:(NSArray<UIView *> *)views t:(MHKTokens *)t;
/// A full-width band (home sections) with its own background.
+ (UIView *)section:(NSArray<UIView *> *)views background:(nullable UIColor *)background;
+ (UIView *)alert:(NSString *)text tone:(MHKTone)tone t:(MHKTokens *)t;
/// A badge that keeps its own width inside a vertical stack.
+ (UIView *)badge:(NSString *)text tone:(MHKTone)tone t:(MHKTokens *)t;
+ (UIView *)keyValue:(NSArray<NSArray<NSString *> *> *)rows t:(MHKTokens *)t;
+ (UIView *)listRow:(NSString *)title subtitle:(nullable NSString *)subtitle right:(NSArray<UIView *> *)right t:(MHKTokens *)t;
/// A tappable row with an icon tile and a chevron (host dashboard "More", saved bookings).
+ (UIView *)navRow:(NSString *)title subtitle:(nullable NSString *)subtitle icon:(nullable NSString *)icon t:(MHKTokens *)t action:(MHKAction)action;
+ (UIView *)loading:(NSString *)text t:(MHKTokens *)t;
/// A soft-tinted square with an icon (feature tiles), at the start of its own row.
+ (UIView *)iconTile:(NSString *)icon t:(MHKTokens *)t;
/// The 44 × 44 tile alone, for rows that put text next to it.
+ (UIView *)tile:(NSString *)icon t:(MHKTokens *)t;
/// A round number (How it works).
+ (UIView *)stepNumber:(NSInteger)n t:(MHKTokens *)t;
/// Three dots that pulse (waiting to be let in).
+ (UIView *)pulse:(MHKTokens *)t;
+ (UIView *)spacer:(CGFloat)height;
/// A Feather icon name (the catalog's) as an SF Symbol.
+ (UIImage *)icon:(NSString *)feather size:(CGFloat)size;
+ (UIImageView *)iconView:(NSString *)feather size:(CGFloat)size color:(UIColor *)color;
/// A chip (day / time picker): selected, disabled (struck through when taken).
+ (UIButton *)chip:(NSString *)label sub:(nullable NSString *)sub selected:(BOOL)selected disabled:(BOOL)disabled t:(MHKTokens *)t action:(MHKAction)action;
@end

/// A labelled text field. Kept by its screen across renders, so typing is never lost.
@interface MHKField : UIView <UITextFieldDelegate>
@property (nonatomic, strong, readonly) UILabel *label;
@property (nonatomic, strong, readonly) UITextField *textField;
@property (nonatomic, copy) NSString *text;
@property (nonatomic, copy, nullable) MHKAction onReturn;
@property (nonatomic) NSInteger maxLength;
- (instancetype)initWithLabel:(NSString *)label;
- (void)applyTokens:(MHKTokens *)t;
@end

/// A − value + control for numbers and times (no picker needed).
@interface MHKStepperView : UIView
@property (nonatomic) NSInteger value, minimum, maximum, step;
@property (nonatomic, copy, nullable) NSString * (^display)(NSInteger value);
@property (nonatomic, copy, nullable) void (^onChange)(NSInteger value);
- (instancetype)initWithLabel:(NSString *)label t:(MHKTokens *)t;
@end

NS_ASSUME_NONNULL_END
