# Mobil uygulama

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

## Kim nasıl girer

**Bütün daireler için:** panelde Site > Giriş hesapları. Kodu olmayanlar seçili gelir, **kod ver** deyince herkes için
tek kullanımlık kod hazırlanır. Kâğıtları yazdırıp dairelere dağıtın. Kodlar 30 gün geçerlidir.

**Tek sakin için:** Sakinler ekranından ya da uygulamada Daireler'den **Giriş kodu ver**. Kod 7 gün geçerlidir.

Sakin uygulamada **Kodum var**'a dokunur, telefonunu yazar, şifresini kendisi belirler. Şifresini unutana yeni kod verilir.

Yetki elle verilmez, kayıttan gelir ve her oturum yenilemesinde güncellenir:

| Kayıt | Gördüğü |
| --- | --- |
| Kat maliki ya da kiracı | Yalnızca kendi dairesi |
| Yönetim görevi: Yönetici | Kendi dairesi ve bütün yönetim ekranları |
| Yönetim görevi: Yönetici Yardımcısı | Kendi dairesi, kayıtlar, talepler ve duyurular |
| Daireden ayrılan | Hiçbir şey |

Muhasebe, denetçi, görevli gibi sakin olmayanlar Giriş hesapları > Yönetim ekibi'nden açılır.

## Başka siteler

Bir sunucu ve bir uygulama birden çok siteye hizmet eder. Uygulama, girişten sonra kişinin kendi sitesini gösterir.
Aynı telefonla iki sitede hesabı olan kişiye hangi siteye gireceği sorulur.

1. Bir kez, sunucuda sistem sahibini belirleyin:
   `docker compose exec api node dist/db/platform-owner.js yonetici@ornek.com`
2. Panelden çıkıp girin. Ayarlar > Siteler'den **Yeni site** deyin; yöneticisi için giriş kodu çıkar.
3. Yeni yönetici panelde **Kodum var** ile şifresini belirler, dairelerini ve sakinlerini ekler.

Sitelerin verileri birbirinden ayrıdır. Panelde birden çok site varsa `/login?site=KOD` adresi o sitenin adını gösterir.

Telefonda görünen ad ve paket kimliği `mobile/app.json` içindedir. Mağazaya çıktıktan sonra paket kimliği
değişmez; uygulama başka sitelere de verilecekse mağazaya çıkmadan önce ortak bir ad seçin.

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
