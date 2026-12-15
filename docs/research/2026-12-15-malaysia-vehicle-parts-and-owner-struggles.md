# Malaysian car and motorbike service parts, intervals and owner struggles (research, 2026-12-15)

Question: what do Malaysian cars (Perodua, Proton, Honda, Toyota) and motorbikes (Honda, Yamaha) actually need replaced, how often, and at roughly what cost? What makes keeping up with maintenance and records hard for their owners? And how do Lejar's car and motorbike schedule templates (`src/lib/templates.ts`) compare?

Sources: primary where I could get them. These are the manufacturers' own published schedules and price lists (Toyota/UMW, Honda Malaysia, Boon Siew Honda, Perodua's FAQ), plus government sites (MOF, malaysia.gov.my) and official statements reported by news outlets. Where a figure comes from a secondary source (Paultan, Carlist, a retailer, a blog) it is labelled **[secondary]**. Forum posts are labelled **[community]**. "Read from the PDF" means I opened the manufacturer's PDF and read the table myself, not a summary of it. Prices are in RM and are as published. Every list says they change without notice.

Not verified:
- Perodua's own per-model schedule pages: I got the Myvi schedule only through Paultan.
- Proton's official schedule pages: I got them only through Paultan.
- Hong Leong Yamaha's owner's-manual PDFs: their URLs now return 404, so the Yamaha figures come from search-engine excerpts of those manuals.
- Reddit: no r/malaysia or r/malaysiacars thread surfaced in search.

---

## Answer / recommendation

- **"10,000 km or 6 months, whichever first" is the universal car baseline** for engine oil at Perodua, Proton, Honda and Toyota (§1). Lejar's car template already matches this.
- **Beyond engine oil, makers disagree a lot, and our car template is too aggressive for most of them.** Coolant is the biggest gap:
  - Toyota: first change at 160,000 km.
  - Honda: 200,000 km / 120 months.
  - Proton (new Saga): 60,000 km / 36 months.
  - Lejar's template: 40,000 km / 24 months.

  Spark plugs are iridium at 100,000 km on Perodua, Honda and current Toyota, against our 40,000 km. CVT fluid is 40,000 km at Perodua and Honda, 60,000 km at Proton and 80,000–100,000 km at Toyota (Perodua figure corrected by the owner; Paultan's table said 100k). Brake fluid is 40,000 km / 24 months at Perodua and Toyota, but 60,000 km / 36 months at Honda.
- **Motorbike makers split on engine oil.** Boon Siew Honda's published schedules say replace at 1,000 km, then every **6,000 km or annually** (Wave Alpha, RS150R, Vario 160). Yamaha Malaysia manuals say **every 3,000 km**. Malaysian riders mostly use 3,000 km and shops reinforce it (§2).
- **Honda's small bikes have no replaceable oil filter** (a strainer screen, cleaned every 12,000 km). A chain is inspected and lubricated every 500 km. A scooter drive belt is replaced at 24,000 km. Coolant is changed every 3 years at both Honda and Yamaha.
- **Warranty dependence on authorised servicing is real and official.**
  - Perodua's FAQ says servicing at a non-authorised centre voids the warranty, and that a late service forfeits the free labour.
  - Honda's price lists say the same about free service.
  - KPDN confirmed in July 2026 that outside servicing "could cause the warranty to be voided".
  - MyCC flagged this as anti-competitive in 2021, and KPDN is studying a right-to-repair law (§3.3).

  This makes **proof of on-time service the thing an owner most needs to keep**.
- **Records matter at resale because odometer tampering is common.** Malaysian buyers are told to ask for full service records, since they log mileage at each visit (§3.1).
- **Lejar already covers the core of this:** receipt photos, Renewals for road tax and insurance, Warranty until, the Tyres card, and Data export. The struggles point to a few additions (§4):
  - a shareable read-only history for resale;
  - a "severe use" or high-mileage preset for p-hailing and e-hailing use;
  - a few missing schedule items (battery, brake pads, motorbike air filter, scooter final-drive oil and belt);
  - splitting the motorbike "Drive chain/belt" item.

---

## 1. Cars

### 1.1 What each maker schedules

| Item | Perodua Myvi (D-CVT) [secondary] | Proton Saga MC3 [secondary] | Honda City 1.5 2023–26 (official PDF) | Toyota Vios (official PDF) |
|---|---|---|---|---|
| Engine oil | 10k km / 6 mo | 10k / 6 mo | 10k / 6 mo | 10k / 6 mo; oil-only "Basic" top-up services in between (15k, 25k …) |
| Oil filter | 10k | 10k | 20k / 12 mo | 10k |
| Air filter | clean at 20k, replace at 40k (owner-confirmed) | 40k / 24 mo | 30k / 18 mo | 40k / 24 mo |
| Cabin (pollen) filter | 20k | not stated | 30k / 18 mo | not listed |
| Spark plugs | 100k | 40k / 24 mo | 100k / 60 mo (iridium) | 40k (NCP150 conventional) or 100k (iridium, NSP151/NGC102) |
| Brake fluid | 40k | not stated | 60k / 36 mo | 40k / 24 mo |
| CVT/ATF | 40k (owner-corrected; Paultan said 100k) | 60k (CVT) | 40k / 24 mo | 80k (NSP151) or 100k (NGC102) |
| Coolant | not stated | 60k / 36 mo | 200k / 120 mo | first at 160k, then every 80k |
| Fuel filter | – | – | 140k | 80k |
| Timing belt | chain | chain (old CamPro Saga: 110k / 66 mo) | chain | chain |

Sources for the table:

- **Perodua Myvi:** Paultan's table, which it says uses "Perodua's official Peninsular Malaysia prices". It doesn't mention coolant at all. [Paultan, Jun 2026](https://paultan.org/2026/06/22/perodua-myvi-service-cost-price-by-mileage-insurance-road-tax-and-tyre-replacement-costs/) **[secondary]**
  - Service every 10,000 km or 6 months from the registration date, after a free 1,000 km inspection.
  - Per-service cost for the 1.5: RM184.70 at 10k, RM307.98 at 20k, RM438.32 at 40k, RM727.96 at 100k.
  - About RM3,369 over 100,000 km.
- **Perodua price cut:** Perodua cut parts and labour by an average of about 10% from 19 June 2026, across all models. [Lowyat.net](https://www.lowyat.net/2026/396110/perodua-cuts-service-maintenance-costs-10-percent-19-june-2026/) **[secondary]**
- **Proton Saga MC3:** Paultan says the figures come from Proton's aftersales page. I could not open that page. [Paultan, Dec 2025](https://paultan.org/2025/12/10/2026-proton-saga-mc3-maintenance-costs/) **[secondary]**
  - Spark plugs (RM131.60 a set) and air filter: every 40,000 km / 24 months.
  - Coolant: every 60,000 km / 36 months. The old CamPro engine was every 30,000 km / 18 months.
  - CVT fluid: every 60,000 km.
  - No timing belt. The old Saga's belt was RM334.68 at 110,000 km / 66 months.
  - Free labour for the first three services.
- **Proton X70 MC3:** The new 1.5T four-cylinder drops the timing belt. The 2025 X70's belt was RM195.16. [Paultan, Jan 2026](https://paultan.org/2026/01/26/2026-proton-x70-mc3-maintenance-costs/) **[secondary]**
- **Proton X50:** It "needs extra fuel-filter and belt work" compared with the S70. [Paultan, Jun 2026](https://paultan.org/2026/06/26/proton-s70-service-cost-road-tax-insurance/) **[secondary]** I could not get an official X50 schedule.
- **Honda City 1.5 2023–2026YM:** read from the PDF. Prices are as of 8 Oct 2026, after a 15% discount. [Honda Malaysia](https://honda.com.my/doc/maintenance/2496)
  - Per-visit totals run from RM318.40 to RM1,113.15.
  - Labour is free at 1k, 30k, 60k, 90k and 100k.
  - Engine oil costs RM178.63 and is 0W-20 as standard.
- **Honda Civic 1.5TC 2022–24:** read from the PDF. [Honda Malaysia](https://honda.com.my/doc/maintenance/2177)
  - Engine oil follows the Engine Oil Monitoring lamp, but "not over than 6 months". The oil filter is "not over than 12 months".
  - The PDF states: "In the event customer fail to service their vehicle according to the preventive maintenance service schedule, the 'Free service' entitlement will automatically be terminated."
  - I did not find a readable HR-V table.
- **Toyota Vios:** read from the PDF, effective 1 March 2025. It covers NGC102 (2023 Vios), NSP151, NCP150, NCP93 and NCP42. [Toyota/UMW](https://toyota.com.my/content/dam/malaysia/price-list-maintenance-packages/periodic-maintenance/march-2025/vios-march-2025.pdf)
  - **Advance** services at 6 mo / 10k, 12 mo / 20k, 18 mo / 30k … change the oil and oil filter. Package price: RM318 (NGC102) to RM338.
  - **Advance Plus** at 24 mo / 40k adds the air filter, brake fluid and, where fitted, spark plugs. Package price: RM508 to RM778.
  - **Basic** services at 9 mo / 15k, 15 mo / 25k … change the oil but not the filter. Package price: RM208 to RM236.
  - Notes on the sheet: Super Long Life Coolant is first replaced at 160,000 km, then every 80,000 km. CVT fluid is replaced every 80,000 km (NSP151) or 100,000 km (NGC102). Iridium plugs are replaced at 100,000 km.
- **Toyota five-year package:** "Toyota Service Savers" covers 5 years / 100,000 km for RM3,490 on the Vios 1.5E/G. That's per the search-engine excerpt of [UMW's Jan 2025 price list](https://toyota.com.my/content/dam/malaysia/price-list-maintenance-packages/new-vios/jan-2025/v2/1.0-pm(ip)-vios-price-list.pdf); I did not open the PDF.

### 1.2 Wear items no maker schedules by distance

These come from retailers and media, not makers, so treat them as rough.

- **Tyres:** about RM140–200 each (Myvi 1.3, 175/65 R14) and RM185–310 each (Myvi 1.5, 185/55 R15). Balancing is about RM10–15 a tyre and alignment RM30–50. A set typically lasts 40,000–60,000 km. [Paultan](https://paultan.org/2026/06/22/perodua-myvi-service-cost-price-by-mileage-insurance-road-tax-and-tyre-replacement-costs/) **[secondary]**
  - 1.6 mm tread is the wear-indicator height in the MS 149 passenger-tyre standard. JPJ enforces it across the full tread of commercial vehicles from 1 June 2025. [Paultan](https://paultan.org/2025/06/03/minimum-1-6-mm-tread-depth-across-entire-tyre-surface-a-must-for-all-commercial-vehicles-jpj/), [Motorist](https://www.motorist.my/article/6303/worn-tyres-in-malaysia-why-rain-makes-them-riskier) **[secondary]**
  - Bridgestone Malaysia advises replacing at about 3 mm. [Bridgestone MY](https://www.bridgestonetyre.com.my/en/tyre-clinic/drivers-essential/how-to-check-your-tyre-tread)
  - I found no Malaysian rule on tyre age.
- **Battery:** sellers' estimates of its life in Malaysia's heat range from 1–2 years to 3–5 years. A Myvi-size NS40/44B19 battery costs about RM120–220. [Carsome](https://www.carsome.my/news/item/what-you-need-to-know-about-car-batteries), [Carlist](https://www.carlist.my/news/car-batteries-types-of-batteries-how-to-choose-the-right-battery-and-when-to-change-your-battery-82687/82687/), [ProductNation](https://productnation.co/my/28168/best-car-battery-malaysia) **[secondary, retailer]** No maker sets a replacement interval.
- **Brake pads:** about RM120–180 for a Perodua and RM130–200 for a Proton at one Kepong workshop. Elsewhere, RM200–350 per axle including labour. [MyMechanic](https://mymechanic.my/workshops/kepong/brake-pad-replacement-kepong), [PCauto](https://www.pcauto.com/my/faq/how-much-should-it-cost-to-replace-brake-pads-faq28632) **[secondary]**
  - Honda and Toyota schedule only an inspection at each service. Honda charges about RM10 for the "FR & RR Brake Inspection".
- **Aircond service:** Carro Care quotes RM218–318 for a refrigerant change, a compressor-oil top-up and a condenser clean. [Paultan service listing](https://paultan.org/service/aircond-service.php) **[secondary]**
  - Opening the dashboard to clean the cooling coil costs about RM200 or more, per Mudah ads. [Mudah](https://www.mudah.my/perodua-myvi-car-aircond-cooling-coil-specialist-114231507.htm) **[community]**
  - I found no maker interval.
- **Wipers, drive belt:** no maker interval found. The Saga's drive belt is RM67, per [Paultan](https://paultan.org/2025/12/10/2026-proton-saga-mc3-maintenance-costs/) **[secondary]**.

### 1.3 Local factors

- **Severe use:** none of the Malaysian price lists I read has a "severe conditions" column. Hyundai's and Kia's owner manuals list "frequently driving in stop-and-go conditions" and "heavy traffic" as severe use, with oil changes every 5,000 km. [Hyundai](https://ownersmanual.hyundai.com/full_webhelp/DN8/2025/en_AU/id226f90a7ad6.html), [Kia](https://ownersmanual.kia.com/full_webhelp/JA/2024/en_RG/topics/chapter8_4_1.html) These are other brands and markets. Toyota's oil-only "Basic" services every 5,000 km between the 10,000 km services work as a de facto severe schedule.
- **Floods:**
  - PIAM estimated RM2–3 billion in flood claims after the December 2021 floods, and offered up to RM500 towards cleaning flood-hit cars. [Malay Mail](https://www.malaymail.com/amp/news/malaysia/2021/12/28/malaysian-insurance-group-estimates-flood-claims-payout-at-rm3b/2031566), [RinggitPlus](https://ringgitplus.com/en/blog/insurance/piam-announces-subsidy-of-up-to-rm500-for-clean-up-of-flood-hit-vehicles.html)
  - Flood damage is covered only under a "special perils" add-on, which about 13–14% of motor policies had. [The Star, Nov 2026](https://www.thestar.com.my/news/nation/2026/11/12/motorists-urged-to-have-special-perils-coverage), [The Vibes](https://www.thevibes.com/articles/news/129296/most-malaysian-motorists-lack-flood-cover-despite-rising-disaster-losses)
- **Warranty and free labour:** see §3.3. Perodua's warranty is 3 years / 100,000 km basic and 5 years / 150,000 km for major parts. [Perodua FAQ](https://www.perodua.com.my/faq.html)

## 2. Motorbikes

### 2.1 What each maker schedules

| Item | Honda Wave Alpha (kapcai, air-cooled) | Honda RS150R (liquid-cooled, chain) | Honda Vario 160 (liquid-cooled scooter) | Yamaha Y15ZR / LC135 (liquid-cooled) |
|---|---|---|---|---|
| Engine oil | 1k, then every 6k km or yearly | same | same | every 3,000 km |
| Oil filter | none; strainer screen and centrifugal filter cleaned every 12k | strainer cleaned every 12k | strainer cleaned every 12k | filter element replaced "at the intervals in the chart" (not seen) |
| Spark plug | 12k | 12k | 12k | not seen |
| Air cleaner | 18k (more often if wet or dusty) | 18k | 18k | not seen |
| Drive chain | inspect and lubricate every 500 km | same | – | not seen |
| Drive belt | – | – | inspect every 12k, replace at 24k | – |
| Final drive (gear) oil | – | – | 2 years | – |
| Coolant | – | 3 years | 3 years | every 3 years |
| Brake fluid | 2 years | 2 years | 2 years | not seen |
| Brake shoes/pads, tyres, battery, clutch | inspect every 6k and yearly | same | same | not seen |

Sources for the table:

- **Honda (Boon Siew):** read from the Boon Siew Honda maintenance-schedule PDFs:
  - [Wave Alpha 2023](https://boonsiewhonda.com.my/wp-content/uploads/2023/01/walpha-maint-eng.pdf)
  - [RS150R 2022](https://boonsiewhonda.com.my/wp-content/uploads/2022/07/rs150r-maint-eng.pdf)
  - [Vario 160 2026](https://boonsiewhonda.com.my/wp-content/uploads/2026/07/Vario160_Maintenance-Schedule_English.pdf)

  All three say "Service more frequently when riding in unusually wet or dusty areas" (air cleaner) and "…in rain or at full throttle" (crankcase breather). Schedules for the RS-X, ADV, Dash, Wave 125i and Vario 125 are listed on [Boon Siew's parts & maintenance page](https://boonsiewhonda.com.my/after-sales/parts-maintenance/). The EX5 (Dream) entries there link no maintenance schedule.
- **Yamaha (Hong Leong Yamaha):** from search-engine excerpts of the Y15ZR and LC135 2022 owner's manuals on yamaha-motor.com.my. They give engine oil "Every 3000 km (1800 mi)" and coolant "Every 3 years". [Y15ZR manual](https://www.yamaha-motor.com.my/wp-content/uploads/2019/01/B17-Y15ZR-EN.pdf), [LC135 manual](https://www.yamaha-motor.com.my/wp-content/uploads/2020/11/BDK-F8199-30-LC135F-22-EN-1.pdf)
  - Both URLs returned 404 when I tried them, so I could not read the full chart.
  - Not verified: the Y16ZR, NVX and Ego charts, and Modenas.
  - A marketplace lists the Y16ZR as "every 3,000 km or 3 months". [iMotor](https://www.imotor.my/yamaha/y16zr) **[secondary]**

### 2.2 Costs

I found no official motorbike service price list (Boon Siew and Hong Leong publish none that I could find). Retail figures, all **[secondary/community]**:

- **Small-bike oil change:** about RM30–60.
- **Tyre:** RM60–150 each.
- **Chain and sprocket set:** RM80–200.
- **Yearly upkeep:** about RM600–1,200 for a 110–150 cc kapcai. [TM MotoWorld blog](https://tmmotoworld.com/blog/motorcycle-maintenance-cost/)
- **Oil per bottle:** RM40–55 at shops, in a thread about 250 cc bikes. [Lowyat](https://forum.lowyat.net/topic/3852521/all) **[community]**

### 2.3 Kapcai vs scooter vs liquid-cooled

The Boon Siew schedules above differ by drivetrain and cooling, not by brand:
- chain bikes get 500 km chain lubrication;
- CVT scooters get a drive belt (24k) and final-drive oil (2 years) instead;
- only liquid-cooled models have a coolant row (3 years);
- the air-cooled Wave Alpha has none.

## 3. Owner struggles

### 3.1 Proving service history at resale

- **Odometer tampering is the backdrop.**
  - Industry insiders claimed "more than half" of used cars could have altered mileage, and an influencer put it at 70% of dealers. Both are unverified claims.
  - Buyers are told to "ask for full service records, including tyre replacements, because they will record mileage".
  - Carsome says its 175-point inspection cross-checks service history.

  [The Star, Aug 2025](https://www.thestar.com.my/news/nation/2025/08/12/mileage-fraud-in-used-cars), [Carz](https://carz.com.my/2025/08/odometer-tampering-still-rife-in-local-used-car-market), [RinggitPlus](https://ringgitplus.com/en/guides/how-to-check-a-used-cars-real-mileage-before-you-buy/) **[secondary]**
- **A car without records is slower to sell and may sell for less.** Accepted proof includes service-book stamps, workshop invoices and oil-change receipts. [Motorist.my](https://www.motorist.my/article/5858/why-full-service-record-cars-sell-faster-in-malaysia) **[secondary]**
- **Service records often sit with the dealer, not the owner.**
  - On a used-BMW thread, a forum user says there's "no service record booklet. You'll need to get it from the service center", and "they'll not release it unless you are the owner". [Lowyat, Oct 2019](https://forum.lowyat.net/topic/4856028/all) **[community]**
  - For a lost booklet, Perodua's FAQ sends owners to an authorised centre. [Perodua FAQ](https://www.perodua.com.my/faq.html)
- **Puspakom:** a private car changing hands needs an ownership-transfer inspection, B5, now called MV15 (RM30; motorbikes exempt). A hire-purchase-financed purchase also needs a B7. Private cars have no periodic inspection. **E-hailing cars need a yearly inspection once they're 3 years old.** [Paultan, May 2026](https://paultan.org/2026/05/12/puspakom-inspections-explained-every-type-when-you-need-them-what-they-cost-and-what-they-check/) **[secondary]**, [malaysia.gov.my](https://www.malaysia.gov.my/en/categories/transportation/vehicle-services/vehicle-buying--selling)

### 3.2 Forgetting what's due, and renewals

- **No windscreen sticker since 2023:** road tax went digital (e-LKM in MyJPJ) on 10 February 2023. Renewals are digital-only for Malaysian-owned private vehicles from 1 February 2026. [Paultan](https://paultan.org/2023/02/10/no-longer-mandatory-to-display-road-tax-on-car-from-feb-10-show-e-lkm-on-your-phone-app-instead-loke), [Malay Mail](https://malaymail.com/news/malaysia/2026/01/27/final-call-for-physical-road-tax-renew-at-post-office-before-full-digital-switch-on-feb-1/206939)
- **Insurance first:** renewing road tax requires active insurance. [malaysia.gov.my](https://www.malaysia.gov.my/en/categories/transportation/vehicle-license/renewing-motor-vehicle-licenses-road-tax)
- **What skipping service costs:** a 2019 Axia was never serviced and its camshaft broke at about 79,600 km, with no warranty claim possible. [Paultan, 2022](https://paultan.org/2022/11/14/perodua-axia-2019-tak-servis-tukar-minyak-enjin-sejak-beli-hingga-79600-km-sampai-patah-camshaft/) **[secondary]**
- **Lapsed owners are common enough for a campaign.** From 30 March to 30 June 2026, Proton ran a "Fresh Start" service campaign, from RM120. It targeted 2018–21 cars more than a year without a service. [Carz](https://www.carz.com.my/2026/03/proton-wants-to-forgive-your-service-sins-from-rm120) **[secondary]**
- **Search gap:** no Malaysia-specific source on forgetting service-due stickers surfaced.

### 3.3 Warranty, authorised centres vs bengkel, and trust

- **Official warranty conditions:**
  - Perodua's FAQ says servicing at a non-authorised centre voids the warranty, and that failing to service on time "could void the vehicle's warranty policy". It also says: "You cannot claim the free service (labour) if you fail to service your vehicle on time." [Perodua FAQ](https://www.perodua.com.my/faq.html)
  - Honda's lists end free service for owners who miss the schedule. [Honda Civic PDF](https://honda.com.my/doc/maintenance/2177)
  - Hong Leong Yamaha's free service applies only to bikes that keep to the schedule, per the search-engine excerpt of [its FAQ](https://www.yamaha-motor.com.my/frequently/), which now returns 404.
- **Government view:**
  - MyCC (2021) found that warranties tied to the maker's own network "may possibly prevent or limit competition". Some owners were asked to sign letters accepting a voided warranty. [Paultan](https://paultan.org/2021/10/07/using-only-official-services-centres-to-preserve-car-warranties-limits-competition-mycc)
  - In July 2026 KPDN said it is studying a right-to-repair framework. In the meantime, outside servicing during the warranty "could cause the warranty to be voided". [Carz](https://www.carz.com.my/2026/07/can-you-service-your-car-outside-official-service-centres-kpdn-proposes-right-to-repair-law?amp=1)
- **Overcharging:**
  - FOMCA "receives complaints on overcharged repairs at workshops constantly", mostly at smaller workshops. It names unnecessary replacements, inflated labour and refusing to show the replaced parts. Its advice is to keep written quotes and receipts. [The Star, Apr 2026](https://www.thestar.com.my/news/nation/2026/04/30/fomca-ask-for-repair-quotes-to-avoid-being-taken-for-a-ride)
  - Workshops must give a written statement (new, used or recon parts, plus a guarantee) before work starts, under the Consumer Protection (Disclosure of Workshop Information) (Amendment) Regulations 2022, enforced from July 2023. A Raub workshop was fined RM4,000. [Carz](https://www.carz.com.my/2024/4/raub-workshop-fined-rm4000-for-not-providing-written-statement-prior-to-repair-work?amp=1)
  - Dealers overcharge too: an RM879.20 charge for a 10,000 km dealer service was disputed. [The Rakyat Post](https://www.therakyatpost.com/news/malaysia/2025/01/14/local-cars-10000km-service-costs-nearly-rm900-owner-accuses-dealership-of-overcharging/) **[secondary]**
  - Forum users are split. Some say dealer and bengkel costs are similar, while others move to a bengkel for better oil and shorter waits. [Lowyat](https://forum.lowyat.net/topic/5242729/all) **[community]**

### 3.4 High-mileage gig use and cost pressure

- **Riders depend on it:** half of the p-hailing riders surveyed rely on gig work full-time. [NST, Oct 2026](https://www.nst.com.my/amp/news/nation/2026/10/1545136/half-p-hailing-riders-rely-gig-work-full-time-survey-finds)
- **Upkeep cuts into pay:** riders set aside money for bike upkeep, which comes out of their earnings. [The Sun](https://thesun.my/news/malaysia-news/news-malaysia-news-riders-share-struggles-without-safeguards-bh14754225/)
- **Service subsidies:** Melaka is subsidising 20–30% of servicing costs for over 3,000 p-hailing riders at appointed workshops. [Paultan, Sep 2026](https://paultan.org/2026/09/02/melaka-state-govt-to-subsidise-motorcycle-servicing-for-over-3000-p-hailing-riders-says-chief-minister/)
- **Grab's guidance:** Grab tells drivers to service every 10,000 km or 6 months. [Grab](https://www.grab.com/my/blog/driver/road-safety-tips)
- **Mileage data gap:** I found no survey of monthly mileage. One anecdotal driver reached 300,000 km on a Civic. [The Rakyat Post](https://www.therakyatpost.com/news/malaysia/2025/08/07/25-year-old-malaysian-grab-driver-makes-rm9000-monthly-with-honda-civic-working-14-hours-daily/) **[secondary]**
- **Fuel (BUDI95):** RON95 costs RM1.99/l for citizens with a licence, from 30 September 2025, up to a monthly ceiling. The ceiling is 300 l, restored from 200 l on 1 September 2026. A higher ceiling for full-time e-hailing drivers was under discussion. [MOF](https://mof.gov.my/portal/en/news/press-citations/malaysians-eligible-for-300l-ron95-petrol-a-month-at-rm1-99-mof), [Malay Mail, Sep 2026](https://www.malaymail.com/amp/news/malaysia/2026/09/03/budi95-fuel-quota-back-to-300-litres-how-will-this-affect-motorists/233579)
- **Multiple vehicles per household:** I found no source. Not verified.

## 4. Implications for Lejar

Compared against `CAR_TEMPLATE` and `MOTORBIKE_TEMPLATE` in `src/lib/templates.ts`.

**Car template: differs**
- **Coolant 40k / 24 mo:** most makers are far longer.
  - Proton: 60k / 36 mo.
  - Toyota: first at 160k.
  - Honda: 200k / 120 mo.

  60k / 36 mo would be a less wrong default.
- **Spark plugs 40k / 24 mo:** matches Proton and the older Vios. Perodua, Honda and current Toyota use iridium plugs at 100k.
- **ATF/CVT 40k / 24 mo:** matches Perodua and Honda. Proton is 60k; Toyota 80–100k.
- **Brake fluid null / 24 mo:** matches Toyota (24 mo). Perodua sets 40k km. Honda sets 60k / 36 mo.
- **Oil filter 10k / 6 mo:** Honda City is 20k / 12 mo. The others match.
- **Air filter and cabin filter 20k / 12 mo:** most makers are 30–40k.

**Car template: missing**
- No maker schedules battery, brake pads, tyres, alignment or aircond by distance. They're real recurring costs (§1.2), and the Categories already exist (Battery, Brakes, Tyres).
- Fuel filter (Toyota 80k, Honda 140k) and timing belt (older Proton) apply only to some models. They fit as owner-added items rather than defaults.

**Motorbike template: differs**
- **Engine oil 3k / 3 mo:** matches Yamaha and local practice. Honda says 6k km or yearly.
- **Oil filter 6k / 6 mo:** Honda kapcai, RS150R and Vario have no replaceable filter, only a strainer cleaned every 12k. Owners of those bikes would see a false reminder.
- **Drive chain/belt 1k / 1 mo:** this merges two different things.
  - The chain needs lubricating every 500 km. That's too frequent to be worth a reminder; it's a riding habit.
  - The belt needs replacing at 24k km on a scooter.

  Splitting it into "Drive belt" (scooters, 24k) and "Chain & sprocket" (replace on wear) would fit better.
- **Coolant 20k / 24 mo:** Honda and Yamaha both say 3 years, with no km figure.
- **Spark plug 10k / 12 mo:** Honda is 12k km, with no time limit.

- **Chain & sprocket replacement (added after review, Malaysian sources only):** no maker gives a km figure; Honda and Yamaha say replace on wear, with both sprockets.
  - [Pandu Laju](https://pandulaju.com.my/apanakbuat-tip-mudah-penjagaan-rantai-dan-sproket-motosikal/): about 25,000 km, depending on riding. **[secondary]**
  - [Lazada Auto MY](https://auto.lazada.com.my/signs-of-worn-or-rusty-lc135-sprocket-set-and-when-to-replace-20260807/): 15,000–25,000 km for a well-kept set; [chain alone](https://auto.lazada.com.my/when-is-the-right-time-to-replace-a-motorcycle-chain-recognize-signs-of-wear-and-damage-my/) 15,000–20,000 km cared for, 5,000–8,000 km neglected, up to 30,000 km for O-ring. **[secondary, retailer]**
  - [GIVI Malaysia](https://givi.com.my/?p=6454): lube every 500–600 km. **[secondary]**

  The template uses 20,000 km, no month limit: below the most-quoted 25,000 km because kapcai chains are often cheap and gig riders wear them fast.

**Motorbike template: missing**
- Air filter: Honda 18k.
- Final drive / gear oil: scooters, 2 years.
- Brake shoes/pads and tyres: inspection items.

**Struggles that map to features**
- **Resale proof (§3.1):** Lejar already keeps receipt photos and odometer readings per Service, which is what buyers are told to ask for. A shareable read-only service history (link or PDF) for a buyer would turn that into resale value. Data export exists but is for the owner, not a buyer.
- **Warranty conditions (§3.3):** free labour and the warranty hinge on *on-time* service at an authorised centre. Possible additions:
  - a warning when a scheduled service is overdue while Warranty until is still in the future;
  - recording whether a Service was at an authorised centre.
- **Overcharging (§3.3):** FOMCA's advice is to keep quotes and receipts, which receipt photos already cover. Per-line prices over time would let owners compare one workshop with another.
- **Renewals (§3.2):** road tax and insurance are already Renewals. E-hailing cars 3 or more years old need a yearly Puspakom inspection, which could be a third Renewal kind.
- **High mileage (§3.4):** a "severe / gig use" option could halve the oil intervals (Toyota's 5k oil-only service; Yamaha's 3k). It would serve p-hailing riders and e-hailing drivers, whose schedules come due by km long before months.
- **Floods (§1.3):** no maker schedule covers flood damage. Nothing found suggests a schedule feature here, beyond letting a Service record a flood clean-up.
