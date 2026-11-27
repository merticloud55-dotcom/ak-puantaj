# Firebase kurulumu (bir kerelik, yaklaşık 10 dakika)

AK Puantaj verileri Google'ın **Firebase** servisinde saklanır. Küçük ve orta ölçekli bir firma için **ücretsiz** kotada kalır (kredi kartı gerekmez).

Bilgisayardan yapmanız önerilir: https://console.firebase.google.com

## 1. Proje oluşturun
1. Google hesabınızla girin ve **"Proje oluştur"** (Create a project) deyin.
2. Proje adı: `ak-puantaj` (başka bir ad da olabilir).
3. Google Analytics sorulursa **kapalı** bırakabilirsiniz. Oluştur deyin.

## 2. Telefon + şifre girişini açın
1. Soldaki menüden **Build → Authentication → Get started**.
2. **Sign-in method** sekmesinde **Email/Password** seçin, **Enable** yapıp kaydedin.
   (Uygulama telefon numarasını arka planda e-posta gibi kullanır. Kullanıcılar e-posta görmez, SMS ücreti de yoktur.)

## 3. Veritabanını oluşturun
1. Soldaki menüden **Build → Firestore Database → Create database**.
2. Konum olarak **europe-west3 (Frankfurt)** veya **eur3 (Europe)** seçin. Bu daha sonra değiştirilemez.
3. **Production mode** seçip oluşturun.
4. Üstteki **Rules** (Kurallar) sekmesine gelin. Oradaki metnin tamamını silin ve bu depodaki [`firebase/firestore.rules`](firebase/firestore.rules) dosyasının içeriğini yapıştırıp **Publish** deyin.
   Bu kurallar, çalışanların başkasının maaşını görememesini ve şeflerin sadece kendi şantiyelerine yazabilmesini sağlar.

## 4. Uygulama bilgilerini alın
1. Sol üstteki ⚙ (dişli) → **Project settings**.
2. Aşağıda **"Your apps"** bölümünde **`</>` (Web)** simgesine tıklayın.
3. Takma ad olarak `ak-puantaj-app` yazın. "Firebase Hosting" kutusunu işaretlemeyin. **Register app** deyin.
4. Size şuna benzer bir kod gösterilir:
   ```js
   const firebaseConfig = {
     apiKey: "AIza....",
     authDomain: "ak-puantaj-xxxx.firebaseapp.com",
     projectId: "ak-puantaj-xxxx",
     storageBucket: "ak-puantaj-xxxx.firebasestorage.app",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abcdef"
   };
   ```
5. **Bu bilgileri bana (Claude'a) gönderin.** Ben `app/src/assets/config.js` dosyasına ekleyip APK'yı yeniden derlerim.
   Bu bilgiler gizli şifre değildir, uygulamanın hangi projeye bağlanacağını söyler. Güvenliği 3. adımdaki kurallar sağlar.

## 5. İlk kullanım
1. Yönetici uygulamayı açar ve **"Yeni firma oluştur"** der: firma adı, ad soyad, telefon ve şifre girer.
2. **Ayarlar → Kullanıcılar** ekranındaki 6 haneli **firma kodunu** WhatsApp ile şef ve çalışanlara gönderir.
3. Şef ve çalışanlar uygulamayı kurar, **"Firmaya katıl"** deyip kodu, telefonlarını ve bir şifre girer.
4. Yönetici gelen istekleri onaylar:
   - **Şantiye şefi:** hangi şantiyelerden sorumlu olduğunu seçer.
   - **Çalışan:** hangi personel kaydına ait olduğunu seçer (telefon numarası aynıysa otomatik seçilir).

## Ücretsiz kota (Spark planı)
- Günde 50.000 okuma ve 20.000 yazma, 1 GB depolama, ayda 50.000 aktif kullanıcı.
- 50 personel ve 10 aktif kullanıcılı bir firma bu sınırın çok altında kalır.
- Sınır aşılırsa o günlük işlemler durur, ücret çıkmaz. Ücretli plana (Blaze) siz geçmedikçe kart çekilmez.
