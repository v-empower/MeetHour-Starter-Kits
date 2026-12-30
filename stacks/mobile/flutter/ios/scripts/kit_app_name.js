// The app's name on the phone: kit.config.json appName, else the "My brand" name, else the theme's name from
// kit/catalog.json (both written by the kit generator). Same rule as android/app/build.gradle.kts.
//   osascript -l JavaScript kit_app_name.js <mobile folder>
function run(argv) {
  ObjC.import('Foundation');
  const read = (path) => {
    const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
    if (text.isNil()) return null;
    try { return JSON.parse(text.js); } catch (e) { return null; }
  };
  const root = argv[0] || '.';
  const kit = read(root + '/kit.config.json') || {};
  const catalog = read(root + '/kit/catalog.json') || {};
  const key = kit.theme || 'clinic';
  const theme = (catalog.themes || []).find((t) => t.key === key);
  const brand = key === 'my-brand' && kit.brand && String(kit.brand.name || '').trim();
  const name = String(kit.appName || '').trim() || brand || (theme && theme.name) || 'Meet Hour Kit';
  return name.slice(0, 30);
}
