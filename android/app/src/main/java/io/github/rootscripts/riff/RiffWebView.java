package io.github.rootscripts.riff;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;

import com.getcapacitor.CapacitorWebView;

/**
 * Some songs only come as a video file, and the WebView pauses video as soon as the app
 * leaves the screen. While a song is loaded the WebView is therefore told it is still on
 * screen. The page itself is told the truth, so it still stops its visuals.
 */
public class RiffWebView extends CapacitorWebView {
    private static volatile boolean songLoaded;

    public RiffWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    static void setSongLoaded(boolean loaded) {
        songLoaded = loaded;
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        boolean keep = songLoaded && visibility != View.VISIBLE;
        super.onWindowVisibilityChanged(keep ? View.VISIBLE : visibility);
        evaluateJavascript("window.__riffBackground&&window.__riffBackground(" + keep + ")", null);
    }
}
