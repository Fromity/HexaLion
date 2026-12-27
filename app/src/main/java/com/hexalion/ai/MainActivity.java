package com.hexalion.ai;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import java.io.File;
import android.provider.MediaStore;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private HexaNative hexaNative;
    private PermissionRequest pendingMicRequest;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private WebChromeClient.FileChooserParams pendingChooser;
    private static final int REQ_FILE = 71;
    private final BroadcastReceiver installReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            pushInstallStatus();
            if (ModelInstall.done && hexaNative != null && !hexaNative.ready()) {
                new Thread(() -> {
                    boolean ok = hexaNative.loadDefault();
                    runOnUiThread(() -> {
                        if (webView != null) {
                            webView.evaluateJavascript(
                                    "window.HexaEvents && window.HexaEvents.onNativeReady && window.HexaEvents.onNativeReady(" + ok + ")",
                                    null
                            );
                        }
                    });
                }, "hexa-load").start();
            }
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        applyChrome("light");
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#FFFFFF"));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        try {
            settings.setOffscreenPreRaster(true);
        } catch (Throwable ignored) {
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingMicRequest = request;
                        ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.RECORD_AUDIO},
                                42
                        );
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                pendingChooser = params;
                if (params != null && params.isCaptureEnabled()) {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                            != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.CAMERA}, 44);
                        return true;
                    }
                    return launchCamera();
                }
                return launchChooser(params);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }
        });

        hexaNative = new HexaNative(this);
        hexaNative.attach(webView);
        webView.addJavascriptInterface(hexaNative, "HexaNative");
        webView.addJavascriptInterface(new ChromeBridge(), "HexaChrome");

        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.loadUrl("file:///android_asset/www/index.html");

        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 43);
        }
        IntentFilter filter = new IntentFilter(ModelDownloadService.BROADCAST);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(installReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(installReceiver, filter);
        }
        hexaNative.ensureModel();
        if (ModelInstall.verified(this) || hexaNative.modelFilePresent()) {
            new Thread(() -> hexaNative.loadDefault(), "hexa-load").start();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (hexaNative != null) {
            hexaNative.ensureModel();
            pushInstallStatus();
            if (!hexaNative.ready() && hexaNative.modelFilePresent()) {
                new Thread(() -> {
                    boolean ok = hexaNative.loadDefault();
                    runOnUiThread(() -> {
                        if (webView != null) {
                            webView.evaluateJavascript(
                                    "window.HexaEvents && window.HexaEvents.onNativeReady && window.HexaEvents.onNativeReady(" + ok + ")",
                                    null
                            );
                        }
                    });
                }, "hexa-load").start();
            }
        }
    }

    private void applyChrome(String theme) {
        boolean light = !"dark".equals(theme);
        int color = Color.parseColor(light ? "#FFFFFF" : "#212121");
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        WindowInsetsControllerCompat insets =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insets != null) {
            insets.setAppearanceLightStatusBars(light);
            insets.setAppearanceLightNavigationBars(light);
        }
        if (webView != null) webView.setBackgroundColor(color);
    }

    private final class ChromeBridge {
        @android.webkit.JavascriptInterface
        public void setTheme(String theme) {
            runOnUiThread(() -> applyChrome(theme));
        }
    }

    private void pushInstallStatus() {
        if (webView == null) return;
        String text = ModelInstall.error != null && !ModelInstall.error.isEmpty()
                ? ModelInstall.error
                : (ModelInstall.text == null ? "" : ModelInstall.text);
        webView.evaluateJavascript(
                "window.HexaEvents && window.HexaEvents.onDownloadProgress && window.HexaEvents.onDownloadProgress("
                        + ModelInstall.pct + "," + org.json.JSONObject.quote(text) + ")",
                null
        );
        if (ModelInstall.done) {
            webView.evaluateJavascript(
                    "window.HexaEvents && window.HexaEvents.onDownloadDone && window.HexaEvents.onDownloadDone(true,'')",
                    null
            );
        } else if (ModelInstall.error != null && !ModelInstall.error.isEmpty()) {
            webView.evaluateJavascript(
                    "window.HexaEvents && window.HexaEvents.onDownloadDone && window.HexaEvents.onDownloadDone(false,"
                            + org.json.JSONObject.quote(ModelInstall.error) + ")",
                    null
            );
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 44) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                launchCamera();
            } else if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
                fileCallback = null;
            }
            return;
        }
        if (requestCode != 42 || pendingMicRequest == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pendingMicRequest.grant(pendingMicRequest.getResources());
        } else {
            pendingMicRequest.deny();
        }
        pendingMicRequest = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK) {
            if (data != null && data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                result = new Uri[n];
                for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            } else if (cameraUri != null) {
                result = new Uri[]{cameraUri};
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
        cameraUri = null;
    }

    private boolean launchChooser(WebChromeClient.FileChooserParams params) {
        try {
            Intent intent = params != null ? params.createIntent() : new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(Intent.createChooser(intent, "Choisir un fichier"), REQ_FILE);
            return true;
        } catch (Throwable t) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = null;
            return false;
        }
    }

    private boolean launchCamera() {
        try {
            File dir = new File(getCacheDir(), "captures");
            if (!dir.exists()) dir.mkdirs();
            File photo = new File(dir, "capture.jpg");
            cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".files", photo);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, REQ_FILE);
            return true;
        } catch (Throwable t) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = null;
            return false;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(installReceiver);
        } catch (Throwable ignored) {
        }
        if (hexaNative != null) {
            hexaNative.shutdown();
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
