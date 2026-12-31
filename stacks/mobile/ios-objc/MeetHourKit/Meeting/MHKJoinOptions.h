// From the kit API's `join` answer to the Meet Hour iOS SDK's conference options (MeetHourConferenceOptions). The kit
// server decides how the meeting looks and behaves (Meeting settings on the host dashboard). The toolbar comes from the
// join token itself (ui_config.TOOLBAR_BUTTONS with applyMeetingSettings: "true", contract "Mobile rules"); the app
// passes only the feature flags the SDK acts on, and the pre-join choice. Plain values here, so they are tested without
// the SDK (MHKMeetingView hands them to MeetHourConferenceOptions).
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface MHKMeetHourOptions : NSObject
@property (nonatomic, copy) NSString *room;
/// https://<join.domain>
@property (nonatomic, copy) NSString *serverURL;
@property (nonatomic, copy) NSString *token;
@property (nonatomic, copy) NSString *pcode;
@property (nonatomic, copy) NSString *displayName;
@property (nonatomic, copy, nullable) NSString *email;
@property (nonatomic, copy, nullable) NSString *subject;
@property (nonatomic) BOOL prejoinPageEnabled;
@property (nonatomic) BOOL disableInviteFunctions;
@property (nonatomic, copy) NSDictionary<NSString *, NSNumber *> *featureFlags;
/// The silent observer starts with microphone and camera off; nil for everyone else (the SDK's default).
@property (nonatomic, strong, nullable) NSNumber *audioMuted;
@property (nonatomic, strong, nullable) NSNumber *videoMuted;
@end

/// The feature flags the kit API sends and the mobile SDKs act on (contract/kit-api.md › Mobile rules).
NSArray<NSString *> *MHKKnownFlags(void);
/// Flags the mobile meeting ignores (the token's toolbar decides chat, raise hand and captions): never passed on.
NSArray<NSString *> *MHKIgnoredFlags(void);
/// Off for the silent observer whatever the server sends.
NSArray<NSString *> *MHKObserverOffFlags(void);

/// Pre-join page: on unless the kit's Config Settings turn it off (join.conference.config.prejoinPageEnabled).
BOOL MHKPrejoinEnabled(NSDictionary *join);
/// The SDK feature flags: the server's join.conference.featureFlags (the flags the SDK acts on, as booleans), filled in
/// from the toolbar when an older kit server sends none. The welcome page is always off (the app is the welcome page)
/// and the pre-join flag always matches prejoinPageEnabled.
NSDictionary<NSString *, NSNumber *> *MHKFeatureFlags(NSDictionary *join);
/// https://<domain>, whatever form the domain comes in ("meethour.io", "https://meethour.io/").
NSString *MHKServerURL(NSString *_Nullable domain);
/// The options for a join. observer nil: from join.role ("observer").
MHKMeetHourOptions *MHKOptionsForJoin(NSDictionary *join, NSString *_Nullable email, NSString *_Nullable subject, NSNumber *_Nullable observer);
/// When a demo meeting ends, or nil for live meetings.
NSDate *_Nullable MHKDemoEndsAt(NSDictionary *join);

NS_ASSUME_NONNULL_END
