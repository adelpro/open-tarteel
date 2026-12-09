package us.quran.tarteel.watchhost

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebChromeClient
import android.webkit.ConsoleMessage
import android.webkit.WebViewClient
import android.webkit.JavascriptInterface
import android.util.Log
import android.view.Menu
import android.view.MenuItem
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.concurrent.Executors

private val APP_URI = Uri.parse(BuildConfig.WEB_APP_URL)
private val APP_ORIGIN = "${APP_URI.scheme}://${APP_URI.authority}"

class PhoneActivity : Activity() {
    private val bridgeExecutor = Executors.newSingleThreadExecutor()
    private val transferExecutor = Executors.newSingleThreadExecutor()
    private val progressExecutor = Executors.newSingleThreadExecutor()
    private val stateExecutor = Executors.newSingleThreadExecutor()
    private val themeExecutor = Executors.newSingleThreadExecutor()
    private lateinit var webView: WebView
    private lateinit var downloadStager: DownloadStager
    private var webPageReady = false
    private val queuedWatchCommands = ArrayDeque<String>()
    private val javascriptBridge = PhoneJavascriptBridge()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        downloadStager = DownloadStager(
            filesDirectory = filesDir,
            onTrackStaged = { transferId ->
                transferExecutor.execute {
                    runCatching { WearTrackTransfer.send(this, filesDir, transferId) }
                }
            },
            onLibrarySnapshot = { snapshot ->
                Log.i("TarteelPhone", "Publishing watch library page")
                runCatching { WearLibraryTransfer.publish(this, snapshot) }
                    .onSuccess { Log.i("TarteelPhone", "Published watch library page") }
                    .onFailure { Log.e("TarteelPhone", "Watch library publish failed", it) }
            },
            onCommandResult = { ackJson ->
                WearCommandReplies.reply(this, ackJson)
            },
            onPlaybackState = { stateJson ->
                // Off the bridge thread so the pending web request is answered at once.
                stateExecutor.execute {
                    runCatching { WearPlaybackState.publish(this, stateJson) }
                }
            },
            onTheme = { themeJson ->
                // Off the bridge thread so the pending web request is answered at once.
                themeExecutor.execute {
                    runCatching { WearThemeSync.publish(this, themeJson) }
                }
            },
            onTransferProgress = { trackId, sentBytes, totalBytes ->
                // Off the bridge thread so the pending web request is answered at once.
                progressExecutor.execute {
                    runCatching {
                        WearTrackTransfer.reportProgress(
                            this,
                            trackId,
                            sentBytes,
                            totalBytes,
                        )
                    }
                }
            },
        )
        downloadStager.removeIncompleteTransfers()
        currentActivity = this

        // Debug builds only: lets `adb forward` + chrome://inspect read the page.
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // Keep a compatibility transport for emulator/device WebViews that
            // do not expose WebMessageListener. The loaded origin is pinned to
            // WEB_APP_URL and external links are opened outside this WebView.
            addJavascriptInterface(javascriptBridge, "OpenTarteelPhoneBridge")
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    Log.i("TarteelJS", "${consoleMessage.messageLevel()}: ${consoleMessage.message()}")
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    val uri = Uri.parse(url)
                    val trusted = uri.scheme == APP_URI.scheme &&
                        uri.host == APP_URI.host && uri.port == APP_URI.port
                    if (trusted) {
                        view.addJavascriptInterface(javascriptBridge, "OpenTarteelPhoneBridge")
                    } else {
                        view.removeJavascriptInterface("OpenTarteelPhoneBridge")
                    }
                    webPageReady = false
                    super.onPageStarted(view, url, favicon)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val uri = request.url
                    if (uri.scheme == APP_URI.scheme &&
                        uri.host == APP_URI.host &&
                        uri.port == APP_URI.port
                    ) {
                        return false
                    }
                    if (uri.scheme == "https" || uri.scheme == "http") {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    Log.i("TarteelPhone", "WebView ready at $url; webMessage=${WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)}")
                    webPageReady = true
                    view.evaluateJavascript(
                        """(function(){
                            if (!window.OpenTarteelNative && window.OpenTarteelPhoneBridge) {
                              window.OpenTarteelNative = {
                                postMessage: function(message) { window.OpenTarteelPhoneBridge.postMessage(String(message)); },
                                addEventListener: function(type, listener) {
                                  if (type !== 'message') return;
                                  window.addEventListener('open-tarteel-native-message', function(event) {
                                    listener({ data: event.detail });
                                  });
                                }
                              };
                            }
                            window.dispatchEvent(new Event('open-tarteel-native-ready'));
                          })()""".trimIndent(),
                    ) { result ->
                        view.evaluateJavascript(
                            "JSON.stringify({native:typeof window.OpenTarteelNative,watch:typeof window.OpenTarteelWatch,phone:typeof window.OpenTarteelPhoneBridge})",
                        ) { state -> Log.i("TarteelPhone", "Bridge objects after page ready: $state") }
                    }
                    while (queuedWatchCommands.isNotEmpty()) {
                        dispatchWatchCommandNow(queuedWatchCommands.removeFirst())
                    }
                }
            }
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                webView,
                "OpenTarteelNative",
                setOf(APP_ORIGIN),
            ) { _, message: WebMessageCompat, _, isMainFrame, replyProxy ->
                if (!isMainFrame) return@addWebMessageListener
                val payload = message.data ?: return@addWebMessageListener
                bridgeExecutor.execute {
                    Log.i("TarteelPhone", "Received WebMessage bridge request")
                    val response = downloadStager.handleRequest(payload)
                    runOnUiThread { replyProxy.postMessage(response) }
                }
            }
        }

        setContentView(webView)
        if (savedInstanceState == null) {
            webView.loadUrl(BuildConfig.WEB_APP_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    /** Action-bar menu: one item that reloads the loaded page. */
    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(Menu.NONE, MENU_REFRESH, Menu.NONE, getString(R.string.menu_refresh))
            .setIcon(android.R.drawable.ic_menu_rotate)
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        if (item.itemId == MENU_REFRESH) {
            webView.reload()
            return true
        }
        return super.onOptionsItemSelected(item)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        if (currentActivity === this) currentActivity = null
        bridgeExecutor.shutdownNow()
        transferExecutor.shutdown()
        progressExecutor.shutdown()
        stateExecutor.shutdown()
        themeExecutor.shutdown()
        downloadStager.removeIncompleteTransfers()
        webView.destroy()
        super.onDestroy()
    }

    private fun dispatchWatchCommand(commandJson: String) {
        runOnUiThread {
            if (!webPageReady) {
                queuedWatchCommands.addLast(commandJson)
                return@runOnUiThread
            }
            dispatchWatchCommandNow(commandJson)
        }
    }

    private fun dispatchWatchCommandNow(commandJson: String) {
        val payload = JSONObject.quote(commandJson)
        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('open-tarteel-watch-command',{detail:$payload}))",
            null,
        )
    }

    private inner class PhoneJavascriptBridge {
        @JavascriptInterface
        fun postMessage(payload: String) {
            bridgeExecutor.execute {
                Log.i("TarteelPhone", "Received JavaScript bridge request")
                val response = downloadStager.handleRequest(payload)
                val detail = JSONObject.quote(response)
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('open-tarteel-native-message',{detail:$detail}))",
                        null,
                    )
                }
            }
        }
    }

    companion object {
        private const val MENU_REFRESH = 1

        @Volatile
        private var currentActivity: PhoneActivity? = null

        fun forwardWatchCommand(commandJson: String): Boolean {
            val activity = currentActivity ?: return false
            activity.dispatchWatchCommand(commandJson)
            return true
        }
    }
}
