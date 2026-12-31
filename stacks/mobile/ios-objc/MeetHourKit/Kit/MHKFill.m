#import "MHKFill.h"

NSString *MHKFillWith(NSString *text, NSDictionary<NSString *, id> *vars) {
    NSString *source = [text isKindOfClass:NSString.class] ? text : @"";
    static NSRegularExpression *re;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        re = [NSRegularExpression regularExpressionWithPattern:@"\\{(\\w+)\\}" options:0 error:nil];
    });
    NSMutableString *out = [NSMutableString string];
    __block NSUInteger last = 0;
    [re enumerateMatchesInString:source options:0 range:NSMakeRange(0, source.length) usingBlock:^(NSTextCheckingResult *m, NSMatchingFlags flags, BOOL *stop) {
        [out appendString:[source substringWithRange:NSMakeRange(last, m.range.location - last)]];
        NSString *key = [source substringWithRange:[m rangeAtIndex:1]];
        id value = vars[key];
        if (value) [out appendString:[value isKindOfClass:NSString.class] ? value : [value description]];
        else [out appendString:[source substringWithRange:m.range]];
        last = NSMaxRange(m.range);
    }];
    [out appendString:[source substringFromIndex:last]];
    if (!out.length) return out;
    NSRange first = [out rangeOfComposedCharacterSequenceAtIndex:0];
    return [[[out substringWithRange:first] uppercaseString] stringByAppendingString:[out substringFromIndex:NSMaxRange(first)]];
}

static NSISO8601DateFormatter *isoFormatter(BOOL fractional) {
    NSISO8601DateFormatter *f = [NSISO8601DateFormatter new];
    f.formatOptions = NSISO8601DateFormatWithInternetDateTime | (fractional ? NSISO8601DateFormatWithFractionalSeconds : 0);
    return f;
}

NSDate *MHKParseISO(NSString *iso) {
    if (![iso isKindOfClass:NSString.class] || !iso.length) return nil;
    static NSISO8601DateFormatter *plain, *fractional;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        plain = isoFormatter(NO);
        fractional = isoFormatter(YES);
    });
    @synchronized (plain) {
        return [fractional dateFromString:iso] ?: [plain dateFromString:iso];
    }
}

NSString *MHKISOString(NSDate *date) {
    static NSISO8601DateFormatter *f;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        f = isoFormatter(YES);
    });
    @synchronized (f) {
        return [f stringFromDate:date];
    }
}

static NSString *format(NSString *iso, NSString *pattern, NSTimeZone *zone) {
    NSDate *date = MHKParseISO(iso);
    if (!date) return @"";
    NSDateFormatter *f = [NSDateFormatter new];
    f.locale = [NSLocale localeWithLocaleIdentifier:@"en_GB"];
    f.timeZone = zone ?: NSTimeZone.localTimeZone;
    f.dateFormat = pattern;
    return [f stringFromDate:date];
}

NSString *MHKFormatTime(NSString *iso, NSTimeZone *zone) {
    return format(iso, @"EEE d MMM, HH:mm", zone);
}

NSString *MHKFormatClock(NSString *iso, NSTimeZone *zone) {
    return format(iso, @"HH:mm", zone);
}

static NSArray<NSDate *> *days(NSInteger count, NSDate *from, BOOL weekdaysOnly) {
    NSCalendar *cal = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian];
    cal.timeZone = NSTimeZone.localTimeZone;
    NSDate *d = [cal startOfDayForDate:from];
    NSMutableArray *out = [NSMutableArray array];
    for (NSInteger guard = 0; (NSInteger)out.count < count && guard < count * 3 + 7; guard++) {
        NSInteger weekday = [cal component:NSCalendarUnitWeekday fromDate:d]; // 1 = Sunday, 7 = Saturday
        if (!weekdaysOnly || (weekday != 1 && weekday != 7)) [out addObject:d];
        d = [cal dateByAddingUnit:NSCalendarUnitDay value:1 toDate:d options:0];
    }
    return out;
}

NSArray<NSDate *> *MHKNextWeekdays(NSInteger count, NSDate *from) {
    return days(count, from, YES);
}

NSArray<NSDate *> *MHKNextDays(NSInteger count, NSDate *from) {
    return days(count, from, NO);
}

NSString *MHKYMD(NSDate *date) {
    NSCalendar *cal = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian];
    cal.timeZone = NSTimeZone.localTimeZone;
    NSDateComponents *c = [cal components:NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay fromDate:date];
    return [NSString stringWithFormat:@"%04ld-%02ld-%02ld", (long)c.year, (long)c.month, (long)c.day];
}
