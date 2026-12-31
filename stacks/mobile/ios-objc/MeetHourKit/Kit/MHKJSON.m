#import "MHKJSON.h"

NSString *MHKStr(id value) {
    return [value isKindOfClass:NSString.class] ? value : @"";
}

NSString *MHKStrOrNil(id value) {
    return [value isKindOfClass:NSString.class] && [(NSString *)value length] ? value : nil;
}

NSDictionary *MHKDict(id value) {
    return [value isKindOfClass:NSDictionary.class] ? value : @{};
}

NSArray *MHKArr(id value) {
    return [value isKindOfClass:NSArray.class] ? value : @[];
}

static BOOL isBoolean(id value) {
    return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID();
}

BOOL MHKIsNumber(id value) {
    return [value isKindOfClass:NSNumber.class] && !isBoolean(value);
}

double MHKNum(id value, double fallback) {
    if (MHKIsNumber(value)) return [value doubleValue];
    if ([value isKindOfClass:NSString.class]) {
        NSScanner *scanner = [NSScanner scannerWithString:value];
        double d = 0;
        if ([scanner scanDouble:&d] && scanner.isAtEnd) return d;
    }
    return fallback;
}

NSNumber *MHKAsBool(id value) {
    if (isBoolean(value)) return [value boolValue] ? @YES : @NO;
    if ([value isKindOfClass:NSString.class]) {
        if ([value isEqualToString:@"true"]) return @YES;
        if ([value isEqualToString:@"false"]) return @NO;
        return nil;
    }
    if (MHKIsNumber(value)) {
        double d = [value doubleValue];
        if (d == 1) return @YES;
        if (d == 0) return @NO;
    }
    return nil;
}

BOOL MHKIsTrue(id value) {
    return isBoolean(value) && [value boolValue];
}

NSDictionary *MHKParseObject(NSData *data) {
    if (!data.length) return nil;
    id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return [json isKindOfClass:NSDictionary.class] ? json : nil;
}

NSDictionary *MHKStripEmpty(NSDictionary *dict) {
    NSMutableDictionary *out = [NSMutableDictionary dictionary];
    [MHKDict(dict) enumerateKeysAndObjectsUsingBlock:^(id key, id value, BOOL *stop) {
        if (value == NSNull.null) return;
        if ([value isKindOfClass:NSString.class] && ![(NSString *)value length]) return;
        if ([value isKindOfClass:NSArray.class] && ![(NSArray *)value count]) return;
        out[key] = value;
    }];
    return out;
}
