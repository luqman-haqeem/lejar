import { MAX_DEVICES } from "../../reminder-devices";
import { SESSION_DAYS } from "../../session";
import { DocLink, LegalPage, type Section } from "./LegalPage";

const sections = (contactEmail: string): Section[] => [
  {
    title: "Pengenalan",
    clauses: [
      <>
        “<strong>Lejar</strong>” ialah buku servis kenderaan peribadi yang dikendalikan oleh Luqman Haqeem,
        seorang individu (“<strong>Pengendali</strong>”). Notis Privasi ini menyatakan perkara yang disimpan oleh
        Lejar tentang anda dan tujuannya. “<strong>Anda</strong>” atau “<strong>Pengguna</strong>” bermaksud mana-mana
        orang yang mendaftar masuk ke atau menggunakan Lejar. Penggunaan Lejar adalah tertakluk kepada{" "}
        <DocLink doc="terms" lang="ms" />.
      </>,
      <>
        Lejar disediakan di lejar.simpanresit.com tetapi berasingan daripada Simpan Resit. Lejar mempunyai
        daftar masuknya sendiri, menyimpan datanya sendiri dan mempunyai Notis Privasi ini sebagai notisnya sendiri. Tiada data dikongsi
        antara kedua-duanya.
      </>,
    ],
  },
  {
    title: "Data yang disimpan",
    clauses: [
      <>
        Lejar menyimpan data yang berikut:
        <ol>
          <li>
            alamat <strong>e-mel Google</strong> dan pengecam akaun Google anda, yang diperoleh apabila anda mendaftar masuk.
            Lejar tidak meminta apa-apa lagi daripada Google, dan khususnya tidak meminta nama, kenalan atau fail anda;
          </li>
          <li>
            <strong>kenderaan</strong> yang anda tambah, iaitu nama, nombor plat, jenama, model, tahun, tarikh cukai jalan dan
            insurans, syarikat insurans serta jadual servis bagi setiap kenderaan;
          </li>
          <li>
            <strong>servis</strong> yang anda rekodkan, iaitu tarikh, bacaan odometer, bengkel, kos, butiran item dan catatannya,
            serta apa-apa bacaan odometer lain yang anda tambah;
          </li>
          <li>
            <strong>gambar resit</strong> yang anda lampirkan atau imbas dan, jika anda menambahnya,{" "}
            <strong>gambar setiap kenderaan</strong>. Gambar tersebut disimpan secara peribadi dan hanya boleh dilihat oleh
            anda;
          </li>
          <li>bilangan imbasan resit anda, dan bilangan gambar yang anda lampirkan, bagi setiap hari; dan</li>
          <li>data berkaitan Peringatan yang diterangkan dalam bahagian 4.</li>
        </ol>
      </>,
      <>
        Lejar meletakkan pada peranti anda satu kuki daftar masuk, yang mengekalkan anda dalam keadaan berdaftar masuk
        selama {SESSION_DAYS} hari, dan satu lagi kuki jangka pendek semasa anda mendaftar masuk dengan Google.
      </>,
    ],
  },
  {
    title: "Pengimbasan resit",
    clauses: [
      <>
        Apabila anda menggunakan fungsi <strong>Scan receipt</strong>, gambar tersebut disimpan dan dihantar kepada{" "}
        <strong>OpenRouter</strong>, yang menyerahkannya kepada model kecerdasan buatan untuk membaca tarikh, bacaan odometer,
        bengkel, amaun dan butiran alat ganti.
      </>,
      <>
        Anda menyemak butiran tersebut sebelum servis itu disimpan. Jika anda tidak menyimpan servis itu, gambar tersebut
        dipadamkan dalam tempoh kira-kira sehari.
      </>,
      <>
        Gambar yang anda lampirkan tanpa diimbas, dan gambar kenderaan, tidak dihantar ke mana-mana tempat lain.
      </>,
    ],
  },
  {
    title: "Peringatan",
    clauses: [
      <>
        Jika anda menghidupkan peringatan tentang perkara yang hampir atau telah sampai tarikh akhirnya (“
        <strong>Peringatan</strong>”) pada sesuatu peranti, Lejar menyimpan <strong>alamat tolak</strong> (push
        address) peranti tersebut, <strong>kunci penyulitan</strong> yang dikeluarkan oleh pelayarnya bagi alamat itu, dan
        tarikh Peringatan dihidupkan.
      </>,
      <>
        Setiap Peringatan dihantar ke peranti anda melalui <strong>perkhidmatan tolak</strong> (push service) yang
        dikendalikan oleh pembuat pelayar anda, seperti Apple atau Google. Kandungan Peringatan, yang mungkin menamakan
        kenderaan anda dan perkara yang berkenaan, disulitkan sebelum dihantar dan hanya boleh dinyahsulit oleh peranti anda.
      </>,
      <>
        Alamat tolak dan kunci sesuatu peranti dipadamkan apabila anda mematikan Peringatan pada peranti tersebut, apabila
        anda mendaftar keluar pada mana-mana peranti (mendaftar keluar mematikan Peringatan pada semua peranti anda),
        apabila anda menghidupkan Peringatan pada lebih daripada{" "}
        {MAX_DEVICES} peranti (peranti yang paling lama ditambah akan dikeluarkan), apabila perkhidmatan tolak melaporkan
        bahawa alamat itu tidak lagi sah atau alamat itu bukan pada perkhidmatan tolak yang digunakan oleh Lejar, atau
        apabila akaun anda dipadamkan.
      </>,
      <>
        Bagi setiap kenderaan anda, Lejar juga menyimpan rekod status tarikh akhir yang telah dipaparkan atau dihantar
        kepada anda, supaya anda tidak diingatkan tentang perkara yang sama dua kali.
      </>,
    ],
  },
  {
    title: "Pendedahan data",
    clauses: [
      <>
        Data anda hanya boleh dilihat oleh anda. Data anda <strong>tidak sekali-kali dijual atau dikongsi</strong>, kecuali
        bahawa gambar resit yang anda pilih untuk diimbas dihantar kepada OpenRouter sebagaimana yang diterangkan dalam
        bahagian 3, Peringatan yang anda hidupkan dihantar melalui perkhidmatan tolak sebagaimana yang diterangkan dalam
        bahagian 4, dan kiraan penggunaan dihantar kepada PostHog sebagaimana yang diterangkan dalam bahagian 6.
      </>,
      <>Lejar tidak memaparkan apa-apa iklan.</>,
      <>Lejar dihoskan di Cloudflare, tempat kenderaan, servis dan gambar anda disimpan.</>,
    ],
  },
  {
    title: "Kiraan penggunaan",
    clauses: [
      <>
        Bagi mengetahui cara Lejar digunakan dan perkara yang patut ditambah baik, Lejar menghantar kiraan
        penggunaan kepada <strong>PostHog</strong>, di Amerika Syarikat. PostHog menerima:
        <ol>
          <li>
            pengecam yang dijana bagi tujuan ini daripada akaun anda, yang bukan alamat e-mel atau nombor akaun anda dan tidak
            boleh ditukar semula kepada mana-mana satu daripadanya;
          </li>
          <li>halaman yang anda buka;</li>
          <li>tempat pada skrin yang anda ketik, dengan teks pada skrin disembunyikan;</li>
          <li>
            hakikat bahawa anda telah mendaftar, menambah kenderaan, menyimpan servis (dan sama ada servis itu datang daripada
            imbasan serta mempunyai bacaan odometer), mengimbas resit (dan sama ada resit itu dapat dibaca), mencapai had
            imbasan harian atau memuat turun data anda;
          </li>
          <li>
            bilangan butiran yang diisi oleh sesuatu imbasan, dan bilangan butiran yang anda betulkan, tetapi bukan butiran itu
            sendiri;
          </li>
          <li>apa-apa yang anda taip dalam borang “Report a problem / suggest something”; dan</li>
          <li>
            anggaran negeri anda, yang diperoleh daripada sambungan internet anda. Alamat internet itu sendiri tidak disimpan.
          </li>
        </ol>
      </>,
      <>
        Alamat e-mel, nombor plat, bengkel, amaun, catatan dan gambar resit anda tidak sekali-kali dihantar kepada PostHog.
      </>,
    ],
  },
  {
    title: "Pemadaman data",
    clauses: [
      <>Anda boleh memadamkan sendiri mana-mana servis, gambar resit atau gambar kenderaan pada bila-bila masa.</>,
      <>
        Anda boleh memadamkan keseluruhan akaun anda, dan segala kandungannya, dengan menggunakan{" "}
        <strong>Delete my account</strong> pada halaman Profile anda. Pemadaman tidak boleh dibatalkan. Sebelum memadamkan
        akaun anda, anda boleh menggunakan <strong>Download my data</strong>, juga pada halaman Profile, untuk menyimpan
        salinan kenderaan, servis dan gambar anda.
      </>,
      <>
        Apabila dipadamkan, akaun anda dikeluarkan daripada Lejar serta-merta. Kiraan penggunaan anda yang disimpan oleh{" "}
        <strong>PostHog</strong> dikeluarkan dalam tempoh beberapa hari selepas pemadaman. Bilangan imbasan resit
        anda pada hari tersebut, yang tidak mengandungi nama atau alamat e-mel anda, disimpan sehingga pagi keesokannya bagi
        menguatkuasakan had harian.
      </>,
      <>
        Jika anda tidak dapat mendaftar masuk, anda boleh menghantar permintaan kepada{" "}
        <a href={`mailto:${contactEmail}?subject=Lejar%20account%20deletion`}>{contactEmail}</a> daripada alamat Google yang
        anda gunakan untuk mendaftar masuk, dan akaun anda akan dipadamkan bagi pihak anda.
      </>,
    ],
  },
  {
    title: "Pertanyaan",
    clauses: [
      <>
        Apa-apa pertanyaan tentang Notis Privasi ini boleh dihantar kepada Pengendali di{" "}
        <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
      </>,
    ],
  },
];

/** The privacy policy in Malay. The English version (Privacy.tsx) prevails; keep the same clauses under the same numbers. */
export function PrivacyMs({ contactEmail }: { contactEmail: string }) {
  return <LegalPage doc="privacy" lang="ms" sections={sections(contactEmail)} />;
}
