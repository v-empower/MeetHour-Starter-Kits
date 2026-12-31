// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times.
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// "{noun}" → vars[@"noun"] (unknown names stay as they are), then the first letter in upper case.
NSString *MHKFillWith(NSString *_Nullable text, NSDictionary<NSString *, id> *_Nullable vars);

/// An ISO-8601 time from the kit API ("2026-12-30T10:00:00Z", with or without milliseconds), or nil.
NSDate *_Nullable MHKParseISO(NSString *_Nullable iso);
/// "2026-12-30T10:00:00.000Z", the way JavaScript's toISOString() writes it.
NSString *MHKISOString(NSDate *date);

/// "Wed 30 Dec, 10:00" in the time zone given (nil: the device's).
NSString *MHKFormatTime(NSString *_Nullable iso, NSTimeZone *_Nullable zone);
/// "10:30" in the time zone given (nil: the device's).
NSString *MHKFormatClock(NSString *_Nullable iso, NSTimeZone *_Nullable zone);
/// The next `count` weekdays (Monday to Friday) from `from`, as local midnights.
NSArray<NSDate *> *MHKNextWeekdays(NSInteger count, NSDate *from);
/// The next `count` days from `from` (any weekday), as local midnights.
NSArray<NSDate *> *MHKNextDays(NSInteger count, NSDate *from);
/// "2026-12-30" (local date).
NSString *MHKYMD(NSDate *date);

NS_ASSUME_NONNULL_END
