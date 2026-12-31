// Theme tokens: the same colours as the React Native app and the web kit. Fixtures/rn-theme-tokens.json was made by
// running the React Native app's own tokens() and heroGradient() (stacks/mobile/react-native/src/theme.ts) on the 22
// catalog palettes and a few odd brand colours.
#import <XCTest/XCTest.h>
#import "MHKTheme.h"
#import "MHKTestSupport.h"

@interface MHKThemeTokensTests : XCTestCase
@end

@implementation MHKThemeTokensTests

- (NSDictionary *)fixture {
    NSString *path = [[NSBundle bundleForClass:self.class] pathForResource:@"rn-theme-tokens" ofType:@"json"];
    XCTAssertNotNil(path, @"Fixtures/rn-theme-tokens.json is in the test bundle");
    return [NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:path] options:0 error:nil];
}

- (void)testSameTokensAsTheReactNativeApp {
    NSDictionary *themes = self.fixture[@"themes"];
    XCTAssertEqual(themes.count, 25u);
    [themes enumerateKeysAndObjectsUsingBlock:^(NSString *key, NSDictionary *entry, BOOL *stop) {
        MHKThemeTokens *t = MHKTokensFor(entry[@"colors"]);
        XCTAssertEqualObjects(t.light.all, entry[@"light"], @"%@ light", key);
        XCTAssertEqualObjects(t.dark.all, entry[@"dark"], @"%@ dark", key);
        XCTAssertEqualObjects(MHKHeroGradient(entry[@"colors"]), entry[@"heroGradient"], @"%@ hero gradient", key);
    }];
}

- (void)testColourMathsLikeTheReactNativeApp {
    NSDictionary *h = self.fixture[@"helpers"];
    XCTAssertEqualObjects(MHKReadableOn(@"#ffff00", @"#ffffff", 4.5), h[@"readableOn_yellow"]);
    XCTAssertEqualObjects(MHKLiftOn(@"#1e3a8a", @"#0b1020", 4.5), h[@"liftOn_navy"]);
    XCTAssertEqualObjects(MHKMix(@"#000000", @"#ffffff", 0.5), h[@"mix_half"]);
    XCTAssertEqualObjects(MHKMix(@"#0f766e", @"#ffffff", 0.94), h[@"mix_teal"]);
    XCTAssertEqualWithAccuracy(MHKContrast(@"#000000", @"#ffffff"), [h[@"contrast_black_white"] doubleValue], 1e-9);
    XCTAssertEqualWithAccuracy(MHKContrast(@"#0f766e", @"#ffffff"), [h[@"contrast_teal_white"] doubleValue], 1e-9);
    XCTAssertEqualWithAccuracy(MHKLuminance(@"#0f766e"), [h[@"luminance_teal"] doubleValue], 1e-12);
    XCTAssertEqualObjects(MHKRgbToHex(300, -4, 127.6), h[@"rgbToHex_clamp"]);
    double rgb[3];
    MHKHexToRgb(@"#12zz56", rgb);
    XCTAssertEqualObjects((@[@(rgb[0]), @(rgb[1]), @(rgb[2])]), h[@"hexToRgb_partial"]);
}

- (void)testReadsAndWritesHex {
    double rgb[3];
    MHKHexToRgb(@"#0f766e", rgb);
    XCTAssertEqual(rgb[0], 15);
    XCTAssertEqual(rgb[1], 118);
    XCTAssertEqual(rgb[2], 110);
    MHKHexToRgb(@"#fff", rgb);
    XCTAssertEqual(rgb[0] + rgb[1] + rgb[2], 765);
    MHKHexToRgb(@"nope", rgb);
    XCTAssertEqual(rgb[0] + rgb[1] + rgb[2], 0);
    XCTAssertEqualObjects(MHKRgbToHex(15, 118, 110), @"#0f766e");
    UIColor *c = MHKColor(@"#ff0000");
    CGFloat r, g, b, a;
    [c getRed:&r green:&g blue:&b alpha:&a];
    XCTAssertEqual(r, 1);
    XCTAssertEqual(g, 0);
}

- (void)testEveryThemeKeepsTextReadableInLightAndDark {
    NSArray *pairs = @[
        @[@"button text", @"onPrimary", @"primary", @4.5],
        @[@"button text (pressed)", @"onPrimary", @"primaryHover", @4.5],
        @[@"body text", @"text", @"bg", @7],
        @[@"body text on cards", @"text", @"card", @7],
        @[@"muted text", @"muted", @"bg", @4.5],
        @[@"muted text on cards", @"muted", @"card", @4.5],
        @[@"muted text on the surface band", @"muted", @"surface", @4.5],
        @[@"links", @"link", @"card", @4.5],
        @[@"links on soft tints (icons)", @"link", @"primarySoft", @3],
        @[@"band text", @"bandText", @"bandBg", @4.5],
        @[@"band muted text", @"bandMuted", @"bandBg", @4.5],
        @[@"error text", @"dangerText", @"dangerSurface", @4.5],
        @[@"waiting badge", @"waitText", @"waitBg", @4.5],
        @[@"live badge", @"liveText", @"liveBg", @4.5],
    ];
    for (NSString *key in MHKTestThemes()) {
        MHKKit *kit = MHKTestKit(key, @"telehealth");
        MHKThemeTokens *both = MHKTokensFor(kit.theme[@"colors"]);
        for (MHKTokens *t in @[both.light, both.dark]) {
            NSString *scheme = t == both.light ? @"light" : @"dark";
            for (NSArray *p in pairs) {
                NSString *fg = [t valueForKey:p[1]], *bg = [t valueForKey:p[2]];
                double ratio = MHKContrast(fg, bg);
                XCTAssertGreaterThanOrEqual(ratio, [p[3] doubleValue], @"%@ %@: %@ %@ on %@ is %.2f:1", key, scheme, p[0], fg, bg, ratio);
            }
        }
    }
}

@end
