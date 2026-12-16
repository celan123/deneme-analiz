-- Siirt ortaokulları ve MEB kurum kodları (2026-12-17)
--
-- Kaynak: kullanıcının paylaştığı "Siirt okul kurum kodları" tablosu (544
-- kurum; resmî olmayan 2021 listesi + Siirt İl MEM 2023 yönetici münhal
-- listesi). Platform 5–8. sınıf için olduğundan yalnızca "Ortaokul" satırları
-- (138 kurum) eklenir. Kapanmış okul listede kalmış, 2023 sonrası açılan okul
-- eksik olabilir; öğretmen listede olmayan okulu elle girebilir.
--
-- 1) Kodsuz açılmış iki okulumuzun kodu: Kurtalan Atatürk Ortaokulu 713080,
--    Kurtalan Selahaddin Eyyubi İmam Hatip Ortaokulu 758843.
-- 2) Diğer ortaokullar eklenir; kodu zaten kayıtlı olan atlanır.
--
-- Çalıştırma: 2026-12-17_kurumlar.sql'den sonra bir kez.
-- Geri alma: en altta.

begin;

update public.schools set kurum_kodu = '713080'
where kurum_kodu is null and tur = 'OKUL' and il = 'Siirt' and ilce = 'Kurtalan'
  and ad = 'Atatürk Ortaokulu';

update public.schools set kurum_kodu = '758843'
where kurum_kodu is null and tur = 'OKUL' and il = 'Siirt' and ilce = 'Kurtalan'
  and ad = 'Selahaddin Eyyubi İmam Hatip Ortaokulu';

insert into public.schools (tur, kurum_kodu, ad, il, ilce)
select 'OKUL', v.kod, v.ad, 'Siirt', v.ilce
from (values
  -- Merkez
  ('705113', '14 Eylül Ortaokulu', 'Merkez'),
  ('762276', '15 Temmuz Demokrasi Şehitleri Ortaokulu', 'Merkez'),
  ('705330', '18 Mart Ortaokulu', 'Merkez'),
  ('705349', '75.Yıl Ortaokulu', 'Merkez'),
  ('705325', '80.Yıl Ortaokulu', 'Merkez'),
  ('769610', 'Adnan Menderes Ortaokulu', 'Merkez'),
  ('705346', 'Alparslan Ortaokulu', 'Merkez'),
  ('705268', 'Doluharman Şehit Ahmet Ekin Ortaokulu', 'Merkez'),
  ('760816', 'Ebul Vefa İmam Hatip Ortaokulu', 'Merkez'),
  ('705258', 'Ekmekçiler Ortaokulu', 'Merkez'),
  ('705253', 'Fatih Ortaokulu', 'Merkez'),
  ('705215', 'Fevzi Çakmak Ortaokulu', 'Merkez'),
  ('705344', 'Gazi Ortaokulu', 'Merkez'),
  ('705203', 'Gökçebağ Ortaokulu', 'Merkez'),
  ('705194', 'Halide Kutlualp Ortaokulu', 'Merkez'),
  ('704959', 'Hilmi Yavuz Ortaokulu', 'Merkez'),
  ('705164', 'Hürriyet Ortaokulu', 'Merkez'),
  ('758884', 'İbrahim Hakkı İmam Hatip Ortaokulu', 'Merkez'),
  ('701907', 'Kazım Karabekir Ortaokulu', 'Merkez'),
  ('701914', 'Mehmet Akif Ersoy Ortaokulu', 'Merkez'),
  ('765929', 'Merkez Borsa İstanbul Ortaokulu', 'Merkez'),
  ('705122', 'Meydandere Şehit Selahattin Eşin Ortaokulu', 'Merkez'),
  ('762277', 'Milli İrade İmam Hatip Ortaokulu', 'Merkez'),
  ('752650', 'Molla Halil İmam Hatip Ortaokulu', 'Merkez'),
  ('765438', 'Necip Fazıl Kısakürek Ortaokulu', 'Merkez'),
  ('705103', 'Orgeneral Salih Omurtak Ortaokulu', 'Merkez'),
  ('705315', 'Osman Demir Ortaokulu', 'Merkez'),
  ('705093', 'Sağırsu Şehit Mehmet Sıddık Artun Ortaokulu', 'Merkez'),
  ('767290', 'Said Nursi Ortaokulu', 'Merkez'),
  ('705086', 'Sancaklar Ortaokulu', 'Merkez'),
  ('762040', 'Selahaddin Eyyubi Ortaokulu', 'Merkez'),
  ('714557', 'Siirt İmam Hatip Ortaokulu', 'Merkez'),
  ('747305', 'Siirt Türk Telekom Özel Eğitim Ortaokulu', 'Merkez'),
  ('705075', 'Şehit Davut İlbaş Ortaokulu', 'Merkez'),
  ('705058', 'Şehit Er Naci Varola Ortaokulu', 'Merkez'),
  ('705037', 'Şehit Orgeneral Eşref Bitlis Ortaokulu', 'Merkez'),
  ('705030', 'Şehit Öğretmen İsmail Çelik Ortaokulu', 'Merkez'),
  ('705004', 'Şehit Öğretmen Mehmet Kapusuz Ortaokulu', 'Merkez'),
  ('704996', 'Şehit Polis Hayrettin Şişman Ortaokulu', 'Merkez'),
  ('763011', 'TOKİ Osman Gazi Ortaokulu', 'Merkez'),
  -- Baykan
  ('713116', '30 Ağustos Zafer Ortaokulu', 'Baykan'),
  ('713096', 'Arınç Ortaokulu', 'Baykan'),
  ('714563', 'Baykan İmam Hatip Ortaokulu', 'Baykan'),
  ('747711', 'Baykan Yatılı Bölge Ortaokulu', 'Baykan'),
  ('713103', 'Cumhuriyet Ortaokulu', 'Baykan'),
  ('713188', 'Çamtaşı Ortaokulu', 'Baykan'),
  ('713178', 'Gazi Mustafa Kemal Ortaokulu', 'Baykan'),
  ('713169', 'Günbuldu Ortaokulu', 'Baykan'),
  ('713145', 'Gündoğdu Ortaokulu', 'Baykan'),
  ('763249', 'İstiklal Ortaokulu', 'Baykan'),
  ('713099', 'Karakaya Ortaokulu', 'Baykan'),
  ('713092', 'Ormanpınar Ortaokulu', 'Baykan'),
  ('713144', 'Sarısalkım Ortaokulu', 'Baykan'),
  ('713138', 'Ulaştı Ortaokulu', 'Baykan'),
  ('749535', 'Veysel Karani İmam Hatip Ortaokulu', 'Baykan'),
  ('749442', 'Veysel Karani Ortaokulu', 'Baykan'),
  ('713133', 'Yarımca Şehit Jandarma Er Cihan Gülmez Ortaokulu', 'Baykan'),
  ('713090', 'Yukarı Tütenocak Ortaokulu', 'Baykan'),
  -- Eruh
  ('701955', '75.Yıl Milli Eğitim Vakfı Ortaokulu', 'Eruh'),
  ('713140', 'Bağgöze Ortaokulu', 'Eruh'),
  ('751686', 'Çizmeli Ortaokulu', 'Eruh'),
  ('713127', 'Dikboğaz Ortaokulu', 'Eruh'),
  ('747531', 'Eruh Borsa İstanbul Yatılı Bölge Ortaokulu', 'Eruh'),
  ('760437', 'Eruh İmam Hatip Ortaokulu', 'Eruh'),
  ('713121', 'Kekliktepe Ortaokulu', 'Eruh'),
  ('713134', 'Mehmet Akif Ersoy Ortaokulu', 'Eruh'),
  ('759428', 'Okçular Ortaokulu', 'Eruh'),
  ('713107', 'Şehit Piyade Er Lokman Tınazoğlu Ortaokulu', 'Eruh'),
  -- Kurtalan
  ('745907', 'Aksöğüt Ortaokulu', 'Kurtalan'),
  ('713083', 'Albayrak Ortaokulu', 'Kurtalan'),
  ('713080', 'Atatürk Ortaokulu', 'Kurtalan'),
  ('745911', 'Bağlıca Ortaokulu', 'Kurtalan'),
  ('745913', 'Beykent Ortaokulu', 'Kurtalan'),
  ('745914', 'Bozhöyük 80.Yıl Ortaokulu', 'Kurtalan'),
  ('713078', 'Bölüktepe Ortaokulu', 'Kurtalan'),
  ('713075', 'Cumhuriyet Ortaokulu', 'Kurtalan'),
  ('766724', 'Çayırlı Ortaokulu', 'Kurtalan'),
  ('713073', 'Ertuğrul Gazi Ortaokulu', 'Kurtalan'),
  ('713071', 'Fatih Ortaokulu', 'Kurtalan'),
  ('745916', 'Gökdoğan Ortaokulu', 'Kurtalan'),
  ('747759', 'Gözpınar İMKB Yatılı Bölge Ortaokulu', 'Kurtalan'),
  ('713069', 'Gözpınar Ortaokulu', 'Kurtalan'),
  ('745918', 'Konakpınar 23 Nisan Ortaokulu', 'Kurtalan'),
  ('713067', 'Kurtalan Borsa İstanbul Mehmet Akif Ersoy Ortaokulu', 'Kurtalan'),
  ('761995', 'Kurtalan İmam Hatip Ortaokulu', 'Kurtalan'),
  ('758843', 'Selahaddin Eyyubi İmam Hatip Ortaokulu', 'Kurtalan'),
  ('705352', 'Sümer Ortaokulu', 'Kurtalan'),
  ('745919', 'Şenköy Ortaokulu', 'Kurtalan'),
  ('745920', 'Tosunbağı Ortaokulu', 'Kurtalan'),
  ('745923', 'Tulumtaş Milli Egemenlik Ortaokulu', 'Kurtalan'),
  ('745924', 'Uluköy Ortaokulu', 'Kurtalan'),
  ('701284', 'Vakıfbank Nizamettin Sevgili Ortaokulu', 'Kurtalan'),
  ('762491', 'Yeni Mahalle Ortaokulu', 'Kurtalan'),
  ('713065', 'Yenidoğan Ortaokulu', 'Kurtalan'),
  ('745927', 'Yeşilkonak Ortaokulu', 'Kurtalan'),
  -- Pervari
  ('758252', 'Ayvalıbağ Ortaokulu', 'Pervari'),
  ('713034', 'Beğendik Ortaokulu', 'Pervari'),
  ('713028', 'Belenoluk Ortaokulu', 'Pervari'),
  ('713025', 'Çavuşlu Ortaokulu', 'Pervari'),
  ('760148', 'Çobanören Ortaokulu', 'Pervari'),
  ('713022', 'Dolusalkım Ortaokulu', 'Pervari'),
  ('713020', 'Düğüncüler Ortaokulu', 'Pervari'),
  ('713018', 'Ekindüzü Ortaokulu', 'Pervari'),
  ('713016', 'Gökbudak Ortaokulu', 'Pervari'),
  ('713013', 'Göl 85.Yıl Ortaokulu', 'Pervari'),
  ('713011', 'Güleçler Ortaokulu', 'Pervari'),
  ('713009', 'Karasungur Ortaokulu', 'Pervari'),
  ('766680', 'Keskin Ortaokulu', 'Pervari'),
  ('713005', 'Ormandalı Ortaokulu', 'Pervari'),
  ('760149', 'Palamutlu Ortaokulu', 'Pervari'),
  ('709860', 'Pervari Fatih Ortaokulu', 'Pervari'),
  ('768447', 'Pervari Köprüçay Ortaokulu', 'Pervari'),
  ('712991', 'Pervari Mevlana Ortaokulu', 'Pervari'),
  ('713002', 'Şehit Polis Cuma Ali Hakan Ortaokulu', 'Pervari'),
  ('709854', 'Şehit Üsteğmen Korhan Zağralı Ortaokulu', 'Pervari'),
  ('713000', 'Taşdibek Ortaokulu', 'Pervari'),
  ('712998', 'Tuzcular Ortaokulu', 'Pervari'),
  ('766695', 'Yapraktepe Güzelbağ Ortaokulu', 'Pervari'),
  ('712995', 'Yeniaydın Ortaokulu', 'Pervari'),
  ('712993', 'Yukarıbalcılar Ortaokulu', 'Pervari'),
  -- Şirvan
  ('713062', '80.Yıl Cumhuriyet Ortaokulu', 'Şirvan'),
  ('713038', 'Cevizlik Ortaokulu', 'Şirvan'),
  ('713060', 'Elmadalı Ortaokulu', 'Şirvan'),
  ('713058', 'İncekaya Ortaokulu', 'Şirvan'),
  ('713050', 'Özpınar Ortaokulu', 'Şirvan'),
  ('713259', 'Park Ortaokulu', 'Şirvan'),
  ('713044', 'Şehit Jandarma Astsubay Hacı İbrahim Yılmaz Ortaokulu', 'Şirvan'),
  ('887566', 'Şehit Jandarma Kıdemli Üsteğmen Kamil Baltacı Ortaokulu', 'Şirvan'),
  ('713031', 'Şehit Münevver Sarıgül Ortaokulu', 'Şirvan'),
  ('713056', 'Şehit Piyade Teğmen Ömer Bağra Ortaokulu', 'Şirvan'),
  ('763012', 'Şehit Uzman Jandarma Hakan Aktürk Ortaokulu', 'Şirvan'),
  ('708619', 'Şehit Yüzbaşı Hakkı Akyüz Ortaokulu', 'Şirvan'),
  ('713054', 'Şirvan Ormanbağı Şehit Hayrettin Dindar Ortaokulu', 'Şirvan'),
  ('713046', 'Şirvan Pirinçli Şehit Faik Yüce Ortaokulu', 'Şirvan'),
  ('713042', 'Yağcılar Ortaokulu', 'Şirvan'),
  -- Tillo
  ('754648', 'Akyayla Ortaokulu', 'Tillo'),
  ('754650', 'İkizbağlar Ortaokulu', 'Tillo'),
  ('761996', 'İsmail Fakirullah İmam Hatip Ortaokulu', 'Tillo')
) as v(kod, ad, ilce)
on conflict (kurum_kodu) do nothing;

-- Denetim
select ilce, count(*) okul from public.schools
where il = 'Siirt' and tur = 'OKUL' and kurum_kodu is not null
group by ilce order by ilce;

commit;

-- Geri alma (öğretmeni ve sınıfı olmayan eklenmiş okullar):
-- delete from public.schools s
-- where s.il = 'Siirt' and s.tur = 'OKUL' and s.created_by is null
--   and not exists (select 1 from public.teacher_schools ts where ts.school_id = s.id)
--   and not exists (select 1 from public.classrooms c where c.school_id = s.id);
-- update public.schools set kurum_kodu = null where kurum_kodu in ('713080', '758843');
