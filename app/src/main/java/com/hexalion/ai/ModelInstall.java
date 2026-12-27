package com.hexalion.ai;

import android.content.Context;
import android.os.StatFs;

import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.Locale;

final class ModelInstall {
    static final String SHA256 = "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597";
    static final long MARGIN_BYTES = 180_000_000L;

    static volatile boolean active = false;
    static volatile int pct = 0;
    static volatile String text = "";
    static volatile String error = "";
    static volatile boolean done = false;

    private ModelInstall() {}

    static File dir(Context context) {
        File dir = new File(context.getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    static File modelFile(Context context) {
        return new File(dir(context), HexaNative.DEFAULT_MODEL_NAME);
    }

    static File partFile(Context context) {
        return new File(dir(context), HexaNative.DEFAULT_MODEL_NAME + ".part");
    }

    static File hashFile(Context context) {
        return new File(dir(context), HexaNative.DEFAULT_MODEL_NAME + ".sha256");
    }

    static boolean verified(Context context) {
        File model = modelFile(context);
        File hash = hashFile(context);
        if (!model.exists() || model.length() != HexaNative.DEFAULT_MODEL_BYTES) return false;
        if (!hash.exists()) return false;
        try {
            String stored = readSmall(hash).trim().toLowerCase(Locale.US);
            return SHA256.equals(stored);
        } catch (Exception e) {
            return false;
        }
    }

    static boolean verifyAndStamp(Context context, File file) throws Exception {
        if (file.length() != HexaNative.DEFAULT_MODEL_BYTES) return false;
        String actual = sha256(file);
        if (!SHA256.equals(actual)) return false;
        java.io.FileOutputStream out = new java.io.FileOutputStream(hashFile(context));
        out.write(actual.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        out.close();
        return true;
    }

    static long freeBytes(Context context) {
        StatFs stat = new StatFs(dir(context).getAbsolutePath());
        return stat.getAvailableBytes();
    }

    static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        FileInputStream in = new FileInputStream(file);
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) != -1) digest.update(buf, 0, n);
        in.close();
        byte[] hash = digest.digest();
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static String readSmall(File file) throws Exception {
        FileInputStream in = new FileInputStream(file);
        byte[] buf = new byte[(int) Math.min(file.length(), 128)];
        int n = in.read(buf);
        in.close();
        return n <= 0 ? "" : new String(buf, 0, n, java.nio.charset.StandardCharsets.US_ASCII);
    }

    static void publish(int percent, String message) {
        active = percent < 100 && (error == null || error.isEmpty());
        pct = percent;
        text = message == null ? "" : message;
        if (percent < 100) {
            done = false;
            error = "";
        }
    }

    static void fail(String message) {
        active = false;
        done = false;
        error = message == null ? "Échec de l'installation" : message;
        text = error;
    }

    static void succeed() {
        active = false;
        done = true;
        pct = 100;
        error = "";
        text = "Hexa 1 est prêt.";
    }
}
