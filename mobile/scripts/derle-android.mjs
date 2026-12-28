// Android derlemesi. derle-android.bat bunu çağırır.
//   (boş)   → telefona doğrudan kurulan APK
//   magaza  → Google Play'e yüklenen AAB, sürüm numarasını bir artırır
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const store = process.argv[2] === "magaza";

function stop(message) {
  console.error(`\nHATA: ${message}\n`);
  process.exit(1);
}

function run(title, command, args, options = {}) {
  console.log(`\n== ${title}`);
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env, ...options });
  if (result.status !== 0) stop(`"${title}" adımı tamamlanamadı. Yukarıdaki son satırlara bakın.`);
}

function findJava() {
  const parents = ["C:/Program Files/Eclipse Adoptium", "C:/Program Files/Java", "C:/Program Files/Microsoft"];
  const candidates = parents
    .filter(existsSync)
    .flatMap((parent) => readdirSync(parent).map((name) => join(parent, name)));
  candidates.push("C:/Program Files/Android/Android Studio/jbr", process.env.JAVA_HOME ?? "");
  const homes = candidates.filter((home) => home && existsSync(join(home, "bin/javac.exe")));
  const version = (home) => {
    try {
      return Number(/JAVA_VERSION="(\d+)/.exec(readFileSync(join(home, "release"), "utf8"))?.[1]);
    } catch {
      return 0;
    }
  };
  return homes.find((home) => version(home) === 17) ?? homes.find((home) => version(home) === 21);
}

const java = findJava();
if (!java) stop("Java 17 bulunamadı. adoptium.net adresinden Temurin 17 (JDK) kurun.");
const sdk = [process.env.ANDROID_HOME, join(process.env.LOCALAPPDATA ?? "", "Android/Sdk")].find(
  (path) => path && existsSync(join(path, "platform-tools")),
);
if (!sdk) stop("Android SDK bulunamadı. Android Studio'yu kurup bir kez açın.");

const env = {
  ...process.env,
  JAVA_HOME: resolve(java),
  ANDROID_HOME: resolve(sdk),
  CI: "1",
  NODE_ENV: "production",
  EXPO_NO_TELEMETRY: "1",
};
const expo = join(root, "node_modules/expo/bin/cli");

if (!existsSync(expo)) run("Paketler kuruluyor", "npm ci", [], { shell: true });

// İmza anahtarı: uygulamanın kimliğidir. Kaybolursa kurulu uygulamalar güncellenemez.
const keyDir = resolve(process.env.DORUKPARK_ANAHTAR ?? join(root, "anahtar"));
const keyFile = join(keyDir, "dorukpark.keystore");
const secretFile = join(keyDir, "sifre.txt");
if (!existsSync(keyFile)) {
  mkdirSync(keyDir, { recursive: true });
  const password = randomBytes(24).toString("hex");
  writeFileSync(secretFile, password);
  run(
    "İmza anahtarı oluşturuluyor (yalnızca ilk seferde)",
    join(java, "bin/keytool.exe"),
    [
      "-genkeypair", "-keystore", keyFile, "-alias", "dorukpark", "-storetype", "PKCS12",
      "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
      "-storepass:file", secretFile, "-dname", "CN=Doruk Park Sitesi, C=TR",
    ],
  );
  console.log(`\nÖNEMLİ: ${keyDir} klasörünü güvenli bir yere yedekleyin.`);
}
const password = readFileSync(secretFile, "utf8").trim();

const configFile = join(root, "app.json");
const config = JSON.parse(readFileSync(configFile, "utf8"));
if (store) {
  config.expo.android.versionCode += 1;
  writeFileSync(configFile, JSON.stringify(config, null, 2) + "\n");
}

// Windows'ta derleyici 260 karakterden uzun yolları açamaz. Proje kısa yollu bir klasörde derlenir.
// Klasör kalıcıdır: sonraki derlemeler hızlanır. Silinirse yeniden oluşur.
const work = resolve(process.env.DORUKPARK_DERLEME ?? join(process.env.SystemDrive ?? "C:", "/dpk"));
const marker = join(work, ".dorukpark-derleme");
if (existsSync(work) && !existsSync(marker)) stop(`${work} klasörü başka bir işe ait görünüyor. DORUKPARK_DERLEME ile başka kısa bir yol verin.`);
mkdirSync(work, { recursive: true });
writeFileSync(marker, "");
console.log(`\n== Proje ${work} klasörüne kopyalanıyor`);
const copy = spawnSync(
  "robocopy",
  [
    root, work, "/MIR", "/MT:16", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/R:1", "/W:1",
    // İmza anahtarı ve eski çıktılar kopyalanmaz; paketlerin derleme önbelleği korunur
    "/XD", join(root, "android"), join(root, "ios"), join(root, ".expo"), join(root, "cikti"), join(root, "anahtar"),
    join(work, "android"), ".cxx",
    "/XF", marker,
  ],
  { stdio: "inherit" },
);
// robocopy'de 8'den küçük kodlar başarıdır
if (copy.status === null || copy.status >= 8) stop("Proje kopyalanamadı. Diskte yer olduğunu kontrol edin.");

run("Android projesi hazırlanıyor", process.execPath, [join(work, "node_modules/expo/bin/cli"), "prebuild", "-p", "android", "--no-install", "--clean"], { cwd: work });

const task = store ? "bundleRelease" : "assembleRelease";
run("Derleniyor (ilk seferde 10 dakikadan uzun sürebilir)", `.\\gradlew.bat app:${task} --console=plain -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Pexpo.android.cmakeObjectPathMax=240`, [], {
  shell: true,
  cwd: join(work, "android"),
  env: {
    ...env,
    "ORG_GRADLE_PROJECT_android.injected.signing.store.file": keyFile,
    "ORG_GRADLE_PROJECT_android.injected.signing.store.password": password,
    "ORG_GRADLE_PROJECT_android.injected.signing.key.alias": "dorukpark",
    "ORG_GRADLE_PROJECT_android.injected.signing.key.password": password,
  },
});

const output = join(
  work,
  "android/app/build/outputs",
  store ? "bundle/release/app-release.aab" : "apk/release/app-release.apk",
);
const target = join(root, "cikti", `${config.expo.name.replaceAll(" ", "")}-${config.expo.version}${store ? `-${config.expo.android.versionCode}.aab` : ".apk"}`);
mkdirSync(dirname(target), { recursive: true });
copyFileSync(output, target);
console.log(`\nHazır: ${target}`);
