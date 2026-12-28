// Expo config plugin: when Android closed the app but its task is still in Recents, a link (a widget
// tap) recreates MainActivity with its OLD intent and delivers the new one before React Native is ready,
// which drops it. Keeping the new intent on the activity makes Linking.getInitialURL() return it.
// See docs/metas.md → "Etapa 3".
const { withMainActivity } = require('expo/config-plugins');

module.exports = function withNewIntent(config) {
  return withMainActivity(config, (cfg) => {
    const marker = '// kova:new-intent';
    let s = cfg.modResults.contents;
    if (s.includes(marker)) return cfg;
    if (/fun onNewIntent\(/.test(s)) throw new Error('withNewIntent: MainActivity already overrides onNewIntent');
    const next = s.replace(/(class MainActivity\s*:\s*ReactActivity\(\)\s*\{\n)/, `$1  ${marker}
  override fun onNewIntent(intent: android.content.Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }

`);
    if (next === s) throw new Error('withNewIntent: MainActivity class not found');
    cfg.modResults.contents = next;
    return cfg;
  });
};
