// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the React Native app (src/theme.ts), so the app and the web pages look alike.
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// Hex colour → r, g, b (0-255). "#fff" works; anything unreadable is black.
void MHKHexToRgb(NSString *_Nullable hex, double rgb[_Nonnull 3]);
/// r, g, b → "#rrggbb" (rounded and clamped to 0-255).
NSString *MHKRgbToHex(double r, double g, double b);
/// Mix colour a with b; amount 0 = a, 1 = b.
NSString *MHKMix(NSString *a, NSString *b, double amount);
/// WCAG relative luminance.
double MHKLuminance(NSString *hex);
double MHKContrast(NSString *a, NSString *b);
/// Darken (towards black) until text on the colour reaches the contrast ratio.
NSString *MHKReadableOn(NSString *color, NSString *text, double ratio);
/// Lighten (towards white) until the colour reaches the contrast ratio on a dark background.
NSString *MHKLiftOn(NSString *color, NSString *background, double ratio);

/// The web kit's CSS variables (--primary, --on-primary ...), camelCased, as "#rrggbb" strings.
@interface MHKTokens : NSObject <NSCopying>
@property (nonatomic, copy) NSString *primary, *primaryHover, *onPrimary, *accent, *brandDark, *link;
@property (nonatomic, copy) NSString *bg, *surface, *card, *text, *muted, *border;
@property (nonatomic, copy) NSString *bandBg, *bandText, *bandMuted;
@property (nonatomic, copy) NSString *primarySoft, *kicker;
@property (nonatomic, copy) NSString *danger, *dangerSurface, *dangerText;
@property (nonatomic, copy) NSString *waitBg, *waitText, *waitBorder;
@property (nonatomic, copy) NSString *liveBg, *liveText, *liveBorder;
/// Every token by name (the React Native names).
- (NSDictionary<NSString *, NSString *> *)all;
+ (NSArray<NSString *> *)names;
/// The token as a UIColor.
- (UIColor *)color:(NSString *)name;
@end

@interface MHKThemeTokens : NSObject
@property (nonatomic, strong, readonly) MHKTokens *light;
@property (nonatomic, strong, readonly) MHKTokens *dark;
@end

/// Tokens for a theme's colours (theme[@"colors"]: primary, primary_hover, dark, accent).
MHKThemeTokens *MHKTokensFor(NSDictionary *colors);
/// The hero's fallback when the theme photo cannot load: the theme's dark colour into its primary.
NSArray<NSString *> *MHKHeroGradient(NSDictionary *colors);

UIColor *MHKColor(NSString *_Nullable hex);
UIColor *MHKColorAlpha(NSString *_Nullable hex, CGFloat alpha);

NS_ASSUME_NONNULL_END
