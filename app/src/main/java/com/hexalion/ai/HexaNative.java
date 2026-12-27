package com.hexalion.ai;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import net.ladenthin.llama.LlamaIterable;
import net.ladenthin.llama.LlamaIterator;
import net.ladenthin.llama.LlamaModel;
import net.ladenthin.llama.args.CacheType;
import net.ladenthin.llama.args.FlashAttn;
import net.ladenthin.llama.args.LoadMode;
import net.ladenthin.llama.parameters.InferenceParameters;
import net.ladenthin.llama.parameters.ModelParameters;
import net.ladenthin.llama.value.LlamaOutput;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class HexaNative {
    private static final String TAG = "HexaNative";

    public static final String DEFAULT_MODEL_URL =
            "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf";
    public static final String DEFAULT_MODEL_NAME = "hexa1-qwen3-4b-q4km.gguf";
    public static final String DEFAULT_MODEL_LABEL = "Hexa 1 · 4B";
    public static final long DEFAULT_MODEL_BYTES = 2497281120L;

    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private final AtomicBoolean generating = new AtomicBoolean(false);
    private final AtomicBoolean cancelGen = new AtomicBoolean(false);

    private WebView webView;
    private LlamaModel model;
    private LlamaIterator activeIterator;
    private String modelPath;
    private volatile boolean ready = false;

    public HexaNative(Context context) {
        this.context = context.getApplicationContext();
    }

    public void attach(WebView webView) {
        this.webView = webView;
    }

    private File modelDir() {
        File dir = new File(context.getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    public File defaultModelFile() {
        return new File(modelDir(), DEFAULT_MODEL_NAME);
    }

    @JavascriptInterface
    public String getDefaultModelUrl() {
        return DEFAULT_MODEL_URL;
    }

    @JavascriptInterface
    public String getDefaultModelName() {
        return DEFAULT_MODEL_NAME;
    }

    @JavascriptInterface
    public String getDefaultModelLabel() {
        return DEFAULT_MODEL_LABEL;
    }

    @JavascriptInterface
    public String statusJson() {
        try {
            File f = defaultModelFile();
            JSONObject o = new JSONObject();
            o.put("ready", isReady());
            o.put("downloaded", f.exists() && f.length() > 10_000_000L);
            o.put("bytes", f.exists() ? f.length() : 0);
            o.put("expectedBytes", DEFAULT_MODEL_BYTES);
            o.put("path", f.getAbsolutePath());
            o.put("downloading", downloading.get());
            o.put("generating", generating.get());
            o.put("label", DEFAULT_MODEL_LABEL);
            o.put("url", DEFAULT_MODEL_URL);
            o.put("availMem", availableMemory());
            o.put("threads", recommendedThreads());
            return o.toString();
        } catch (Exception e) {
            return "{\"ready\":false}";
        }
    }

    public boolean isReady() {
        return ready && model != null;
    }

    @JavascriptInterface
    public boolean ready() {
        return isReady();
    }

    @JavascriptInterface
    public boolean modelFilePresent() {
        File f = defaultModelFile();
        return f.exists() && f.length() > 10_000_000L;
    }

    @JavascriptInterface
    public String memoryCheck() {
        long avail = availableMemory();
        long need = 2_800_000_000L;
        try {
            JSONObject o = new JSONObject();
            o.put("availMem", avail);
            o.put("needBytes", need);
            o.put("ok", avail <= 0 || avail >= need);
            o.put("message", avail > 0 && avail < need
                    ? "Mémoire libre insuffisante pour charger Hexa 1 4B (~2,8 Go conseillés)."
                    : "Mémoire OK");
            return o.toString();
        } catch (Exception e) {
            return "{\"ok\":true}";
        }
    }

    @JavascriptInterface
    public void downloadDefaultModel() {
        if (downloading.getAndSet(true)) return;
        io.execute(() -> {
            File dest = defaultModelFile();
            File tmp = new File(dest.getAbsolutePath() + ".part");
            HttpURLConnection conn = null;
            try {
                emit("onDownloadProgress", 0, "Connexion…");
                URL url = new URL(DEFAULT_MODEL_URL);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "HexaLionAI/1.3");
                conn.connect();
                int code = conn.getResponseCode();
                if (code >= 400) throw new IllegalStateException("HTTP " + code);
                long total = conn.getContentLengthLong();
                if (total <= 0) total = DEFAULT_MODEL_BYTES;
                InputStream in = conn.getInputStream();
                FileOutputStream out = new FileOutputStream(tmp);
                byte[] buf = new byte[64 * 1024];
                long read = 0;
                int n;
                long lastEmit = 0;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    read += n;
                    long now = System.currentTimeMillis();
                    if (now - lastEmit > 250) {
                        int pct = (int) Math.min(99, (read * 100) / Math.max(1, total));
                        emit("onDownloadProgress", pct, formatBytes(read) + " / " + formatBytes(total));
                        lastEmit = now;
                    }
                }
                out.flush();
                out.close();
                in.close();
                if (dest.exists()) dest.delete();
                if (!tmp.renameTo(dest)) {
                    throw new IllegalStateException("Impossible d'enregistrer le modèle");
                }
                emit("onDownloadProgress", 100, "Téléchargement terminé");
                emitRaw("window.HexaEvents && window.HexaEvents.onDownloadDone && window.HexaEvents.onDownloadDone(true,'')");
            } catch (Throwable t) {
                Log.e(TAG, "download failed", t);
                if (tmp.exists()) tmp.delete();
                String msg = t.getMessage() == null ? "échec téléchargement" : t.getMessage();
                emitRaw("window.HexaEvents && window.HexaEvents.onDownloadDone && window.HexaEvents.onDownloadDone(false,"
                        + JSONObject.quote(msg) + ")");
            } finally {
                if (conn != null) conn.disconnect();
                downloading.set(false);
            }
        });
    }

    @JavascriptInterface
    public boolean load(String path) {
        return loadModel(path);
    }

    @JavascriptInterface
    public boolean loadDefault() {
        return loadModel(defaultModelFile().getAbsolutePath());
    }

    public boolean loadModel(String path) {
        try {
            File f = new File(path);
            if (!f.exists()) {
                Log.e(TAG, "Model file not found: " + path);
                return false;
            }
            long avail = availableMemory();
            if (avail > 0 && avail < 2_200_000_000L) {
                Log.e(TAG, "Not enough RAM to load model: " + avail);
                return false;
            }
            unload();
            int threads = recommendedThreads();
            ModelParameters params = new ModelParameters()
                    .setModel(path)
                    .setThreads(threads)
                    .setThreadsBatch(threads)
                    .setCtxSize(2048)
                    .setBatchSize(256)
                    .setUbatchSize(128)
                    .setLoadMode(LoadMode.MMAP)
                    .setCacheTypeK(CacheType.Q8_0)
                    .setCacheTypeV(CacheType.Q8_0)
                    .setFlashAttn(FlashAttn.AUTO)
                    .setGpuLayers(0)
                    .setPredict(512)
                    .setChatTemplate("chatml");
            model = new LlamaModel(params);
            modelPath = path;
            ready = true;
            Log.i(TAG, "Model loaded: " + path + " threads=" + threads);
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "Failed to load model", t);
            ready = false;
            model = null;
            return false;
        }
    }

    @JavascriptInterface
    public String generate(String prompt) {
        if (!ready || model == null) {
            return "[Hexa 1] Modèle non chargé.";
        }
        try {
            InferenceParameters ip = inference(prompt);
            String result = model.complete(ip);
            return result != null ? result : "";
        } catch (Throwable t) {
            Log.e(TAG, "Inference failed", t);
            return "[Erreur inference] " + t.getMessage();
        }
    }

    @JavascriptInterface
    public void generateStream(String prompt, String requestId) {
        if (!ready || model == null) {
            emitDone(requestId, "", "Modèle non chargé");
            return;
        }
        if (!generating.compareAndSet(false, true)) {
            emitDone(requestId, "", "Génération déjà en cours");
            return;
        }
        cancelGen.set(false);
        io.execute(() -> {
            StringBuilder full = new StringBuilder();
            LlamaIterable iterable = null;
            try {
                InferenceParameters ip = inference(prompt).withStream(true);
                iterable = model.generate(ip);
                activeIterator = iterable.iterator();
                while (activeIterator.hasNext()) {
                    if (cancelGen.get()) {
                        activeIterator.cancel();
                        break;
                    }
                    LlamaOutput out = activeIterator.next();
                    String piece = out != null && out.text != null ? out.text : "";
                    if (!piece.isEmpty()) {
                        full.append(piece);
                        emitToken(requestId, piece);
                    }
                    if (out != null && out.stop) break;
                }
                emitDone(requestId, full.toString(), cancelGen.get() ? "cancelled" : "");
            } catch (Throwable t) {
                Log.e(TAG, "stream failed", t);
                emitDone(requestId, full.toString(), t.getMessage() == null ? "erreur" : t.getMessage());
            } finally {
                try {
                    if (iterable != null) iterable.close();
                } catch (Throwable ignored) {}
                activeIterator = null;
                generating.set(false);
            }
        });
    }

    @JavascriptInterface
    public void cancelGenerate() {
        cancelGen.set(true);
        LlamaIterator it = activeIterator;
        if (it != null) {
            try {
                it.cancel();
            } catch (Throwable ignored) {}
        }
    }

    @JavascriptInterface
    public String search(String query) {
        return HexaSearch.search(query);
    }

    @JavascriptInterface
    public String httpGet(String url) {
        try {
            return HexaSearch.httpGet(url);
        } catch (Exception e) {
            return "";
        }
    }

    public void unload() {
        cancelGenerate();
        try {
            if (model != null) model.close();
        } catch (Throwable ignored) {}
        model = null;
        ready = false;
    }

    public void shutdown() {
        unload();
        io.shutdownNow();
    }

    private InferenceParameters inference(String prompt) {
        return new InferenceParameters(prompt)
                .withNPredict(768)
                .withTemperature(0.7f)
                .withTopP(0.8f)
                .withTopK(20)
                .withMinP(0.0f)
                .withRepeatPenalty(1.05f)
                .withPresencePenalty(0.4f)
                .withCachePrompt(true)
                .withStopStrings("<|im_end|>", "<|endoftext|>", "<|im_start|>");
    }

    private int recommendedThreads() {
        int cores = Runtime.getRuntime().availableProcessors();
        int threads = Math.max(2, cores - 1);
        return Math.min(6, threads);
    }

    private long availableMemory() {
        try {
            ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(info);
            return info.availMem;
        } catch (Throwable t) {
            return -1;
        }
    }

    private void emitToken(String requestId, String token) {
        emitRaw("window.HexaEvents && window.HexaEvents.onNativeToken && window.HexaEvents.onNativeToken("
                + JSONObject.quote(requestId) + "," + JSONObject.quote(token) + ")");
    }

    private void emitDone(String requestId, String full, String error) {
        emitRaw("window.HexaEvents && window.HexaEvents.onNativeDone && window.HexaEvents.onNativeDone("
                + JSONObject.quote(requestId) + "," + JSONObject.quote(full) + "," + JSONObject.quote(error == null ? "" : error) + ")");
    }

    private void emit(String fn, int pct, String text) {
        emitRaw("window.HexaEvents && window.HexaEvents." + fn + " && window.HexaEvents." + fn + "("
                + pct + "," + JSONObject.quote(text) + ")");
    }

    private void emitRaw(String js) {
        WebView view = webView;
        if (view == null) return;
        main.post(() -> {
            try {
                view.evaluateJavascript(js, null);
            } catch (Throwable ignored) {}
        });
    }

    private static String formatBytes(long n) {
        if (n > 1_000_000_000L) return String.format(java.util.Locale.US, "%.2f Go", n / 1_000_000_000.0);
        if (n > 1_000_000L) return String.format(java.util.Locale.US, "%.0f Mo", n / 1_000_000.0);
        return n + " o";
    }
}
