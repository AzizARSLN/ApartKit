# Doruk Park mobil uygulaması

Kod `mobile/` klasöründe. Tek kod, iki telefon: iOS ve Android (Expo / React Native).
Sakin ve yönetici aynı uygulamaya girer, herkes kendi ekranlarını görür.

## Neler var

**Sakin**
- Dairem: ödenecek tutar, son ödeme günü, IBAN ve hazır havale açıklaması (dokununca kopyalanır)
- Hesap: aylara göre borçlar ve ödemeler
- Talepler: arıza veya istek bildirme, yönetimle yazışma, durum takibi
- Duyurular ve yayınlanan yönetim kararları
- Otopark: ayrılan yer, yeni yıl için araç talebi
- Çıkış ve hesap silme (App Store ve Google Play hesap silmeyi zorunlu tutar)

**Yönetici**
- Özet: ayın tahsilatı, açık borç, en yüksek borçlar
- Daireler: arama, borç durumu, telefonla arama, giriş kodu verme ve erişimi kapatma
- Talepler: durum değiştirme, sakine yanıt ya da yalnızca yönetimin gördüğü not
- Duyuru yayınlama
- Banka ödemeleri: eşleşenleri onaylama (Excel yükleme ve daire seçme paneldedir)

Uygulamada gecikme faizi gösterilmez, yalnızca ana borç görünür.

## Sakin nasıl girer

1. Yönetici, panelde Sakinler ekranından ya da uygulamada Daireler'den **Giriş kodu ver**'e basar.
2. Kodu sakine gönderir. Kod 7 gün geçerlidir ve bir kez kullanılır.
3. Sakin uygulamada **Kodum var**'a dokunur, telefonunu yazar, şifresini kendisi belirler.

Şifresini unutan sakine yeni kod verilir.

## Derleme

| Dosya | Ne yapar |
| --- | --- |
| `mobile/derle-android.bat` | Telefona kurulan APK (`mobile/cikti`) |
| `mobile/derle-android.bat magaza` | Google Play için AAB, sürüm numarasını artırır |
| `mobile/derle-ios.bat` | App Store / TestFlight için derler |
| `mobile/derle-ios.bat gonder` | Son derlemeyi TestFlight'a yollar |

**Android** bu bilgisayarda derlenir. Node.js, Java 17 ve Android SDK gerekir.
Windows'un dosya yolu sınırı yüzünden derleme `C:\dpk` klasöründe yapılır; klasör silinebilir, yeniden oluşur.
İlk derlemede `mobile/anahtar` klasöründe imza anahtarı oluşur. Bu klasörü yedekleyin, kimseyle paylaşmayın:
kaybolursa kurulu uygulamalar güncellenemez. Klasör GitHub'a ve sunucuya gitmez.

**iOS** Windows'ta derlenemez. Derleme Expo'nun Mac sunucularında yapılır; bunun için Expo hesabı ve ücretli
Apple Developer hesabı gerekir. Girişleri derleme sırasında siz yaparsınız.

## Sunucu adresi

`mobile/server.json` içindedir. Değiştirince uygulama yeniden derlenir.

## Mağazaya çıkmadan önce

- **Alan adı ve https.** Şu anki adres `http://`, yani şifreler ağda şifresiz gider. Apple ayrıca şifresiz bağlantıyı
  gerekçesiz kabul etmez. Alan adı alınıp `server.json` `https://` yapılınca şifresiz bağlantı izni kendiliğinden kalkar.
- **KVKK aydınlatma metni.** İki mağaza da yayında duran bir gizlilik sayfası adresi ister.
- **Google Play** için geliştirici hesabı.

## Sonraki adımlar

- Anlık bildirim (yeni borç, duyuru, talep yanıtı)
- Kartla ödeme (banka veya ödeme kuruluşu anlaşması gerekir)
