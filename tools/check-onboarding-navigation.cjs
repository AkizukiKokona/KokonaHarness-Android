const fs = require('node:fs');
const assert = require('node:assert/strict');

const settings = fs.readFileSync('app/assets/official-settings-client.js', 'utf8');
const effectStart = settings.indexOf('const appeared = onboardingStepSeen.current === void 0 && onboardingStep !== void 0;');
assert.notEqual(effectStart, -1, 'onboarding appearance effect must exist');
const effectEnd = settings.indexOf('}, [', effectStart);
const effect = settings.slice(effectStart, effectEnd);
assert.match(effect, /if \(appeared && open && requestedOnboarding === void 0\) close\(\);/,
  'only automatic onboarding may close the settings panel');
const launcherStart = settings.indexOf('openOnboarding: (id) => {');
const launcherEnd = settings.indexOf('\n\t\t\t\t\t\t\t}', launcherStart);
assert.match(settings.slice(launcherStart, launcherEnd), /setRequestedOnboarding\(id\);/);
assert.doesNotMatch(settings.slice(launcherStart, launcherEnd), /\bclose\(\)/);

const manifest = fs.readFileSync('app/AndroidManifest.xml', 'utf8');
assert.match(manifest, /android:debuggable="false"/,
  'release APK must not expose debuggable application data');

const activity = fs.readFileSync('app/java/com/kokonaharness/android/akizuki/MainActivity.java', 'utf8');
assert.match(activity, /onPageFinished\(WebView popupView, String url\)[\s\S]{0,100}?finishAuthNavigation\(popupView, url\);/,
  'OAuth popup completion must wait until the terminal page has loaded');
assert.match(activity, /"\/dsh\/authorized"\.equals\(uri\.getPath\(\)\)/,
  'only the provider success terminal page may schedule popup closure');
assert.doesNotMatch(activity, /contains\("\/oauth\/callback"\)[\s\S]{0,400}?closeAuthWindow\(\)/,
  'receiving the callback must not destroy the window before token exchange completes');
const popupStart = activity.indexOf('public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture,');
const popupEnd = activity.indexOf('\n            }\n        });', popupStart);
const popup = activity.slice(popupStart, popupEnd);
assert.match(popup, /CookieManager\.getInstance\(\)/,
  'account popup must enable WebView cookie storage');
assert.match(popup, /setAcceptCookie\(true\)/,
  'account popup must accept first-party cookies');
assert.match(popup, /setAcceptThirdPartyCookies\(popup, true\)/,
  'account popup must accept provider cross-site cookies');
assert.match(popup, /onCloseWindow\(WebView window\)[\s\S]{0,120}?scheduleAuthClose\(\(WebView\) window\)/,
  'provider window.close must be deferred and checked against the final URL');
assert.match(activity, /if \(!isAuthSuccessUrl\(popup\.getUrl\(\)\)\) return;/,
  'loopback callback and nonterminal provider pages must ignore window.close');
assert.match(activity, /if \(popup == authWeb && isAuthSuccessUrl\(popup\.getUrl\(\)\)\)\s*\{\s*closeAuthWindow\(\);/,
  'deferred provider close must only close after the DSH success URL loads');
assert.match(popup, /shouldOverrideUrlLoading\(WebView popupView, String url\)[\s\S]{0,140}?cancelPendingAuthClose\(popupView\);[\s\S]{0,30}?return false;/,
  'a new callback navigation must cancel any pending close');
assert.match(activity, /"\/dsh\/authorized"\.equals\(uri\.getPath\(\)\)/,
  'the successful DSH terminal route must be recognized');

console.log('AUTH NAVIGATION OK: onboarding, OAuth callback, cookies, and popup lifecycle');