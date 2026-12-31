// Lays its children out left to right and wraps them onto new lines (time chips, a row's buttons).
package io.meethour.starterkit.ui;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

public final class FlowLayout extends ViewGroup {
    private final int gapX;
    private final int gapY;

    public FlowLayout(Context context, int gapX, int gapY) {
        super(context);
        this.gapX = gapX;
        this.gapY = gapY;
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int maxWidth = MeasureSpec.getSize(widthMeasureSpec) - getPaddingLeft() - getPaddingRight();
        boolean bounded = MeasureSpec.getMode(widthMeasureSpec) != MeasureSpec.UNSPECIFIED;
        int x = 0, y = 0, lineHeight = 0, widest = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            child.measure(MeasureSpec.makeMeasureSpec(bounded ? maxWidth : 0, bounded ? MeasureSpec.AT_MOST : MeasureSpec.UNSPECIFIED),
                MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            int w = child.getMeasuredWidth();
            int h = child.getMeasuredHeight();
            if (bounded && x > 0 && x + w > maxWidth) {
                x = 0;
                y += lineHeight + gapY;
                lineHeight = 0;
            }
            x += w + gapX;
            widest = Math.max(widest, x - gapX);
            lineHeight = Math.max(lineHeight, h);
        }
        int height = y + lineHeight + getPaddingTop() + getPaddingBottom();
        int width = bounded ? MeasureSpec.getSize(widthMeasureSpec) : widest + getPaddingLeft() + getPaddingRight();
        setMeasuredDimension(width, resolveSize(height, heightMeasureSpec));
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int maxWidth = r - l - getPaddingLeft() - getPaddingRight();
        int x = 0, y = 0, lineHeight = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            int w = child.getMeasuredWidth();
            int h = child.getMeasuredHeight();
            if (x > 0 && x + w > maxWidth) {
                x = 0;
                y += lineHeight + gapY;
                lineHeight = 0;
            }
            child.layout(getPaddingLeft() + x, getPaddingTop() + y, getPaddingLeft() + x + w, getPaddingTop() + y + h);
            x += w + gapX;
            lineHeight = Math.max(lineHeight, h);
        }
    }
}
