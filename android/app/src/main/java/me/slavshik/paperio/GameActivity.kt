package me.slavshik.paperio

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import java.io.IOException

/**
 * The whole game is the web build, served from the APK's assets over the
 * WebView asset loader's https origin, so module workers, `fetch` and
 * WebAssembly behave as they do on the web. Nothing of the game lives here.
 */
class GameActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val debuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        WebView.setWebContentsDebuggingEnabled(debuggable)

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", GameAssetsHandler())
            .build()
        showGame()
    }

    /**
     * A fresh WebView on the start page. Progress lives in the page's
     * localStorage, so a start after the process was killed, or after the
     * renderer died, resumes where the player was.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private fun showGame() {
        webView = WebView(this).apply {
            setBackgroundColor(getColor(R.color.game_background))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
            }
            overScrollMode = View.OVER_SCROLL_NEVER
            webViewClient = GameClient()
        }
        setContentView(webView)
        hideSystemBars()
        webView.loadUrl(START_URL)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    // The page pauses itself on `visibilitychange`; WebView raises it here.
    override fun onPause() {
        webView.onPause()
        webView.pauseTimers()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.resumeTimers()
        webView.onResume()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    private fun hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, webView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    private inner class GameClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            assetLoader.shouldInterceptRequest(request.url)

        // The game stays in the WebView; any other link opens outside it.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.host == WebViewAssetLoader.DEFAULT_DOMAIN) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
            } catch (_: ActivityNotFoundException) {
                // Nothing on the device opens it; stay in the game.
            }
            return true
        }

        // The renderer was killed (usually for memory) or crashed: replace
        // the dead WebView rather than let its loss take the app down.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== webView) return false
            view.destroy()
            showGame()
            return true
        }
    }

    /**
     * Serves `assets/game/`. The stock assets handler guesses MIME types from
     * the platform table, which lacks `application/wasm` on older releases,
     * and streaming WebAssembly compilation refuses any other type.
     */
    private inner class GameAssetsHandler : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse? {
            val file = path.substringBefore('?').ifEmpty { "index.html" }
            return try {
                WebResourceResponse(mimeType(file), null, assets.open("$ASSET_ROOT/$file"))
            } catch (_: IOException) {
                WebResourceResponse("text/plain", null, 404, "Not Found", emptyMap(), null)
            }
        }
    }

    private companion object {
        const val ASSET_ROOT = "game"
        val START_URL: String = Uri.Builder()
            .scheme("https")
            .authority(WebViewAssetLoader.DEFAULT_DOMAIN)
            .path("/index.html")
            .build()
            .toString()

        fun mimeType(file: String): String = when (file.substringAfterLast('.', "").lowercase()) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "wasm" -> "application/wasm"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            "mp3" -> "audio/mpeg"
            "ogg" -> "audio/ogg"
            "wav" -> "audio/wav"
            "txt" -> "text/plain"
            else -> "application/octet-stream"
        }
    }
}
