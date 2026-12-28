const { withAndroidManifest, withInfoPlist } = require("expo/config-plugins");
const { apiUrl } = require("../server.json");

/**
 * server.json'daki adres http:// ise telefonların şifresiz bağlantı engelini kaldırır.
 * Adres https:// olduğunda hiçbir izin eklenmez.
 */
module.exports = function withHttpServer(config) {
  if (!apiUrl.startsWith("http://")) return config;
  const host = new URL(apiUrl).hostname;
  config = withAndroidManifest(config, (c) => {
    c.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = "true";
    return c;
  });
  return withInfoPlist(config, (c) => {
    c.modResults.NSAppTransportSecurity = {
      ...c.modResults.NSAppTransportSecurity,
      // iOS, IP adresleri için alan adı istisnasını saymaz
      ...(/^[\d.]+$/.test(host)
        ? { NSAllowsArbitraryLoads: true }
        : { NSExceptionDomains: { [host]: { NSExceptionAllowsInsecureHTTPLoads: true } } }),
    };
    return c;
  });
};
