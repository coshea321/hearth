package ie.hearth.tv;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Hearth TV: opens the live Hearth site full-screen on a Fire TV.
 *
 * It is only a window onto the website. Hearth itself (the TV wall, the
 * remote-control navigation, updates) all lives in the site, so a new Hearth
 * version reaches the TV without touching this app. The only things this
 * app adds:
 *  - "HearthTV/1" on the user agent, which makes Hearth start on the TV wall
 *    the first time (src/js/20b-wall.js, hearthIsTvApp);
 *  - the screen stays on while the app is open (it is a wall display);
 *  - Back asks Hearth first (hearthTvBack: full app -> back to the wall),
 *    then goes back from an outside page, else sends the app to the
 *    background without closing it.
 * Login is the normal Cloudflare Access email code; its cookie is kept.
 */
public class MainActivity extends Activity {
    static final String HEARTH_URL = "https://miniature-journey-b9p.pages.dev/";
    static final String HEARTH_HOST = "miniature-journey-b9p.pages.dev";

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // Hearth keeps everything in localStorage
        s.setDatabaseEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " HearthTV/1");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true); // the Access login hops via cloudflareaccess.com

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                // Web pages open here; anything else (mailto:, tel:, intent:) is ignored.
                String scheme = Uri.parse(url).getScheme();
                return !("https".equals(scheme) || "http".equals(scheme));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                // A TV has no GPS: say no at once so the weather falls straight
                // back to its home town instead of waiting for a timeout.
                callback.invoke(origin, false, false);
            }
        });

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(HEARTH_URL);
        }
        web.requestFocus();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
            "(function(){try{return !!(window.hearthTvBack && hearthTvBack());}catch(e){return false;}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String handled) {
                    if ("true".equals(handled)) return;
                    String url = web.getUrl();
                    boolean onHearth = url != null && HEARTH_HOST.equals(Uri.parse(url).getHost());
                    if (!onHearth && web.canGoBack()) web.goBack();
                    else moveTaskToBack(true);
                }
            });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush(); // keep the login if the TV is unplugged
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
