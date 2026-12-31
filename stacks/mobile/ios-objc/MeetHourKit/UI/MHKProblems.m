#import "MHKProblems.h"
#import "MHKFill.h"
#import "MHKJSON.h"

@implementation MHKProblems

+ (UIView *)serverUnreachable:(MHKApiError *)error apiBase:(NSString *)apiBase t:(MHKTokens *)t retry:(MHKAction)retry settings:(MHKAction)settings {
    BOOL local = [apiBase containsString:@"localhost"] || [apiBase containsString:@"127.0.0.1"];
    NSMutableArray *views = [NSMutableArray arrayWithArray:@[
        [MHKUI h2:@"Can't reach the kit server" t:t],
        [MHKUI muted:[NSString stringWithFormat:@"The app looked for it at %@.", apiBase] t:t],
        [MHKUI body:@"Start the kit's web app first (in the kit folder: cd web, then the run commands in README.md)." t:t],
    ]];
    if (local) {
        [views addObject:[MHKUI small:@"On a phone, localhost is the phone itself: set your computer's address (http://<computer IP>:<port>) in Settings, or apiUrl in kit.config.json." t:t]];
    }
    [views addObject:[MHKUI small:@"Meanwhile the app shows the theme and texts bundled with it." t:t]];
    [views addObject:[MHKUI button:@"Try again" icon:@"refresh-cw" style:MHKButtonPrimary small:NO t:t action:retry]];
    if (settings) [views addObject:[MHKUI button:@"Server address" icon:@"settings" style:MHKButtonGhost small:NO t:t action:settings]];
    return [MHKUI card:views t:t];
}

+ (UIView *)loadProblem:(MHKApiError *)error apiBase:(NSString *)apiBase t:(MHKTokens *)t retry:(MHKAction)retry settings:(MHKAction)settings {
    if (!error || error.isUnreachable) return [self serverUnreachable:error apiBase:apiBase t:t retry:retry settings:settings];
    return [MHKUI card:@[
        [MHKUI h2:@"Something went wrong" t:t],
        [MHKUI alert:MHKErrorMessage(error) tone:MHKToneError t:t],
        [MHKUI button:@"Try again" icon:@"refresh-cw" style:MHKButtonPrimary small:NO t:t action:retry],
    ] t:t];
}

+ (UIView *)joinProblem:(MHKApiError *)e t:(MHKTokens *)t retry:(MHKAction)retry back:(MHKAction)back {
    NSString *title = @"Could not open the meeting";
    NSString *text = MHKErrorMessage(e);
    if (e.isUnreachable) {
        title = @"Can't reach the kit server";
    } else if (e.isDemoUnavailable) {
        title = @"The demo meeting service is not answering";
        text = [NSString stringWithFormat:@"%@ Demo meetings come from Meet Hour's demo service; try again in a moment, or connect your own Meet Hour account in the kit's .env.", text];
    } else if (e.isPlanRequired) {
        title = @"Your Meet Hour plan does not include this";
    } else if ([e.code isEqualToString:@"too_early"]) {
        title = @"Not yet";
        NSString *starts = MHKFormatTime(MHKStrOrNil(e.body[@"startsAt"]), nil);
        if (starts.length) text = [NSString stringWithFormat:@"%@ It starts %@.", text, starts];
    }
    return [MHKUI card:@[
        [MHKUI h2:title t:t],
        [MHKUI muted:text t:t],
        [MHKUI button:@"Try again" icon:@"refresh-cw" style:MHKButtonPrimary small:NO t:t action:retry],
        [MHKUI button:@"Go back" style:MHKButtonGhost t:t action:back],
    ] t:t];
}

@end
