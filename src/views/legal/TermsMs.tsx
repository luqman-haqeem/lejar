import { DocLink, LegalPage, type Section } from "./LegalPage";

const sections = (contactEmail: string): Section[] => [
  {
    title: "Pihak-pihak dan penerimaan",
    clauses: [
      <>
        Lejar ialah buku servis digital bagi kereta dan motosikal yang disediakan melalui laman web ini (“
        <strong>Perkhidmatan</strong>”). Perkhidmatan ini dikendalikan oleh Luqman Haqeem, seorang individu (“
        <strong>Pengendali</strong>”), yang boleh dihubungi di{" "}
        <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
      </>,
      <>
        Dalam Terma Penggunaan ini (“<strong>Terma</strong>”), “<strong>anda</strong>” atau “<strong>Pengguna</strong>”
        bermaksud mana-mana orang yang mendaftar masuk ke atau menggunakan Perkhidmatan; “<strong>Data Pengguna</strong>”
        bermaksud segala maklumat dan gambar yang dimasukkan atau dimuat naik oleh Pengguna ke dalam Perkhidmatan; dan “
        <strong>Notis Privasi</strong>” bermaksud <DocLink doc="privacy" lang="ms" /> bagi Perkhidmatan.
      </>,
      <>
        Dengan mendaftar masuk ke Perkhidmatan, atau dengan terus menggunakannya selepas Terma ini berkuat kuasa, anda
        bersetuju untuk terikat dengan Terma ini. Jika anda tidak bersetuju dengan Terma ini, anda tidak boleh menggunakan
        Perkhidmatan.
      </>,
    ],
  },
  {
    title: "Perkhidmatan percuma",
    clauses: [
      <>Perkhidmatan disediakan kepada anda secara percuma.</>,
      <>
        Pengendali hendaklah memberikan notis kepada Pengguna sebelum mengenakan apa-apa caj bagi Perkhidmatan. Tiada caj
        perlu dibayar bagi apa-apa penggunaan Perkhidmatan yang dibuat sebelum notis tersebut diberikan.
      </>,
    ],
  },
  {
    title: "Data Pengguna",
    clauses: [
      <>
        Segala hak dalam Data Pengguna anda kekal milik anda. Tiada apa-apa dalam Terma ini yang memindahkan pemilikan Data
        Pengguna kepada Pengendali.
      </>,
      <>
        Anda memberikan kebenaran kepada Pengendali untuk menyimpan, memproses dan menghantar Data Pengguna anda semata-mata
        bagi tujuan mengendalikan Perkhidmatan, sebagaimana yang dinyatakan dalam Notis Privasi.
      </>,
      <>
        Anda bertanggungjawab atas ketepatan Data Pengguna yang anda masukkan atau muat naik ke dalam Perkhidmatan.
      </>,
    ],
  },
  {
    title: "Pengimbasan resit",
    clauses: [
      <>
        Fungsi pengimbasan resit menggunakan kecerdasan buatan untuk membaca gambar resit. Fungsi ini mungkin tersalah baca,
        tertinggal atau tersalah padan apa-apa butiran yang tertera pada resit.
      </>,
      <>
        Anda hendaklah menyemak setiap butiran yang dihasilkan oleh fungsi pengimbasan resit dengan resit tersebut, dan
        membetulkannya jika perlu, sebelum menyimpannya.
      </>,
    ],
  },
  {
    title: "Tarikh akhir dan selang servis",
    clauses: [
      <>
        Segala tarikh akhir, jarak akhir dan bacaan odometer semasa yang dikira oleh Perkhidmatan ialah anggaran yang
        diperoleh daripada Data Pengguna yang telah anda masukkan.
      </>,
      <>
        Selang servis yang dibekalkan bersama Perkhidmatan ialah angka umum dan tidak ditentukan secara khusus bagi
        kenderaan anda.
      </>,
      <>
        Buku panduan pengeluar kenderaan dan nasihat bengkel anda hendaklah diutamakan daripada apa-apa tarikh akhir, jarak
        akhir atau selang servis yang dipaparkan oleh Perkhidmatan.
      </>,
    ],
  },
  {
    title: "Peringatan",
    clauses: [
      <>
        Perkhidmatan boleh, atas pilihan anda, menghantar pemberitahuan tentang perkara yang hampir atau telah sampai tarikh
        akhirnya ke peranti anda (“<strong>Peringatan</strong>”). Peringatan mungkin lewat atau gagal dihantar.
      </>,
      <>
        Anda kekal bertanggungjawab sepenuhnya untuk memperbaharui cukai jalan dan insurans anda tepat pada masanya, dan
        untuk menyelenggarakan kenderaan anda, sama ada atau tidak apa-apa Peringatan dihantar atau diterima.
      </>,
    ],
  },
  {
    title: "Sejarah servis",
    clauses: [
      <>
        Setiap sejarah servis yang dipaparkan, dicetak atau dieksport daripada Perkhidmatan terdiri daripada rekod yang
        dimasukkan oleh Pengguna. Pengendali tidak mengesahkan rekod tersebut dan tidak memberikan apa-apa jaminan tentang
        ketepatan atau kelengkapannya kepada mana-mana orang, termasuk bakal pembeli kenderaan.
      </>,
      <>
        Anda tidak boleh memasukkan apa-apa rekod palsu ke dalam Perkhidmatan bagi tujuan mengelirukan pembeli kenderaan.
      </>,
    ],
  },
  {
    title: "Penggunaan yang dibenarkan",
    clauses: [
      <>
        Anda tidak boleh:
        <ol>
          <li>menyerang, mengganggu atau mendapatkan akses tanpa kebenaran kepada Perkhidmatan, atau cuba berbuat demikian;</li>
          <li>memintas, atau cuba memintas, apa-apa had bilangan imbasan resit; atau</li>
          <li>memuat naik ke dalam Perkhidmatan apa-apa bahan yang menyalahi undang-undang.</li>
        </ol>
      </>,
      <>Pengendali boleh menyekat akaun mana-mana Pengguna yang melanggar bahagian ini.</>,
    ],
  },
  {
    title: "Ketersediaan dan liabiliti",
    clauses: [
      <>
        Perkhidmatan disediakan atas dasar “sebagaimana adanya” dan “sebagaimana tersedia”. Pengendali tidak mengaku janji
        bahawa Perkhidmatan akan berjalan tanpa gangguan, bebas daripada ralat atau tersedia pada mana-mana masa tertentu.
      </>,
      <>
        Setakat yang dibenarkan oleh undang-undang Malaysia, dan hanya setakat itu, Pengendali tidak bertanggungan atas
        apa-apa kerugian atau kerosakan yang berbangkit daripada penggunaan, atau ketidakupayaan untuk menggunakan,
        Perkhidmatan, termasuk apa-apa kerugian atau kerosakan yang berbangkit daripada resit yang tersalah baca, anggaran
        yang tidak tepat, Peringatan yang lewat atau tidak dihantar, atau sejarah servis yang tidak tepat.
      </>,
      <>
        Tiada apa-apa dalam Terma ini yang mengecualikan, mengehadkan atau mengubah suai apa-apa hak atau liabiliti yang
        tidak boleh dikecualikan, dihadkan atau diubah suai di sisi undang-undang.
      </>,
      <>
        Jika Pengendali menamatkan Perkhidmatan, Pengendali hendaklah berusaha untuk memberikan notis tidak kurang daripada
        tiga puluh (30) hari kepada Pengguna, supaya Pengguna dapat memuat turun Data Pengguna mereka.
      </>,
    ],
  },
  {
    title: "Perubahan kepada Terma ini",
    clauses: [
      <>
        Pengendali boleh meminda Terma ini dari semasa ke semasa. Tarikh pindaan terkini dinyatakan pada permulaan Terma ini.
      </>,
      <>
        Pengendali hendaklah memaklumkan Pengguna tentang apa-apa pindaan yang material melalui notis yang dipaparkan pada
        papan pemuka Perkhidmatan. Pembetulan kecil pada perkataan boleh dibuat tanpa notis tersebut.
      </>,
      <>
        Dengan terus menggunakan Perkhidmatan selepas sesuatu pindaan berkuat kuasa, anda bersetuju dengan Terma yang
        dipinda. Jika anda tidak bersetuju dengannya, anda hendaklah berhenti menggunakan Perkhidmatan, dan anda boleh
        memadamkan akaun anda melalui halaman Profile.
      </>,
    ],
  },
  {
    title: "Bahasa dan undang-undang yang mentadbir",
    clauses: [
      <>
        Terma ini dan Notis Privasi dibuat dalam bahasa Inggeris dan bahasa Melayu. Jika terdapat apa-apa percanggahan antara
        kedua-dua versi tersebut, versi bahasa Inggeris hendaklah terpakai.
      </>,
      <>Terma ini ditadbir oleh dan hendaklah ditafsirkan mengikut undang-undang Malaysia.</>,
    ],
  },
];

/** The Terms in Malay. The English version (Terms.tsx) prevails; keep the same clauses under the same numbers. */
export function TermsMs({ contactEmail }: { contactEmail: string }) {
  return <LegalPage doc="terms" lang="ms" sections={sections(contactEmail)} />;
}
