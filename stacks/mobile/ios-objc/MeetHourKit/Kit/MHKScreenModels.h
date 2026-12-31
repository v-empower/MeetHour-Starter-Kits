// What the main screens show for a kit (one theme × one use case), as plain data the screens render: texts filled in,
// which buttons and sections appear, what a tap does. Keeping these decisions out of the view controllers lets the
// tests go through every theme with every use case (MeetHourKitTests/MHKScreenMatrixTests.m), pay, shop and observe
// included. The same models as the React Native app's src/screens.ts.
#import <Foundation/Foundation.h>
#import "MHKKit.h"

@class MHKMeetHourOptions;

NS_ASSUME_NONNULL_BEGIN

/// { title, text, icon }
typedef NSDictionary<NSString *, NSString *> MHKTile;

@interface MHKHomeModel : NSObject
@property (nonatomic, copy) NSString *kicker, *title, *lead, *cta;
/// @"/book" or @"/host"
@property (nonatomic, copy) NSString *ctaTarget;
@property (nonatomic, copy) NSString *featuresTitle, *featuresText;
@property (nonatomic, copy) NSArray<MHKTile *> *features;
@property (nonatomic, copy) NSString *howText;
@property (nonatomic, copy) NSArray<MHKTile *> *steps;
@property (nonatomic, copy) NSString *videoTitle, *videoText;
@property (nonatomic, copy) NSArray<MHKTile *> *videoFeatures;
@property (nonatomic, copy) NSString *summary;
/// Live shopping, fundraising: the shop section.
@property (nonatomic) BOOL shop;
/// The footer credit line: no Meet Hour credit for white-label kits.
@property (nonatomic, copy) NSString *credit;
@property (nonatomic, copy) NSString *hostLink;
@end
MHKHomeModel *MHKHomeModelMake(MHKKit *kit, NSDictionary *_Nullable payments);

@interface MHKBookModel : NSObject
/// The header: the use case's booking title, or its call to action for queues.
@property (nonatomic, copy) NSString *title, *intro;
/// @"slots" (free times, one-to-one), @"sessions" (a timetable with seats) or @"none" (queue).
@property (nonatomic, copy) NSString *picker;
@property (nonatomic, copy) NSString *pickerTitle, *noSlots, *name, *email, *submit;
@property (nonatomic, copy, nullable) NSString *notes;
/// Where a new booking goes next: @"/pay" (unpaid) or @"/waiting".
- (NSString *)nextFor:(NSDictionary *)booking;
@end
MHKBookModel *MHKBookModelMake(NSDictionary *useCase);
/// "3 seats left" / "Full" for a session in the timetable.
NSString *MHKSeatsLabel(NSDictionary *useCase, NSInteger seatsLeft);

@interface MHKWaitingModel : NSObject
@property (nonatomic, copy) NSString *title, *text;
/// @"pay": the payment step first; @"checkin": "I'm here"; @"wait": wait to be let in; @"open": join (or join again).
@property (nonatomic, copy) NSString *action;
@property (nonatomic, copy, nullable) NSString *button, *badge, *testNotice, *demoNote;
@property (nonatomic) BOOL pulse, live, autoOpen;
/// [label, value] pairs.
@property (nonatomic, copy) NSArray<NSArray<NSString *> *> *rows;
@property (nonatomic, copy) NSArray<NSString *> *tips;
@end
MHKWaitingModel *MHKWaitingModelMake(NSDictionary *useCase, NSDictionary *booking, NSDictionary *session, NSDictionary *_Nullable payments, NSString *_Nullable mode);

@interface MHKPayModel : NSObject
@property (nonatomic, copy) NSString *title, *status, *required, *button, *redirect, *back;
@property (nonatomic, copy, nullable) NSString *amount, *label, *testNotice, *demoNote;
@property (nonatomic) BOOL paid;
@end
MHKPayModel *MHKPayModelMake(NSDictionary *useCase, NSDictionary *booking, NSDictionary *_Nullable payments, NSString *_Nullable mode);

@interface MHKShopModel : NSObject
@property (nonatomic, copy) NSString *title, *buy, *quantity, *ordered, *ordersTitle, *paid, *unpaid, *redirect, *back, *nameLabel, *emailLabel;
@property (nonatomic, copy, nullable) NSString *testNotice;
/// { id, name, description, price, buyLabel }
@property (nonatomic, copy) NSArray<NSDictionary<NSString *, NSString *> *> *items;
/// "Give · $50.00": the order button for a quantity.
- (NSString *)orderButtonFor:(NSDictionary *)product quantity:(NSInteger)quantity;
@end
MHKShopModel *MHKShopModelMake(NSDictionary *useCase, NSDictionary *_Nullable payments, NSArray<NSDictionary *> *products);
/// The catalog's products in the kit API's shape (what GET /api/kit/products answers for this use case).
NSArray<NSDictionary *> *MHKCatalogProducts(NSDictionary *useCase);

@interface MHKHostModel : NSObject
@property (nonatomic, copy) NSString *title, *waitingTitle, *upcomingTitle, *admit, *join, *empty;
/// Webinar plan use cases: the plan badge.
@property (nonatomic, copy, nullable) NSString *planBadge;
/// Quality review: "Observe silently" on each session (button and hint), else nil.
@property (nonatomic, copy, nullable) NSString *observeButton, *observeHint;
/// Use cases that sell: the orders card ({ title, empty, paid, unpaid }), else nil.
@property (nonatomic, copy, nullable) NSDictionary<NSString *, NSString *> *orders;
/// Classes and webinars: the host adds sessions.
@property (nonatomic) BOOL canAdd;
- (BOOL)showWaiting:(NSInteger)waitingCount;
/// "Jordan Reyes (Paid)": a guest with the booking's payment status.
- (NSString *)guestLine:(NSDictionary *)booking;
/// Live mode: "Scheduled on Meet Hour" for a session whose meeting exists.
- (nullable NSString *)scheduled:(NSDictionary *)session;
@end
MHKHostModel *MHKHostModelMake(NSDictionary *useCase, NSDictionary *_Nullable payments, NSString *_Nullable mode);

@interface MHKVisitModel : NSObject
@property (nonatomic, copy) NSString *title, *leave, *ended;
@property (nonatomic, copy, nullable) NSString *shopButton;
@end
MHKVisitModel *MHKVisitModelMake(NSDictionary *useCase, NSDictionary *_Nullable payments);

@interface MHKObserveModel : NSObject
@property (nonatomic, copy) NSString *title, *notice, *loading;
@property (nonatomic, strong) MHKMeetHourOptions *options;
@end
/// The silent observer's meeting: its title, the bar's notice (visible in demo mode) and the SDK options.
MHKObserveModel *MHKObserveModelMake(NSDictionary *useCase, NSDictionary *join);

NS_ASSUME_NONNULL_END
