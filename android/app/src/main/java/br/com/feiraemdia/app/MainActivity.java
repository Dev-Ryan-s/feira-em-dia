package br.com.feiraemdia.app;

import android.annotation.SuppressLint;
import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.WindowManager;
import android.webkit.WebResourceResponse;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.net.http.SslError;
import android.widget.Toast;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final int REQUEST_STORAGE_PERMISSION = 1;
    private static final Uri SITE_URI = Uri.parse(BuildConfig.SITE_URL);
    private final String siteHost = SITE_URI.getHost();
    private final int sitePort = SITE_URI.getPort();
    private WebView webView;
    private Uri pendingDownloadUri;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(23, 107, 80));
        getWindow().setNavigationBarColor(Color.rgb(16, 45, 36));
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        CookieManager.getInstance().setAcceptCookie(true);
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serveBundledAsset(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isSiteUrl(uri)) return false;
                openExternalUrl(uri);
                return true;
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
            }
        });
        webView.setWebChromeClient(new WebChromeClient());
        webView.setDownloadListener(createDownloadListener());
        setContentView(webView);
        webView.loadUrl(BuildConfig.SITE_URL);
    }

    private WebResourceResponse serveBundledAsset(Uri uri) {
        if (!isSiteUrl(uri)) return null;

        String path = uri.getPath();
        if (path == null || path.equals("/api") || path.startsWith("/api/")) return null;

        String assetPath = path.equals("/") ? "index.html" : path.substring(1);
        try {
            String mimeType = getMimeType(assetPath);
            String encoding = mimeType.startsWith("text/") ||
                mimeType.equals("application/javascript") ||
                mimeType.equals("application/manifest+json") ? "UTF-8" : null;
            return new WebResourceResponse(mimeType, encoding, getAssets().open(assetPath));
        } catch (java.io.IOException error) {
            return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                Collections.emptyMap(),
                new java.io.ByteArrayInputStream("Asset not found".getBytes(java.nio.charset.StandardCharsets.UTF_8))
            );
        }
    }

    private String getMimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        return "application/octet-stream";
    }

    private DownloadListener createDownloadListener() {
        return (url, userAgent, contentDisposition, mimeType, contentLength) -> {
            Uri uri = Uri.parse(url);
            if (!isSiteUrl(uri) || uri.getPath() == null || !uri.getPath().endsWith(".apk")) {
                Toast.makeText(this, "Este download nao e permitido pelo aplicativo.", Toast.LENGTH_LONG).show();
                return;
            }

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                pendingDownloadUri = uri;
                requestPermissions(
                    new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE },
                    REQUEST_STORAGE_PERMISSION
                );
                return;
            }

            enqueueApkDownload(uri);
        };
    }

    private void enqueueApkDownload(Uri uri) {
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (manager == null) {
            Toast.makeText(this, "O gerenciador de downloads nao esta disponivel.", Toast.LENGTH_LONG).show();
            return;
        }

        String fileName = "feira-em-dia-" + System.currentTimeMillis() + ".apk";
        DownloadManager.Request request = new DownloadManager.Request(uri)
            .setMimeType("application/vnd.android.package-archive")
            .setTitle("Feira em Dia APK")
            .setDescription("Baixando o aplicativo Feira em Dia")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setAllowedOverMetered(true)
            .setAllowedOverRoaming(false)
            .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
        manager.enqueue(request);
        Toast.makeText(this, "O APK sera baixado para a pasta Downloads.", Toast.LENGTH_LONG).show();
    }

    private boolean isSiteUrl(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) &&
            siteHost.equalsIgnoreCase(uri.getHost()) &&
            uri.getPort() == sitePort;
    }

    private void openExternalUrl(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme) &&
            !"mailto".equalsIgnoreCase(scheme) && !"tel".equalsIgnoreCase(scheme)) {
            Toast.makeText(this, "Este link nao e permitido pelo aplicativo.", Toast.LENGTH_LONG).show();
            return;
        }

        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "Nenhum aplicativo pode abrir este link.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
            CookieManager.getInstance().flush();
        }
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_STORAGE_PERMISSION) return;

        Uri downloadUri = pendingDownloadUri;
        pendingDownloadUri = null;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED && downloadUri != null) {
            enqueueApkDownload(downloadUri);
        } else {
            Toast.makeText(this, "Permita o acesso ao armazenamento para baixar o APK.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
