package com.hexalion.ai;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private HexaNative hexaNative;
    private PermissionRequest pendingMicRequest;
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
        getWindow().setStatusBarColor(Color.parseColor("#0D0D0F"));
        getWindow().setNavigationBarColor(Color.parseColor("#0D0D0F"));
        WindowInsetsControllerCompat insets =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insets != null) {
            insets.setAppearanceLightStatusBars(false);
            insets.setAppearanceLightNavigationBars(false);
        }
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0D0D0F"));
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
        if (requestCode != 42 || pendingMicRequest == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pendingMicRequest.grant(pendingMicRequest.getResources());
        } else {
            pendingMicRequest.deny();
        }
        pendingMicRequest = null;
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
