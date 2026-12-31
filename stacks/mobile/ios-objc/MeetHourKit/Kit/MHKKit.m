#import "MHKKit.h"
#import "MHKFill.h"
#import "MHKJSON.h"

@implementation MHKKit
+ (instancetype)kitWithTheme:(NSDictionary *)theme useCase:(NSDictionary *)useCase appName:(NSString *)appName {
    MHKKit *kit = [self new];
    kit->_theme = [theme copy];
    kit->_useCase = [useCase copy];
    kit->_appName = [appName copy];
    return kit;
}
@end

static NSDictionary *bundledJSON(NSString *name, NSString *dir) {
    NSString *path = [NSBundle.mainBundle pathForResource:name ofType:@"json" inDirectory:dir];
    return path ? MHKParseObject([NSData dataWithContentsOfFile:path]) : nil;
}

NSDictionary *MHKBundledCatalog(void) {
    static NSDictionary *catalog;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        catalog = bundledJSON(@"catalog", @"kit");
    });
    return catalog;
}

NSDictionary *MHKBundledConfig(void) {
    static NSDictionary *config;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        config = bundledJSON(@"kit.config", nil) ?: @{};
    });
    return config;
}

MHKKit *MHKBundledKit(void) {
    NSDictionary *catalog = MHKBundledCatalog();
    return catalog ? MHKResolveKit(catalog, MHKBundledConfig()) : nil;
}

static NSDictionary *themeWithKey(NSDictionary *catalog, NSString *key) {
    for (NSDictionary *t in MHKArr(catalog[@"themes"])) {
        if ([MHKStr(MHKDict(t)[@"key"]) isEqualToString:key]) return t;
    }
    return nil;
}

NSDictionary *MHKResolveTheme(NSDictionary *catalog, NSDictionary *config) {
    NSString *key = MHKStrOrNil(config[@"theme"]) ?: @"clinic";
    NSDictionary *brand = [config[@"brand"] isKindOfClass:NSDictionary.class] ? config[@"brand"] : nil;
    NSDictionary *first = MHKDict(MHKArr(catalog[@"themes"]).firstObject);
    if ([key isEqualToString:@"my-brand"] && brand) {
        // Like the kit server: the brand's colours over the corporate palette (a brand may give only primary and accent).
        NSDictionary *base = themeWithKey(catalog, @"corporate") ?: first;
        NSMutableDictionary *theme = [base mutableCopy];
        [theme addEntriesFromDictionary:brand];
        theme[@"key"] = @"my-brand";
        theme[@"name"] = MHKStrOrNil(brand[@"name"]) ?: MHKStr(base[@"name"]);
        NSMutableDictionary *colors = [MHKDict(base[@"colors"]) mutableCopy];
        [colors addEntriesFromDictionary:MHKStripEmpty(brand[@"colors"])];
        theme[@"colors"] = colors;
        NSMutableDictionary *texts = [MHKDict(base[@"texts"]) mutableCopy];
        [texts addEntriesFromDictionary:MHKStripEmpty(brand[@"texts"])];
        theme[@"texts"] = texts;
        return theme;
    }
    return themeWithKey(catalog, key) ?: themeWithKey(catalog, @"clinic") ?: first;
}

NSDictionary *MHKResolveUseCase(NSDictionary *catalog, NSDictionary *config, NSDictionary *theme) {
    NSString *key = MHKStrOrNil(config[@"useCase"]) ?: MHKStrOrNil(theme[@"defaultUseCase"]) ?: @"telehealth";
    NSDictionary *all = MHKDict(catalog[@"useCases"]);
    return [all[key] isKindOfClass:NSDictionary.class] ? all[key] : MHKDict(all[@"telehealth"]);
}

NSString *MHKResolveAppName(NSDictionary *config, NSDictionary *theme) {
    NSString *name = MHKStrOrNil(config[@"appName"]);
    if (name) return name;
    if ([MHKStr(config[@"theme"]) isEqualToString:@"my-brand"]) {
        NSString *brand = MHKStrOrNil(MHKDict(config[@"brand"])[@"name"]);
        if (brand) return brand;
    }
    return MHKStr(theme[@"name"]);
}

MHKKit *MHKResolveKit(NSDictionary *catalog, NSDictionary *config) {
    NSDictionary *theme = MHKResolveTheme(catalog, config);
    return [MHKKit kitWithTheme:theme useCase:MHKResolveUseCase(catalog, config, theme) appName:MHKResolveAppName(config, theme)];
}

MHKKit *MHKKitFromServer(NSDictionary *config) {
    NSDictionary *theme = [config[@"theme"] isKindOfClass:NSDictionary.class] ? config[@"theme"] : nil;
    NSDictionary *useCase = [config[@"useCase"] isKindOfClass:NSDictionary.class] ? config[@"useCase"] : nil;
    if (!MHKStrOrNil(MHKDict(theme[@"colors"])[@"primary"]) || ![theme[@"texts"] isKindOfClass:NSDictionary.class] ||
        !MHKStrOrNil(theme[@"key"]) || ![useCase[@"copy"] isKindOfClass:NSDictionary.class] || !MHKStrOrNil(useCase[@"flow"]) ||
        ![useCase[@"session"] isKindOfClass:NSDictionary.class]) {
        return nil;
    }
    NSString *name = MHKStrOrNil(config[@"appName"]) ?: MHKStrOrNil(theme[@"name"]) ?: @"Meet Hour";
    return [MHKKit kitWithTheme:theme useCase:useCase appName:name];
}

NSString *MHKFlow(NSDictionary *u) {
    return MHKStr(u[@"flow"]);
}

NSString *MHKNoun(NSDictionary *u) {
    return MHKStr(MHKDict(u[@"session"])[@"noun"]);
}

NSString *MHKNounPlural(NSDictionary *u) {
    return MHKStr(MHKDict(u[@"session"])[@"nounPlural"]);
}

NSDictionary *MHKCopy(NSDictionary *u, NSString *section) {
    return MHKDict(MHKDict(u[@"copy"])[section]);
}

NSDictionary<NSString *, id> *MHKVars(NSDictionary *u) {
    return @{
        @"noun": MHKNoun(u),
        @"nounPlural": MHKNounPlural(u),
        @"host": [MHKStr(u[@"hostLabel"]) lowercaseString],
        @"guest": [MHKStr(u[@"guestLabel"]) lowercaseString],
    };
}

NSString *MHKFill(NSDictionary *u, NSString *text, NSDictionary<NSString *, id> *extra) {
    NSMutableDictionary *vars = [MHKVars(u) mutableCopy];
    if (extra) [vars addEntriesFromDictionary:extra];
    return MHKFillWith(text, vars);
}

BOOL MHKHasBooking(NSDictionary *u) {
    return [MHKFlow(u) isEqualToString:@"queue"] || [MHKArr(u[@"pages"]) containsObject:@"book"];
}

NSString *MHKPhotoURL(NSDictionary *theme, NSString *apiBase) {
    NSString *photo = MHKStr(theme[@"photo"]);
    if (!photo.length) return nil;
    if ([photo hasPrefix:@"http://"] || [photo hasPrefix:@"https://"]) return photo;
    NSString *base = [apiBase hasSuffix:@"/"] ? [apiBase substringToIndex:apiBase.length - 1] : apiBase;
    NSString *path = [photo hasPrefix:@"/"] ? [photo substringFromIndex:1] : photo;
    return [NSString stringWithFormat:@"%@/%@", base, path];
}
