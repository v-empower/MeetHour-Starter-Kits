// Small helpers for reading JSON (NSJSONSerialization output) safely: the catalog, kit.config.json and the kit API's
// answers are plain dictionaries and arrays, as in the React Native and Flutter apps.
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// The value when it is a string, else @"".
NSString *MHKStr(id _Nullable value);
/// The value when it is a non-empty string, else nil.
NSString *_Nullable MHKStrOrNil(id _Nullable value);
/// The value when it is a dictionary, else @{}.
NSDictionary *MHKDict(id _Nullable value);
/// The value when it is an array, else @[].
NSArray *MHKArr(id _Nullable value);
/// The value as a number (numbers and numeric strings), else the fallback.
double MHKNum(id _Nullable value, double fallback);
/// YES only for a real JSON number (not a boolean, not a string).
BOOL MHKIsNumber(id _Nullable value);
/// true / false the way the kit treats it: booleans, "true" / "false", 1 / 0; nil for anything else.
NSNumber *_Nullable MHKAsBool(id _Nullable value);
/// YES when the value is JSON true (a boolean YES, not the number 1).
BOOL MHKIsTrue(id _Nullable value);
/// A JSON object from bytes, or nil when they are not a JSON object.
NSDictionary *_Nullable MHKParseObject(NSData *_Nullable data);
/// A dictionary without the entries whose value is an empty string, an empty array or null.
NSDictionary *MHKStripEmpty(NSDictionary *_Nullable dict);

NS_ASSUME_NONNULL_END
