# Mesture Giyim Rize

Mesture Giyim Rize web sitesi kaynakları. `public/` dizini GitHub Pages için statik ön yüzü; `worker/`, `drizzle/`, `content/` ve `scripts/` dizinleri mevcut API, yönetim paneli ve veri yapısını içerir.

## GitHub Pages

Pages belge kökü `public/` olarak ayarlanacaktır. Mevcut iletişim formu ve yönetim paneli `/api/*` uç noktalarına bağlıdır. Pages sunucu kodu çalıştırmadığından bu uç noktalar için ayrı bir Worker API'si gerekir; domain geçişi tamamlanmadan önce API aynı alan adına bağlanmalı ve CORS/oturum çerezleri uyarlanmalıdır.

## Kaynak

Kaynak, Mesture Giyim Rize Sites projesinin `e05f6ce` sürümünden alınmıştır. Mobil menüye “İletişim” bağlantısı eklendi ve etkin menü öğesinin arka plan vurgusu kaldırıldı.
