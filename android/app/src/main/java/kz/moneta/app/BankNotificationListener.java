package kz.moneta.app;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;
import java.util.regex.Pattern;

// Читает уведомления банков и кладёт их в очередь. Приложение забирает очередь,
// как только откроется (или сразу, если оно уже открыто), — ни одна трата не теряется.
public class BankNotificationListener extends NotificationListenerService {
    static final String PREFS = "moneta";

    private static final String[] BANK_WORDS = {
            "kaspi", "halyk", "homebank", "jusan", "freedom", "forte", "bcc", "centercredit", "eurasian", "altyn",
            "otbasy", "rbk", "bereke", "homecredit", "home credit", "shinhan", "vtb", "sber", "tinkoff", "tbank", "alfa",
            "raiffeisen", "gazprombank", "ozon", "wildberries", "yoomoney", "qiwi", "revolut", "wise", "paypal",
            "bank", "банк", "wallet", "кошел", "pay", "card", "kart", "money"
    };
    private static final String[] SMS_APPS = {
            "com.google.android.apps.messaging", "com.samsung.android.messaging", "com.android.mms",
            "com.miui.sms", "com.android.messaging", "com.oneplus.mms"
    };
    // Есть сумма с валютой — значит, похоже на операцию.
    private static final Pattern MONEY = Pattern.compile(
            "\\d[\\d\\s .,]*\\s*(₸|тг|kzt|тенге|₽|руб|rub|\\$|usd|€|eur|сом|kgs|сум|uzs)", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    static boolean looksLikeBank(String pkg, String label) {
        String s = (pkg + " " + label).toLowerCase(Locale.ROOT);
        for (String w : BANK_WORDS) if (s.contains(w)) return true;
        return false;
    }

    private static boolean isSmsApp(String pkg) {
        for (String p : SMS_APPS) if (p.equals(pkg)) return true;
        return false;
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            String pkg = sbn.getPackageName();
            if (pkg.equals(getPackageName())) return;
            Notification n = sbn.getNotification();
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;

            SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
            JSONArray watched = new JSONArray(p.getString("watched", "[]"));
            if (watched.length() > 0) {
                boolean ok = false;
                for (int i = 0; i < watched.length(); i++) if (pkg.equals(watched.optString(i))) ok = true;
                if (!ok) return;
            } else {
                String label = "";
                try { label = String.valueOf(getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(pkg, 0))); } catch (Exception ignored) { }
                if (!looksLikeBank(pkg, label) && !isSmsApp(pkg)) return;
            }

            Bundle ex = n.extras;
            CharSequence title = ex.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence big = ex.getCharSequence(Notification.EXTRA_BIG_TEXT);
            CharSequence text = ex.getCharSequence(Notification.EXTRA_TEXT);
            String body = (big != null && big.length() > 0 ? big : text != null ? text : "").toString();
            String full = ((title != null ? title + "\n" : "") + body).trim();
            if (full.isEmpty() || !MONEY.matcher(full).find()) return;

            // одно и то же уведомление Android может прислать несколько раз
            String hash = Integer.toHexString((pkg + "|" + full).hashCode());
            JSONArray seen = new JSONArray(p.getString("seen", "[]"));
            for (int i = 0; i < seen.length(); i++) if (hash.equals(seen.optString(i))) return;
            JSONArray seen2 = new JSONArray();
            for (int i = Math.max(0, seen.length() - 80); i < seen.length(); i++) seen2.put(seen.optString(i));
            seen2.put(hash);

            JSONObject item = new JSONObject();
            item.put("text", full);
            item.put("pkg", pkg);
            item.put("time", sbn.getPostTime());
            synchronized (BankNotificationListener.class) {
                JSONArray q = new JSONArray(p.getString("pending", "[]"));
                q.put(item);
                p.edit().putString("pending", q.toString()).putString("seen", seen2.toString()).commit();
            }
            MainActivity.notifyNew();
        } catch (Exception ignored) { }
    }

    static String takePending(Context c) {
        synchronized (BankNotificationListener.class) {
            SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String q = p.getString("pending", "[]");
            p.edit().putString("pending", "[]").commit();
            return q;
        }
    }
}
