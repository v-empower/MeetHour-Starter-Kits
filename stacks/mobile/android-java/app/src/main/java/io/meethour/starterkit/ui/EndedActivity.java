// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
package io.meethour.starterkit.ui;

import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Screens;

public class EndedActivity extends KitActivity {
    @Override
    protected String title() {
        return kit.appName;
    }

    @Override
    protected void render() {
        boolean host = "host".equals(extra("who"));
        String id = extra("id");
        String token = extra("t");
        LinearLayout c = ui.card();
        TextView check = ui.text("✓", 24, t.link, true);
        check.setGravity(Gravity.CENTER);
        check.setBackground(ui.rounded(t.primarySoft, null, 26));
        c.addView(check, new LinearLayout.LayoutParams(ui.dp(52), ui.dp(52)));
        c.addView(ui.h1(Screens.visit(kit.useCase, app.payments()).ended));
        String noun = kit.useCase.noun;
        c.addView(ui.muted(host
            ? "You left the " + noun + ". " + kit.useCase.guestLabel + "s who are still in it can carry on until it ends."
            : "You can close the app, or book another " + noun + "."));
        if (host) {
            c.addView(ui.button("Back to the dashboard", v -> hostDashboard()), Ui.matchWrap());
        } else {
            c.addView(ui.button("Back to home", v -> home()), Ui.matchWrap());
            if (id != null) c.addView(ui.button("Rejoin", "ghost", v -> replace(VisitActivity.class, "id", id, "t", token)), Ui.matchWrap());
            if (Kit.hasBooking(kit.useCase)) c.addView(ui.button(kit.fill().f(kit.useCase.cta()), "ghost", v -> replace(BookActivity.class)), Ui.matchWrap());
        }
        content.addView(c, Ui.matchWrap());
    }
}
