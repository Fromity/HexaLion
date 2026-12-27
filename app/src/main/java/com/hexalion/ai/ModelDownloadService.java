package com.hexalion.ai;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;

public class ModelDownloadService extends Service {
    private static final String TAG = "HexaInstall";
    private static final String CHANNEL = "hexa_install";
    private static final int NOTIF_ID = 41;
    static final String ACTION_START = "com.hexalion.ai.INSTALL";
    static final String ACTION_REDOWNLOAD = "com.hexalion.ai.REDOWNLOAD";
    static final String BROADCAST = "com.hexalion.ai.INSTALL_STATUS";

    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);
    private PowerManager.WakeLock wakeLock;

    static void start(Context context, boolean redownload) {
        Intent intent = new Intent(context, ModelDownloadService.class);
        intent.setAction(redownload ? ACTION_REDOWNLOAD : ACTION_START);
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
        else context.startService(intent);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        createChannel();
        startInForeground(0, "Installation d'Hexa 1…");
        final boolean redownload = intent != null && ACTION_REDOWNLOAD.equals(intent.getAction());
        if (!RUNNING.compareAndSet(false, true)) {
            return START_STICKY;
        }
        new Thread(() -> {
            try {
                runInstall(redownload);
            } finally {
                RUNNING.set(false);
                releaseWakeLock();
                stopForeground(true);
                stopSelf();
            }
        }, "hexa-install").start();
        return START_STICKY;
    }

    private void runInstall(boolean redownload) {
        acquireWakeLock();
        File dest = ModelInstall.modelFile(this);
        File part = ModelInstall.partFile(this);
        File hash = ModelInstall.hashFile(this);
        try {
            if (redownload) {
                if (dest.exists()) dest.delete();
                if (part.exists()) part.delete();
                if (hash.exists()) hash.delete();
            } else if (ModelInstall.verified(this)) {
                File legacy = new File(ModelInstall.dir(this), HexaNative.LEGACY_MODEL_NAME);
                if (legacy.exists()) legacy.delete();
                ModelInstall.succeed();
                broadcast();
                return;
            } else if (dest.exists() && dest.length() == HexaNative.DEFAULT_MODEL_BYTES) {
                publish(99, "Vérification d'Hexa 1…");
                if (ModelInstall.verifyAndStamp(this, dest)) {
                    ModelInstall.succeed();
                    broadcast();
                    return;
                }
                dest.delete();
                if (hash.exists()) hash.delete();
            } else if (dest.exists()) {
                dest.delete();
            }

            long already = part.exists() ? part.length() : 0;
            long need = Math.max(0, HexaNative.DEFAULT_MODEL_BYTES - already) + ModelInstall.MARGIN_BYTES;
            long free = ModelInstall.freeBytes(this);
            if (free < need) {
                ModelInstall.fail("Espace insuffisant : il faut environ "
                        + formatGo(need) + " libres pour installer Hexa 1.");
                broadcast();
                notifyDone(ModelInstall.error);
                return;
            }

            Exception last = null;
            for (int attempt = 1; attempt <= 6; attempt++) {
                try {
                    downloadOnce(part);
                    last = null;
                    break;
                } catch (Exception e) {
                    last = e;
                    Log.w(TAG, "download attempt " + attempt, e);
                    publish(ModelInstall.pct, "Réseau interrompu, nouvel essai…");
                    broadcast();
                    try {
                        Thread.sleep(Math.min(30_000L, 1500L * (1L << (attempt - 1))));
                    } catch (InterruptedException ignored) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
            if (last != null) {
                ModelInstall.fail("Téléchargement interrompu. Rouvre l'application pour reprendre.");
                broadcast();
                notifyDone(ModelInstall.error);
                return;
            }

            publish(99, "Vérification d'Hexa 1…");
            broadcast();
            if (!ModelInstall.verifyAndStamp(this, part)) {
                part.delete();
                ModelInstall.fail("Le fichier téléchargé est incomplet ou corrompu.");
                broadcast();
                notifyDone(ModelInstall.error);
                return;
            }
            if (dest.exists()) dest.delete();
            if (!part.renameTo(dest)) {
                ModelInstall.fail("Impossible d'enregistrer le modèle.");
                broadcast();
                notifyDone(ModelInstall.error);
                return;
            }
            File legacy = new File(ModelInstall.dir(this), HexaNative.LEGACY_MODEL_NAME);
            if (legacy.exists()) legacy.delete();
            File legacyHash = new File(ModelInstall.dir(this), HexaNative.LEGACY_MODEL_NAME + ".sha256");
            if (legacyHash.exists()) legacyHash.delete();
            File legacyPart = new File(ModelInstall.dir(this), HexaNative.LEGACY_MODEL_NAME + ".part");
            if (legacyPart.exists()) legacyPart.delete();
            ModelInstall.succeed();
            broadcast();
            notifyDone("Hexa 1 est installé.");
        } catch (Throwable t) {
            Log.e(TAG, "install failed", t);
            ModelInstall.fail(t.getMessage() == null ? "Échec de l'installation" : t.getMessage());
            broadcast();
            notifyDone(ModelInstall.error);
        }
    }

    private void downloadOnce(File part) throws Exception {
        long offset = part.exists() ? part.length() : 0;
        if (offset > HexaNative.DEFAULT_MODEL_BYTES) {
            part.delete();
            offset = 0;
        }
        HttpURLConnection conn = open(HexaNative.DEFAULT_MODEL_URL, offset);
        int code = conn.getResponseCode();
        if (code == 416 && offset == HexaNative.DEFAULT_MODEL_BYTES) {
            conn.disconnect();
            return;
        }
        if (code >= 400) {
            conn.disconnect();
            throw new IllegalStateException("HTTP " + code);
        }
        boolean append = code == 206 && offset > 0;
        if (!append && offset > 0) {
            part.delete();
            offset = 0;
        }
        InputStream in = conn.getInputStream();
        FileOutputStream out = new FileOutputStream(part, append);
        byte[] buf = new byte[64 * 1024];
        long read = offset;
        int n;
        long last = 0;
        try {
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                read += n;
                long now = System.currentTimeMillis();
                if (now - last > 400) {
                    int pct = (int) Math.min(98, (read * 100) / HexaNative.DEFAULT_MODEL_BYTES);
                    publish(pct, "Installation d'Hexa 1… " + pct + " %");
                    broadcast();
                    last = now;
                }
            }
            out.flush();
        } finally {
            out.close();
            in.close();
            conn.disconnect();
        }
        if (part.length() != HexaNative.DEFAULT_MODEL_BYTES) {
            throw new IllegalStateException("Téléchargement incomplet");
        }
    }

    private HttpURLConnection open(String url, long offset) throws Exception {
        String current = url;
        for (int i = 0; i < 6; i++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "Hexalion/1.4");
            if (offset > 0) conn.setRequestProperty("Range", "bytes=" + offset + "-");
            conn.connect();
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String next = conn.getHeaderField("Location");
                conn.disconnect();
                if (next == null) throw new IllegalStateException("Redirection sans adresse");
                current = new URL(new URL(current), next).toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Trop de redirections");
    }

    private void publish(int pct, String text) {
        ModelInstall.publish(pct, text);
        startInForeground(pct, text);
    }

    private void broadcast() {
        Intent intent = new Intent(BROADCAST);
        intent.setPackage(getPackageName());
        sendBroadcast(intent);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Installation d'Hexa 1", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Progression de l'installation du modèle");
        nm.createNotificationChannel(channel);
    }

    private void startInForeground(int pct, String text) {
        Notification notification = buildNotification(pct, text, true);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIF_ID, notification);
        }
    }

    private void notifyDone(String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(NOTIF_ID + 1, buildNotification(100, text, false));
    }

    private Notification buildNotification(int pct, String text, boolean ongoing) {
        Intent launch = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Hexalion")
                .setContentText(text)
                .setOnlyAlertOnce(true)
                .setOngoing(ongoing)
                .setContentIntent(pi);
        if (ongoing) builder.setProgress(100, Math.max(0, pct), pct <= 0);
        return builder.build();
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hexalion:install");
            wakeLock.acquire(3 * 60 * 60 * 1000L);
        } catch (Throwable ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable ignored) {
        }
        wakeLock = null;
    }

    private static String formatGo(long bytes) {
        return String.format(java.util.Locale.FRANCE, "%.1f Go", bytes / 1_000_000_000.0);
    }
}
