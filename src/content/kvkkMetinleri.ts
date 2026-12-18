/**
 * Kayıt ekranındaki KVKK metinleri.
 *
 * Kural (KVKK Kurulu ilke kararı, 18.02.2026 / 2026/347): aydınlatma metni ile
 * açık rıza metni ayrı başlıkta ve ayrı beyanla sunulur; aydınlatma için
 * yalnızca "okudum, bilgi edindim" denir, onay istenmez.
 *
 * Metnin anlamı değişirse `surum` de değişmeli: hangi sürümün onaylandığı
 * kvkk_onaylari tablosuna yazılır.
 */
import type { UserRole } from '../types/auth';

/** `adres` boşsa metinde yazılmaz. */
export const VERI_SORUMLUSU = {
  ad: 'armalig.com',
  adres: '',
  eposta: 'armalig.iletisim@gmail.com',
};

const ILETISIM = [
  VERI_SORUMLUSU.adres && `Adres: ${VERI_SORUMLUSU.adres}.`,
  `E-posta: ${VERI_SORUMLUSU.eposta}`,
]
  .filter(Boolean)
  .join(' ');

export type KvkkBelgeId =
  | 'ogrenci_aydinlatma'
  | 'veli_riza_veri'
  | 'veli_riza_yurtdisi'
  | 'ogretmen_aydinlatma'
  | 'ogretmen_riza_yurtdisi'
  | 'ogretmen_gizlilik';

export interface KvkkBelge {
  id: KvkkBelgeId;
  surum: string;
  baslik: string;
  /** Onay kutusunun yanında yazan cümle */
  beyan: string;
  bolumler: { baslik: string; satirlar: string[] }[];
}

/**
 * 2026-12-17: iletişim e-postası ve veri sorumlusu adı değişti; sınıf
 * öğretmeninin öğrenci adını, e-postasını düzeltip şifre verebilmesi eklendi.
 * 2026-12-18: sınav oturumu sunucuya taşındı; öğretmen yoklamada öğrencinin
 * sınava giriş, başlama ve teslim saatini, sınav sırasında bağlı olup
 * olmadığını ve kaç soruyu cevapladığını görür.
 */
const SURUM = '2026-12-18';

const BASVURU = `Haklarını kullanmak için ${VERI_SORUMLUSU.eposta} adresine yazabilirsin. Başvurun en geç 30 gün içinde yanıtlanır.`;

const YURT_DISI_RISKI = [
  'Hesap bilgileri ve sınav kayıtları, Supabase adlı hizmetin İrlanda’daki sunucularında saklanır. Site, merkezi ABD’de olan Vercel üzerinden yayınlanır; Vercel siteye bağlanan cihazın IP adresini işler.',
  'Muhtemel riskler: Kişisel Verileri Koruma Kurulunun bu ülkeler için yeterli koruma kararı bulunmayabilir. Verilere o ülkenin hukuku da uygulanabilir ve Türkiye’deki başvuru yolları orada aynı biçimde işlemeyebilir.',
];

const ogrenciAydinlatma: KvkkBelge = {
  id: 'ogrenci_aydinlatma',
  surum: SURUM,
  baslik: 'Öğrenci ve Veli Aydınlatma Metni',
  beyan: 'Öğrenci ve Veli Aydınlatma Metni’ni velimle birlikte okuduk, bilgi edindik.',
  bolumler: [
    {
      baslik: 'Bilgilerinden kim sorumlu?',
      satirlar: [
        `ARMA LİG’deki bilgilerinden ${VERI_SORUMLUSU.ad} sorumludur (veri sorumlusu). ${ILETISIM}`,
      ],
    },
    {
      baslik: 'Hangi bilgileri, neden alıyoruz?',
      satirlar: [
        'Ad soyad, e-posta, sınıf düzeyi ve yazarsan okul adı: hesabını açmak ve seni tanımak için.',
        'Katıldığın sınıf; sınava giriş, başlama ve teslim saatin; sınav sırasında ekranının bağlı olup olmadığı ve kaç soruyu cevapladığın: öğretmeninin yoklama alabilmesi ve süreni doğru tutabilmek için.',
        'Cevapların, her soruda geçirdiğin süre, cevabını kaç kez değiştirdiğin, netin ve sıran: sonucunu ve hangi konuda desteğe ihtiyacın olduğunu göstermek için.',
        'Velinin adı soyadı ve onay zamanı: veli onayını belgelemek için.',
        'IP adresi ve oturum kayıtları: hesabını ve siteyi güvende tutmak için.',
      ],
    },
    {
      baslik: 'Hangi hukuki sebebe dayanıyoruz?',
      satirlar: [
        'Öğrencinin hesap, sınıf ve sınav bilgileri: velinin açık rızası (KVKK m. 5/1).',
        'Veli onayının kaydı: bir hakkın korunması için zorunlu olması (KVKK m. 5/2-e).',
        'IP ve oturum kayıtları: sitenin güvenliğine ilişkin meşru menfaat (KVKK m. 5/2-f).',
        'Bilgileri kayıt formundan ve sınav ekranından, elektronik yolla alırız.',
      ],
    },
    {
      baslik: 'Bilgilerini kimler görür?',
      satirlar: [
        'Uygulamadaki öğretmenler ve platform yöneticisi, sınav sonuçlarını ve sınıf bilgilerini eğitim amacıyla görür.',
        'Katıldığın sınıfın öğretmeni adını soyadını ve e-postanı görür. Yanlış yazılmışsa düzeltebilir; şifreni unutursan sana yeni şifre verebilir.',
        'Sınav bitince, aynı sınava katılan öğrenciler sıralamada adını kısaltılmış olarak (örneğin “Ali Y.”), sınıfını ve sonucunu görebilir; cevapların da bu listeyle birlikte cihazlarına iletilir.',
        'Veriler İrlanda’da, Supabase sunucularında saklanır; site Vercel (ABD) üzerinden yayınlanır. Bu iki şirkete yalnızca hizmetin çalışması için aktarılır.',
        'Bilgilerini satmayız, reklam için kullanmayız.',
      ],
    },
    {
      baslik: 'Ne kadar saklıyoruz?',
      satirlar: [
        'Hesabın açık olduğu sürece saklarız. Sen ya da velin silinmesini istediğinde hesabını ve sınav kayıtlarını en geç 30 gün içinde sileriz.',
        'Cihazında oturum bilgin ve yarım kalan sınavının cevapları tutulur; sınavın yarıda kalırsa kaybolmasın diye.',
      ],
    },
    {
      baslik: 'Hakların',
      satirlar: [
        `Sen ve velin, KVKK’nın 11. maddesindeki haklarınızı kullanabilirsiniz; örneğin bilgilerini görmeyi, düzeltilmesini ya da silinmesini isteyebilirsiniz. ${BASVURU}`,
      ],
    },
  ],
};

const veliRizaVeri: KvkkBelge = {
  id: 'veli_riza_veri',
  surum: SURUM,
  baslik: 'Veli Açık Rıza Metni: Öğrenci Verileri',
  beyan:
    'Öğrencinin velisiyim; hesap, sınıf ve sınav bilgilerinin bu metinde yazan amaçlarla işlenmesine açık rıza veriyorum.',
  bolumler: [
    {
      baslik: 'Neye rıza veriyorsunuz?',
      satirlar: [
        'Velisi olduğunuz öğrencinin adı soyadı, e-postası, sınıf düzeyi, okulu, katıldığı sınıflar, sınava giriş, başlama ve teslim saatleri, sınav sırasında bağlı olup olmadığı ve cevapladığı soru sayısı, sınav cevapları, soru başına süresi, cevap değiştirme sayısı, neti ve sıralamasının işlenmesine.',
        'Amaç: öğrencinin çevrim içi sınavlara katılması, sonucunun hesaplanması ve öğretmenlerinin öğrenme eksiklerini görmesi.',
        'Öğrencinin katıldığı sınıfın öğretmeni, öğrencinin adını soyadını ve e-postasını görür; yanlış yazılmışsa düzeltebilir ve öğrenci şifresini unutursa yeni şifre verebilir.',
        'Sınav bitince aynı sınava katılan öğrenciler, öğrencinin kısaltılmış adını (örneğin “Ali Y.”), sınıfını, sonucunu ve cevaplarını görebilir.',
      ],
    },
    {
      baslik: 'Rıza vermek zorunda mısınız?',
      satirlar: [
        'Hayır. Ancak bu bilgiler olmadan öğrenci hesabı açılamaz ve sınav sonucu hesaplanamaz.',
        `Rızanızı dilediğiniz zaman ${VERI_SORUMLUSU.eposta} adresine yazarak geri alabilirsiniz. Geri aldığınızda öğrencinin hesabı kapatılır ve verileri en geç 30 gün içinde silinir.`,
      ],
    },
  ],
};

const veliRizaYurtdisi: KvkkBelge = {
  id: 'veli_riza_yurtdisi',
  surum: SURUM,
  baslik: 'Veli Açık Rıza Metni: Yurt Dışında Saklama',
  beyan:
    'Riskler hakkında bilgilendirildim; öğrencinin verilerinin yurt dışındaki sunuculara aktarılmasına açık rıza veriyorum.',
  bolumler: [
    { baslik: 'Veriler nereye aktarılıyor?', satirlar: YURT_DISI_RISKI },
    {
      baslik: 'Rıza vermek zorunda mısınız?',
      satirlar: [
        'Hayır. Ancak uygulamanın Türkiye’de sunucusu olmadığı için bu rıza olmadan öğrenci hesabı açılamaz.',
        `Rızanızı dilediğiniz zaman ${VERI_SORUMLUSU.eposta} adresine yazarak geri alabilirsiniz.`,
      ],
    },
  ],
};

const ogretmenAydinlatma: KvkkBelge = {
  id: 'ogretmen_aydinlatma',
  surum: SURUM,
  baslik: 'Öğretmen Aydınlatma Metni',
  beyan: 'Öğretmen Aydınlatma Metni’ni okudum, bilgi edindim.',
  bolumler: [
    {
      baslik: 'Veri sorumlusu',
      satirlar: [
        `${VERI_SORUMLUSU.ad}. ${ILETISIM}`,
      ],
    },
    {
      baslik: 'Hangi bilgileri, neden işliyoruz?',
      satirlar: [
        'Ad soyad, e-posta, branş ve yazarsanız okul adı: hesabınızı açmak ve sizi tanımak için.',
        'Kullandığınız davet kodu ve sizi davet eden kişi: öğretmen yetkisini doğrulamak için.',
        'Oluşturduğunuz sınıflar, sınavlar ve akıllı tahta oturumları: uygulamayı kullanabilmeniz için.',
        'Soru inceleme kararlarınız, notlarınız ve soru başına inceleme süreniz: soru kalitesini izlemek için.',
        'IP adresi ve oturum kayıtları: hesabınızı ve siteyi güvende tutmak için.',
      ],
    },
    {
      baslik: 'Hukuki sebep',
      satirlar: [
        'Hesap, sınıf, sınav ve tahta bilgileri: üyelik ilişkisinin kurulması ve yürütülmesi (KVKK m. 5/2-c).',
        'Davet bilgisi, soru inceleme kayıtları, IP ve oturum kayıtları: güvenlik ve soru kalitesine ilişkin meşru menfaat (KVKK m. 5/2-f).',
        'Bilgileri kayıt formundan ve uygulamayı kullanımınızdan, elektronik yolla alırız.',
      ],
    },
    {
      baslik: 'Kimlere aktarılır?',
      satirlar: [
        'Platform yöneticisi hesap ve inceleme kayıtlarınızı görür. Sınıfınıza katılan öğrenciler adınızı görebilir.',
        'Veriler İrlanda’da, Supabase sunucularında saklanır; site Vercel (ABD) üzerinden yayınlanır. Bu iki şirkete yalnızca hizmetin çalışması için aktarılır.',
        'Bilgileriniz satılmaz, reklam için kullanılmaz.',
      ],
    },
    {
      baslik: 'Saklama süresi ve haklarınız',
      satirlar: [
        'Bilgileriniz hesabınız açık olduğu sürece saklanır. Silinmesini istediğinizde en geç 30 gün içinde silinir.',
        `KVKK’nın 11. maddesi kapsamındaki haklarınız için ${VERI_SORUMLUSU.eposta} adresine yazabilirsiniz. Başvurunuz en geç 30 gün içinde yanıtlanır.`,
      ],
    },
  ],
};

const ogretmenRizaYurtdisi: KvkkBelge = {
  id: 'ogretmen_riza_yurtdisi',
  surum: SURUM,
  baslik: 'Öğretmen Açık Rıza Metni: Yurt Dışında Saklama',
  beyan:
    'Riskler hakkında bilgilendirildim; verilerimin yurt dışındaki sunuculara aktarılmasına açık rıza veriyorum.',
  bolumler: [
    { baslik: 'Veriler nereye aktarılıyor?', satirlar: YURT_DISI_RISKI },
    {
      baslik: 'Rıza vermek zorunda mısınız?',
      satirlar: [
        'Hayır. Ancak uygulamanın Türkiye’de sunucusu olmadığı için bu rıza olmadan hesap açılamaz.',
        `Rızanızı dilediğiniz zaman ${VERI_SORUMLUSU.eposta} adresine yazarak geri alabilirsiniz.`,
      ],
    },
  ],
};

const ogretmenGizlilik: KvkkBelge = {
  id: 'ogretmen_gizlilik',
  surum: SURUM,
  baslik: 'Öğrenci Verileri Gizlilik Taahhüdü',
  beyan: 'Öğrenci bilgilerini yalnızca eğitim amacıyla kullanacağımı ve gizli tutacağımı taahhüt ederim.',
  bolumler: [
    {
      baslik: 'Neyi taahhüt ediyorsunuz?',
      satirlar: [
        'Öğrencilerin adlarını, sonuçlarını ve analizlerini yalnızca ders ve ölçme değerlendirme amacıyla kullanacağım.',
        'Bu bilgileri öğrencinin kendisi, velisi ve okulun yetkilileri dışında kimseyle paylaşmayacağım; herkese açık ortamlarda yayınlamayacağım.',
        'Hesabımı ve şifremi başkasına kullandırmayacağım; ortak bilgisayarda işim bitince çıkış yapacağım.',
        `Bir bilginin yanlış ellere geçtiğini fark edersem gecikmeden ${VERI_SORUMLUSU.eposta} adresine bildireceğim.`,
      ],
    },
  ],
};

export const KAYIT_BELGELERI: Record<
  Exclude<UserRole, 'admin'>,
  { aydinlatma: KvkkBelge; onaylar: KvkkBelge[] }
> = {
  student: {
    aydinlatma: ogrenciAydinlatma,
    onaylar: [veliRizaVeri, veliRizaYurtdisi],
  },
  teacher: {
    aydinlatma: ogretmenAydinlatma,
    onaylar: [ogretmenRizaYurtdisi, ogretmenGizlilik],
  },
};
