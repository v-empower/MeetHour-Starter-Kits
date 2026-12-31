#import "MHKJoinOptions.h"
#import "MHKFill.h"
#import "MHKJSON.h"

@implementation MHKMeetHourOptions
- (NSString *)description {
    return [NSString stringWithFormat:@"<MHKMeetHourOptions room=%@ server=%@ prejoin=%d invite-off=%d flags=%@ muted=%@/%@>", self.room,
                                      self.serverURL, self.prejoinPageEnabled, self.disableInviteFunctions, self.featureFlags,
                                      self.audioMuted, self.videoMuted];
}
@end

NSArray<NSString *> *MHKKnownFlags(void) {
    return @[@"recording.enabled", @"live-streaming.enabled", @"tile-view.enabled", @"invite.enabled", @"video-share.enabled",
             @"toolbox.enabled", @"prejoinpage.enabled", @"welcomepage.enabled"];
}

NSArray<NSString *> *MHKIgnoredFlags(void) {
    return @[@"chat.enabled", @"raise-hand.enabled", @"close-captions.enabled"];
}

NSArray<NSString *> *MHKObserverOffFlags(void) {
    return @[@"invite.enabled", @"recording.enabled", @"live-streaming.enabled"];
}

static NSDictionary *conference(NSDictionary *join) {
    return MHKDict(join[@"conference"]);
}

BOOL MHKPrejoinEnabled(NSDictionary *join) {
    NSNumber *b = MHKAsBool(MHKDict(conference(join)[@"config"])[@"prejoinPageEnabled"]);
    return !(b && !b.boolValue);
}

NSDictionary<NSString *, NSNumber *> *MHKFeatureFlags(NSDictionary *join) {
    NSMutableDictionary *out = [NSMutableDictionary dictionary];
    NSArray *known = MHKKnownFlags();
    [MHKDict(conference(join)[@"featureFlags"]) enumerateKeysAndObjectsUsingBlock:^(id key, id value, BOOL *stop) {
        NSNumber *b = MHKAsBool(value);
        if (b && [known containsObject:key]) out[key] = b;
    }];
    // Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
    id toolbar = conference(join)[@"toolbar"];
    if ([toolbar isKindOfClass:NSArray.class]) {
        NSDictionary *fromToolbar = @{
            @"invite.enabled": @"invite",
            @"recording.enabled": @"recording",
            @"live-streaming.enabled": @"livestreaming",
            @"tile-view.enabled": @"tileview",
            @"video-share.enabled": @"sharedvideo",
        };
        [fromToolbar enumerateKeysAndObjectsUsingBlock:^(NSString *flag, NSString *button, BOOL *stop) {
            if (!out[flag]) out[flag] = @([toolbar containsObject:button]);
        }];
        if (!out[@"toolbox.enabled"]) out[@"toolbox.enabled"] = @([(NSArray *)toolbar count] > 0);
    }
    out[@"prejoinpage.enabled"] = @(MHKPrejoinEnabled(join));
    out[@"welcomepage.enabled"] = @NO;
    return out;
}

NSString *MHKServerURL(NSString *domain) {
    NSString *host = [MHKStr(domain) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!host.length) host = @"meethour.io";
    NSRange scheme = [host rangeOfString:@"^https?://" options:NSRegularExpressionSearch | NSCaseInsensitiveSearch];
    if (scheme.location != NSNotFound) host = [host substringFromIndex:NSMaxRange(scheme)];
    while ([host hasSuffix:@"/"]) host = [host substringToIndex:host.length - 1];
    return [@"https://" stringByAppendingString:host.length ? host : @"meethour.io"];
}

MHKMeetHourOptions *MHKOptionsForJoin(NSDictionary *join, NSString *email, NSString *subject, NSNumber *observer) {
    BOOL isObserver = observer ? observer.boolValue : [MHKStr(join[@"role"]) isEqualToString:@"observer"];
    NSMutableDictionary *flags = [MHKFeatureFlags(join) mutableCopy];
    if (isObserver) for (NSString *flag in MHKObserverOffFlags()) flags[flag] = @NO;
    MHKMeetHourOptions *o = [MHKMeetHourOptions new];
    o.room = MHKStr(join[@"meetingId"]);
    o.serverURL = MHKServerURL(join[@"domain"]);
    o.token = MHKStr(join[@"jwt"]);
    o.pcode = MHKStr(join[@"passcode"]);
    o.displayName = MHKStr(join[@"displayName"]);
    o.email = MHKStrOrNil(email);
    o.subject = MHKStrOrNil(subject);
    o.prejoinPageEnabled = MHKPrejoinEnabled(join);
    // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
    o.disableInviteFunctions = ![flags[@"invite.enabled"] boolValue];
    o.featureFlags = flags;
    if (isObserver) {
        o.audioMuted = @YES;
        o.videoMuted = @YES;
    }
    return o;
}

NSDate *MHKDemoEndsAt(NSDictionary *join) {
    if (!MHKIsTrue(join[@"demo"])) return nil;
    return MHKParseISO(MHKStrOrNil(join[@"expiresAt"]));
}
