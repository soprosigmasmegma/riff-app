package io.github.rootscripts.riff;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.widget.RemoteViews;

/** Home screen widget: cover, song, like and playback buttons. */
public class RiffWidget extends AppWidgetProvider {
    private static final int ART = 240;
    private static String shown = "";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        shown = "";
        MediaControlsPlugin plugin = MediaControlsPlugin.instance;
        if (plugin != null) plugin.pushWidget();
        else push(context, "", "", null, false, false, false);
    }

    static synchronized void push(Context ctx, String title, String artist, Bitmap art, boolean playing, boolean liked, boolean live) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
            int[] ids = manager.getAppWidgetIds(new ComponentName(ctx, RiffWidget.class));
            if (ids.length == 0) return;
            String now = title + "\n" + artist + "\n" + System.identityHashCode(art) + playing + liked + live;
            if (now.equals(shown)) return;

            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.riff_widget);
            v.setTextViewText(R.id.w_title, title.isEmpty() ? "Riff" : title);
            v.setTextViewText(R.id.w_artist, title.isEmpty() ? "Tap to start listening" : artist);
            if (art != null) v.setImageViewBitmap(R.id.w_art, rounded(art));
            else v.setImageViewResource(R.id.w_art, R.mipmap.ic_launcher);
            v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
            v.setImageViewResource(R.id.w_like, liked ? R.drawable.ic_heart_on : R.drawable.ic_heart_off);

            Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
            PendingIntent app = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.w_root, app);
            // With no player running, every button just opens the app.
            v.setOnClickPendingIntent(R.id.w_like, live ? PlaybackService.intent(ctx, PlaybackService.ACTION_LIKE, 8) : app);
            v.setOnClickPendingIntent(R.id.w_prev, live ? PlaybackService.intent(ctx, PlaybackService.ACTION_PREV, 1) : app);
            v.setOnClickPendingIntent(R.id.w_play, live ? PlaybackService.intent(ctx, PlaybackService.ACTION_TOGGLE, 2) : app);
            v.setOnClickPendingIntent(R.id.w_next, live ? PlaybackService.intent(ctx, PlaybackService.ACTION_NEXT, 3) : app);
            manager.updateAppWidget(ids, v);
            shown = now;
        } catch (Exception ignored) {}
    }

    private static Bitmap rounded(Bitmap source) {
        Bitmap out = Bitmap.createBitmap(ART, ART, Bitmap.Config.ARGB_8888);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        BitmapShader shader = new BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        float scale = ART / (float) Math.min(source.getWidth(), source.getHeight());
        Matrix m = new Matrix();
        m.setScale(scale, scale);
        m.postTranslate((ART - source.getWidth() * scale) / 2f, (ART - source.getHeight() * scale) / 2f);
        shader.setLocalMatrix(m);
        paint.setShader(shader);
        new Canvas(out).drawRoundRect(new RectF(0, 0, ART, ART), ART / 7f, ART / 7f, paint);
        return out;
    }
}
