package kz.moneta.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

// Виджет на рабочий стол: траты сегодня и за месяц, кнопки «＋» и «🎤».
public class MonetaWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        updateAll(c, m, ids);
    }

    static void updateAll(Context c, AppWidgetManager m, int[] ids) {
        SharedPreferences p = c.getSharedPreferences(BankNotificationListener.PREFS, Context.MODE_PRIVATE);
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            v.setTextViewText(R.id.w_day, p.getString("w_day", "—"));
            v.setTextViewText(R.id.w_month, "За месяц: " + p.getString("w_month", "—"));
            v.setOnClickPendingIntent(R.id.w_root, open(c, null, 10));
            v.setOnClickPendingIntent(R.id.w_add, open(c, "add", 11));
            v.setOnClickPendingIntent(R.id.w_voice, open(c, "voice", 12));
            m.updateAppWidget(id, v);
        }
    }

    private static PendingIntent open(Context c, String action, int code) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) i.putExtra("action", action);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
