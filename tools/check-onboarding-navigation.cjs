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
assert.match(activity, /"\/dsh\/authorized"\.equals\(path\)/,
  'only the provider success terminal page may schedule popup closure');
assert.doesNotMatch(activity, /contains\("\/oauth\/callback"\)[\s\S]{0,400}?closeAuthWindow\(\)/,
  'receiving the callback must not destroy the window before token exchange completes');
assert.match(activity, /onCloseWindow\(WebView window\)[\s\S]{0,120}?closeAuthWindow\(\)/,
  'the provider failure page must be able to close its popup');

console.log('AUTH NAVIGATION OK: explicit onboarding stays visible and OAuth callback survives');
