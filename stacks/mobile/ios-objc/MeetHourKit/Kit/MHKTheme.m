#import "MHKTheme.h"
#import "MHKJSON.h"

// Plain IEEE arithmetic, as in JavaScript: no fused multiply-add, which would round 13.5 down to 13 in a colour mix and
// give a token one step away from the web kit's and the React Native app's.
#pragma clang fp contract(off)

static int hexDigit(unichar c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

void MHKHexToRgb(NSString *hex, double rgb[3]) {
    NSString *h = [[MHKStr(hex) stringByReplacingOccurrencesOfString:@"#" withString:@""]
        stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (h.length == 3) {
        NSMutableString *x = [NSMutableString string];
        for (NSUInteger i = 0; i < 3; i++) [x appendFormat:@"%C%C", [h characterAtIndex:i], [h characterAtIndex:i]];
        h = x;
    }
    // Like JavaScript's parseInt(h.slice(0, 6), 16): the leading hex digits count, nothing readable is NaN (black).
    long n = 0;
    NSUInteger digits = 0;
    for (NSUInteger i = 0; i < MIN(h.length, (NSUInteger)6); i++) {
        int d = hexDigit([h characterAtIndex:i]);
        if (d < 0) break;
        n = n * 16 + d;
        digits++;
    }
    if (!digits) {
        rgb[0] = rgb[1] = rgb[2] = 0;
        return;
    }
    rgb[0] = (n >> 16) & 255;
    rgb[1] = (n >> 8) & 255;
    rgb[2] = n & 255;
}

static long jsRound(double v) {
    return (long)floor(v + 0.5);
}

NSString *MHKRgbToHex(double r, double g, double b) {
    double v[3] = {r, g, b};
    NSMutableString *out = [NSMutableString stringWithString:@"#"];
    for (int i = 0; i < 3; i++) [out appendFormat:@"%02lx", MAX(0L, MIN(255L, jsRound(v[i])))];
    return out;
}

NSString *MHKMix(NSString *a, NSString *b, double amount) {
    double x[3], y[3];
    MHKHexToRgb(a, x);
    MHKHexToRgb(b, y);
    return MHKRgbToHex(x[0] + (y[0] - x[0]) * amount, x[1] + (y[1] - x[1]) * amount, x[2] + (y[2] - x[2]) * amount);
}

double MHKLuminance(NSString *hex) {
    double c[3];
    MHKHexToRgb(hex, c);
    for (int i = 0; i < 3; i++) {
        double s = c[i] / 255.0;
        c[i] = s <= 0.03928 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

double MHKContrast(NSString *a, NSString *b) {
    double l1 = MHKLuminance(a), l2 = MHKLuminance(b);
    double hi = MAX(l1, l2), lo = MIN(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
}

NSString *MHKReadableOn(NSString *color, NSString *text, double ratio) {
    NSString *c = color;
    for (int i = 0; i < 20 && MHKContrast(c, text) < ratio; i++) c = MHKMix(c, @"#000000", 0.08);
    return c;
}

NSString *MHKLiftOn(NSString *color, NSString *background, double ratio) {
    NSString *c = color;
    for (int i = 0; i < 20 && MHKContrast(c, background) < ratio; i++) c = MHKMix(c, @"#ffffff", 0.1);
    return c;
}

@implementation MHKTokens

+ (NSArray<NSString *> *)names {
    return @[
        @"primary", @"primaryHover", @"onPrimary", @"accent", @"brandDark", @"link", @"bg", @"surface", @"card", @"text",
        @"muted", @"border", @"bandBg", @"bandText", @"bandMuted", @"primarySoft", @"kicker", @"danger", @"dangerSurface",
        @"dangerText", @"waitBg", @"waitText", @"waitBorder", @"liveBg", @"liveText", @"liveBorder",
    ];
}

- (NSDictionary<NSString *, NSString *> *)all {
    NSMutableDictionary *out = [NSMutableDictionary dictionary];
    for (NSString *name in MHKTokens.names) out[name] = [self valueForKey:name];
    return out;
}

- (UIColor *)color:(NSString *)name {
    return MHKColor([self valueForKey:name]);
}

- (id)copyWithZone:(NSZone *)zone {
    MHKTokens *t = [MHKTokens new];
    for (NSString *name in MHKTokens.names) [t setValue:[self valueForKey:name] forKey:name];
    return t;
}

@end

@implementation MHKThemeTokens
- (instancetype)initWithLight:(MHKTokens *)light dark:(MHKTokens *)dark {
    if ((self = [super init])) {
        _light = light;
        _dark = dark;
    }
    return self;
}
@end

MHKThemeTokens *MHKTokensFor(NSDictionary *colors) {
    NSString *primary = MHKStrOrNil(colors[@"primary"]) ?: @"#0f766e";
    NSString *primaryHover = MHKStrOrNil(colors[@"primary_hover"]) ?: primary;
    NSString *dark = MHKStrOrNil(colors[@"dark"]) ?: @"#0f172a";
    NSString *accent = MHKStrOrNil(colors[@"accent"]) ?: primary;
    NSString *onPrimary = @"#ffffff";
    NSString *button = MHKReadableOn(primary, onPrimary, 4.5);

    MHKTokens *l = [MHKTokens new];
    l.primary = button;
    l.primaryHover = MHKReadableOn(primaryHover, onPrimary, 4.5);
    l.onPrimary = onPrimary;
    l.accent = accent;
    l.brandDark = dark;
    l.link = MHKReadableOn(primary, @"#ffffff", 4.5);
    l.bg = @"#ffffff";
    l.surface = MHKMix(primary, @"#ffffff", 0.94);
    l.card = @"#ffffff";
    l.text = @"#0f172a";
    l.muted = @"#475569";
    l.border = MHKMix(primary, @"#e2e8f0", 0.8);
    l.bandBg = MHKReadableOn(dark, @"#ffffff", 7);
    l.bandText = @"#ffffff";
    l.bandMuted = MHKMix(primary, @"#ffffff", 0.82);
    l.primarySoft = MHKMix(@"#ffffff", button, 0.12);
    l.kicker = MHKMix(@"#ffffff", accent, 0.7);
    l.danger = @"#dc2626";
    l.dangerSurface = MHKMix(@"#ffffff", l.danger, 0.1);
    l.dangerText = @"#991b1b";
    l.waitBg = @"#fef3c7";
    l.waitText = @"#78350f";
    l.waitBorder = @"#fcd34d";
    l.liveBg = @"#dcfce7";
    l.liveText = @"#14532d";
    l.liveBorder = @"#86efac";

    NSString *darkBg = MHKMix(dark, @"#000000", 0.55);
    NSString *darkCard = MHKMix(darkBg, @"#ffffff", 0.08);
    MHKTokens *d = [l copy];
    // Same as the web; liftOn only steps in for a palette whose light primary would be too dim on the dark card.
    d.link = MHKLiftOn(MHKMix(primary, @"#ffffff", 0.45), darkCard, 4.5);
    d.bg = darkBg;
    d.surface = MHKMix(darkBg, @"#ffffff", 0.05);
    d.card = darkCard;
    d.text = @"#e5e7eb";
    d.muted = @"#a3adbb";
    d.border = MHKMix(darkBg, @"#ffffff", 0.16);
    d.bandBg = MHKMix(darkBg, @"#ffffff", 0.04);
    d.bandMuted = @"#cbd5e1";
    d.primarySoft = MHKMix(darkCard, button, 0.25);
    d.dangerSurface = MHKMix(darkCard, l.danger, 0.18);
    d.dangerText = @"#fecaca";
    return [[MHKThemeTokens alloc] initWithLight:l dark:d];
}

NSArray<NSString *> *MHKHeroGradient(NSDictionary *colors) {
    NSString *primary = MHKStrOrNil(colors[@"primary"]) ?: @"#0f766e";
    NSString *dark = MHKStrOrNil(colors[@"dark"]) ?: @"#0f172a";
    return @[MHKReadableOn(dark, @"#ffffff", 7), MHKMix(dark, primary, 0.55), MHKReadableOn(primary, @"#ffffff", 4.5)];
}

UIColor *MHKColorAlpha(NSString *hex, CGFloat alpha) {
    double c[3];
    MHKHexToRgb(hex, c);
    return [UIColor colorWithRed:c[0] / 255.0 green:c[1] / 255.0 blue:c[2] / 255.0 alpha:alpha];
}

UIColor *MHKColor(NSString *hex) {
    return MHKColorAlpha(hex, 1);
}
