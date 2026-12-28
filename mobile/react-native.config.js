// expo-router bu paketleri isteğe bağlı olarak getirir, uygulama kullanmaz.
// Yerel derlemeye girerlerse Windows'un dosya yolu sınırına takılıyorlar.
// Birini kullanmaya başlarsanız buradan çıkarın.
const unused = ["react-native-worklets", "react-native-reanimated", "react-native-gesture-handler"];

module.exports = {
  dependencies: Object.fromEntries(unused.map((name) => [name, { platforms: { android: null, ios: null } }])),
};
