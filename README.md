# Mesture Giyim Rize

Mesture Giyim Rize web sitesi kaynakları. `public/` dizini GitHub Pages için statik ön yüzü; `worker/`, `drizzle/`, `content/` ve `scripts/` dizinleri mevcut API, yönetim paneli ve veri yapısını içerir.

## GitHub Pages

Pages belge kökü `public/` olarak ayarlanacaktır. Mevcut iletişim formu ve yönetim paneli `/api/*` uç noktalarına bağlıdır. Pages sunucu kodu çalıştırmadığından bu uç noktalar için ayrı bir Worker API'si gerekir; domain geçişi tamamlanmadan önce API aynı alan adına bağlanmalı ve CORS/oturum çerezleri uyarlanmalıdır.

## Kaynak

Kaynak, Mesture Giyim Rize Sites projesinin `e05f6ce` sürümünden alınmıştır. Mobil menüye “İletişim” bağlantısı eklendi ve etkin menü öğesinin arka plan vurgusu kaldırıldı.

## İçerik yönetimi

`/yonetim.html` yönetim ekranında ana sayfa başlığı ve görsel bandı, marka şeridi, mağaza iletişim bilgileri, koleksiyon kategorileri, ürün kataloğu, sayfalar/blog ve SEO başlıkları/açıklamaları yönetilir. Kategori listesi genişletilebilir; Ferace başlangıç kategorisi olarak eklendi. Sayfa oluşturucuda metin, görsel ve görsel+metin blokları eklenebilir, sıralanabilir ve menüde gösterilebilir.

Görsel yükleme, oturum açma ve içeriklerin kalıcı kaydı mevcut Worker API'si, D1 ve R2 bağlarıyla çalışır. GitHub Pages yalnızca statik dosyaları yayınlar; yönetim kaydı için Worker'ın aynı alan adına bağlanması gerekir. Mevcut `.github/workflows/pages.yml` Worker'ı dağıtmaz. Bu nedenle GitHub Pages tek başına kullanılıyorsa yönetim ekranı açılır ama içerik kaydetme API'si çalışmaz. Worker dağıtımı ve alan adı yönlendirmesi yapılmadan bunu canlı ve kalıcı panel olarak doğrulamak mümkün değildir.
