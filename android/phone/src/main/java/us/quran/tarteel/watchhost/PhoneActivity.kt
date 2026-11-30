package us.quran.tarteel.watchhost

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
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
    private lateinit var webView: WebView
    private lateinit var downloadStager: DownloadStager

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
                WearLibraryTransfer.publish(this, snapshot)
            },
            onCommandResult = { ackJson ->
                WearCommandReplies.reply(this, ackJson)
            },
        )
        downloadStager.removeIncompleteTransfers()
        currentActivity = this

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            webViewClient = object : WebViewClient() {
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
                    view.evaluateJavascript(
                        "window.dispatchEvent(new Event('open-tarteel-native-ready'))",
                        null,
                    )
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

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        if (currentActivity === this) currentActivity = null
        bridgeExecutor.shutdownNow()
        transferExecutor.shutdown()
        downloadStager.removeIncompleteTransfers()
        webView.destroy()
        super.onDestroy()
    }

    private fun dispatchWatchCommand(commandJson: String) {
        val payload = JSONObject.quote(commandJson)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('open-tarteel-watch-command',{detail:$payload}))",
                null,
            )
        }
    }

    companion object {
        @Volatile
        private var currentActivity: PhoneActivity? = null

        fun forwardWatchCommand(commandJson: String): Boolean {
            val activity = currentActivity ?: return false
            activity.dispatchWatchCommand(commandJson)
            return true
        }
    }
}
