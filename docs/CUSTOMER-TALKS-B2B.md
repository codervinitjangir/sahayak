# B2B mein kya kya kar sakte hain + logon se baat karne ki script

**Date:** 2 December 2026. **Language:** Hinglish, taaki baat karte waqt seedha padh sako.
**Facts ka source:** [B2B-PIVOT-RESEARCH](B2B-PIVOT-RESEARCH-2026-11-26.md) aur [TOP-5-PLAN](TOP-5-PLAN-2026-11-30.md). Jo cheez verify nahi hui, uske aage *(unverified)* likha hai.

**Is baar ka rule:** pehle 10 logon se baat karo, phir build karo. Jo bolein, likho, chahe "no" hi kyun na ho.

---

## Part A: B2B mein kaun kaun customer ho sakta hai?

| # | Customer | Hum unhe kya de sakte hain | Kitna mushkil | Kab |
|---|---|---|---|---|
| 1 | **Chhoti delivery / rental scooter fleets** (20-200 scooters) | Fleet + Proof: breakdown ka time record, price approval, photo proof | Aasaan: owner khud decide karta hai | **Abhi** |
| 2 | **Cab fleet owners** (20-500 cars) | Same, plus downtime report | Medium: price ko lekar sensitive hote hain | Abhi / jaldi |
| 3 | **College / company transport** (buses, hired cabs) | Breakdown record, vendor ke bill ka proof | Aasaan tak pahunchna, chhota customer | **Abhi** (sabse aasaan pehli meeting) |
| 4 | **Self-drive rental** (local operators) | Customer phans jaaye toh turant help, saath mein proof | Medium | Jaldi |
| 5 | **Naye EV brands / dealers** (chhoti 2W/3W companies jinka apna network nahi) | Unke customers ke liye regional roadside partner | Medium: unke current vendor ko replace karna padega | 3-6 mahine baad |
| 6 | **RSA companies** (TVS Auto Assist, Allianz, Europ, Global Assure, ReadyAssist, Roadzen) | Bengaluru mein unka local partner (ASP) ban sakte hain, ya apna software license de sakte hain | Medium | 3-6 mahine baad |
| 7 | **Insurance companies** | Claim ke liye proof aur evidence, roadside help (Part B dekho) | **Bahut mushkil**: tender, 10 saal ka experience, pan-India coverage | Seedha baad mein; abhi sirf baat aur seekhna |
| 8 | **Used-car platforms** (warranty bechne wale) | Warranty claim ke repair ka proof | Mushkil | Baad mein |
| 9 | **Vehicle loan companies (NBFC)** | Gaadi ki halat aur repair history | Mushkil, aur use case abhi clear nahi | Baad mein |

**Sabse pehle:** 1 aur 3. Yahan decision lene wala ek hi banda hota hai aur woh is mahine haan bol sakta hai.

### Har customer kaise paise dega? (abhi sab test karna hai)
- **Fleet:** har scooter ka ek fixed amount har mahine, ya har breakdown ka fee, ya dono ka mix. Price fleet owners se baat karke tay karo; apne mann se mat bolo.
- **RSA company:** har job ka amount (hum unke liye kaam karenge).
- **Insurer:** har claim pe proof ka fee, ya har policy pe roadside ka rate *(dono abhi sirf soch hai)*.

---

## Part B: Insurance waalon ke saath kya kar sakte hain?

### Pehle sach jaan lo
- Bade insurers roadside help **tender** se lete hain. New India Assurance ke 2020 tender mein **10 saal ka RSA experience**, 3 saal ki ITR, call centre, 24x7 aur pan-India cities maangi gayi thi. **Hum abhi qualify nahi karte.**
- Roadside help add-on aamtaur pe **sirf comprehensive policy** ke saath milta hai, aksar **5 saal se purani gaadi ko nahi**, aur limit hoti hai (lagbhag saal mein 4 baar, 25-50 km towing).
- Insurer ko poore India ka promise chahiye. Sirf Bengaluru ka network unke kaam ka nahi.

### Toh hum kya de sakte hain? (5 ideas, sabse realistic pehle)

| # | Idea | Insurer ko kya fayda | Hamare paas kya hai | Kya chahiye |
|---|---|---|---|---|
| 1 | **Repair proof for claims:** garage mein ya roadside pe repair ki photo jisme live code ho | Fake ya double bill pakadna aasaan. IRDAI ka fraud framework 1 April 2026 se laagu hai, aur common repair shops motor claims mein red flag maane jaate hain | Proof ka engine bana hua hai | Garage flow, insurer ka format, aur legal check |
| 2 | **Accident ki pehli khabar (FNOL):** accident ki jagah se time, photos aur location, turant | Claim jaldi shuru hota hai aur fraud kam hota hai | Photo, time aur job history ka system | Accident flow (abhi nahi bana) |
| 3 | **Claim ke liye clean tow** network garage tak | Gaadi sahi garage pahunchti hai, photos ke saath | Towing aur tow photos (ADR-042) | Tow partners, garage list |
| 4 | **Bengaluru mein local roadside partner** (RSA company ke through, insurer seedha nahi) | Insurer ke vendor ko local capacity milti hai | Dispatch engine, partners | Partners ki ginti, 24x7 support |
| 5 | **Fleet ka data → insurance discount** *(future)* | Kam breakdown aur accident wali fleet ka kam premium | Fleet report | Kaafi data, aur insurer ka interest |

**Baat kisse karein?**
- **Digital insurers** (Acko, Digit, Zuno, Navi): PSU se tez chalte hain *(unverified, baat karke pata karo)*.
- **Insurtech / RSA companies** (Roadzen New India ka RSA program chalata hai; Global Assure, Europ).
- **Surveyors aur insurance agents**: yeh roz claims dekhte hain. Inse sabse zyada seekhne ko milega, aur yeh milte bhi aasaani se hain.
- **Claims ya fraud team** ke log (LinkedIn pe).

**Aaj insurer ko kya bolna hai:** "Hum abhi aapko bechne nahi aaye. Samajhna hai ki claims mein proof aur fraud ki asli problem kya hai." Seedha "humara product kharido" mat bolna.

### Insurance ke liye mat bolna
- "Humara proof court mein maana jayega." Nahi maana jayega: lawyer ne check nahi kiya, aur certificate pe expert ka sign chahiye hota hai.
- "IRDAI yeh maangta hai." Nahi maangta.
- Koi bhi fraud ka crore wala number. Indian fleets ke fake repair ka koi independent number nahi mila.

---

## Part C: Baat karne ke rules (sabke liye)

1. **Pehle unki kahani, baad mein demo.** Demo pehle dikhaya toh log polite ho jaate hain aur tumhe kuch nahi seekhne ko milta.
2. **Pichli baar kya hua, yeh pucho.** "Pichle mahine kya hua?" sahi hai; "Kya aap use karenge?" galat hai.
3. **Answer suggest mat karo.** "Bill mein fraud hota hoga na?" galat hai. "Pichla bill kaisa tha?" sahi hai.
4. **Saboot maango:** "Ek purana bill dikha sakte ho?" Asli bill sabse bada saboot hai.
5. **"Nice idea" ka matlab no hai.** "Baad mein call karna" bhi no hai. Haan tabhi maano jab naam, date aur amount mile.
6. **Kam bolo, zyada suno.** 70% woh bolein.
7. **Har call ke 10 minute ke andar notes likho** (Part E ka template).
8. **Imaandar raho:** "Yeh student project hai, abhi koi customer nahi hai." Isse log zyada khul ke bolte hain.
9. Jahan ho sake, do log jao: ek baat kare, ek likhe.

---

## Part D: Scripts

### D1. Fleet owner (scooter ya cab fleet), 20 minute

**Shuruaat (1 minute)**
> "Namaste, main ___ hoon, ___ college se. Hum roadside breakdown pe ek project bana rahe hain. Aapko kuch bechne nahi aaye; 15-20 minute samajhna hai ki aapki fleet mein breakdown kaise handle hota hai. Jo bhi bataoge, sach sach likhenge. Theek hai?"

**Part 1: Unki kahani (10 minute, demo band)**
1. "Aapke paas kitni gaadiyan hain? Kaunsi type ki? Chalata kaun hai, aapke riders ya bahar ke log?"
2. "Pichle mahine kitni baar koi gaadi raaste mein ruki?"
3. "**Sabse latest wali** ke baare mein batao: rider ne kisko call kiya, gaadi kitni der mein dobara chali?"
4. "Repair ka price kisne decide kiya? Paise kisne diye, aur kaise: cash, UPI ya account?"
5. "Bill mila tha? Ek dikha sakte ho?"
6. "Kabhi aisa hua ki bill galat laga, ya ek hi part do baar badla?" (Yahan answer suggest **mat** karna. Agar "nahi, sab theek hai" bolein, toh woh bhi likho. Yeh sabse important answer hai.)
7. "Aapke apne fixed mechanics hain? Kitne? WhatsApp use karte hain?"
8. "Rider aur mechanic ke beech kabhi jhagda ya shak hua? Pichli baar kya hua tha?"
9. "Aaj koi software use karte ho? Har gaadi ka kitna dete ho?"
10. "Breakdown ki wajah se aapka sabse bada nuksaan kya hota hai: rider ka din, delivery, ya repair ka kharcha?"

**Part 2: Demo (5 minute)**
- Live site kholo: https://yoursahayak.pages.dev
- Breakdown dikhao, phir manager ke paas aayi price request. Pucho **"Aap yahan kya karte?"** aur chup raho.
- Proof dikhao: purani photo refuse hoti hai, live code wali accept.
- Report dikhao.

**Part 3: Commitment (4 minute)**
1. "Isme se kaunsi cheez aap kal se use karte? Kaunsi kabhi nahi?"
2. "Aapke mechanic photo lene ke liye link kholenge? Kya main ek mechanic se abhi baat kar sakta hoon?"
3. Price ke chaar sawaal, har scooter har mahine:
   - "Kitne pe yeh **bahut mehnga** lagega?"
   - "Kitne pe **achha deal**?"
   - "Kitne pe itna **sasta** ki shak hoga?"
   - "Kitne pe **sochna padega**?"
4. "Kya aap **10 scooters pe 30 din ka pilot** karenge? Kab se shuru karein, aur kitna amount?"

**Band karte waqt:** "Kya aap kisi aur fleet owner ko jaante ho jisse hum baat kar sakein?" Har baat se ek naya contact maango.

### D2. Fleet manager ya hub supervisor (roz ka kaam dekhne wala), 15 minute
1. "Rider ka scooter rukta hai toh aapko kaise pata chalta hai? Call, WhatsApp ya app?"
2. "Pichle hafte ka ek case batao, shuru se end tak."
3. "Mechanic kaise dhundhte ho? Fixed log hain ya jo mil jaaye?"
4. "Price aap approve karte ho ya rider khud de deta hai? Baad mein paise kaise milte hain?"
5. "Kaam hua ya nahi, yeh kaise pata karte ho?"
6. "Mahine ke end mein owner ko kya report dete ho? Ek dikha sakte ho?"
7. "Sabse zyada time kis kaam mein jaata hai?"
8. Demo ka manager screen dikhao: "Isse aapka kaunsa kaam kam hoga? Kya cheez fazool hai?"

### D3. Delivery rider, 10 minute (hub ke bahar, break time mein; chai offer karo)
1. "Aakhri baar gaadi kab ruki thi? Kya hua tha?"
2. "Kisko call kiya? Kitna wait kiya?"
3. "Paise kisne diye? Kabhi apni jeb se diye? Wapas mile?"
4. "Us din kitni kamai gayi?"
5. "Manager ne kya kaha?"
6. Code wala screen dikhao: "Mechanic ke saamne yeh phone dikhana aapke liye mushkil hoga? Data hota hai phone mein?"

Rider ka **naam mat likho**. Bas "Rider 1, Koramangala hub" jaisa likho.

### D4. Mechanic ya puncture shop, 10 minute
1. "Din mein kitne roadside call aate hain? Kahan se: direct, fleet ya app se?"
2. "Fleet ke kaam ka paisa kaise aur kab milta hai? Kabhi ruka?"
3. "Kabhi kisi ne aapke bill pe shak kiya? Phir kya hua?"
4. "Phone pe photo lena aur ek link pe bhejna: kitna time lagega? Koi problem?"
5. Proof dikhao: "Rider ke phone ka code photo mein lena padega. Yeh chalega, ya irritate karega?"
6. "Agar isse paise jaldi aur bina jhagde milein, toh karoge?"

**Dhyaan:** mechanic ko yeh nahi lagna chahiye ki hum use chor samajh rahe hain. Bolo: "Yeh aapko bachata hai. Photo saboot hai ki aapne kaam kiya."

### D5. Insurance surveyor ya agent, 20 minute (seekhne ke liye, bechne ke liye nahi)
> "Hum student hain, vehicle repair proof pe kaam kar rahe hain. Aap roz claims dekhte ho, isliye samajhna hai ki asli problem kahan hai."
1. "Ek normal motor claim mein aap kya kya check karte ho? Photos, bills, garage?"
2. "Sabse common fraud ya galti kya dikhti hai? Ek example batao, naam ke bina."
3. "Purani ya kisi aur gaadi ki photo kabhi aayi? Kaise pakdi?"
4. "Garage ke bill pe kab shak hota hai?"
5. "Accident ke baad pehli khabar kaise aati hai? Usme kya missing hota hai?"
6. "Photo mein time aur jagah ka saboot ho, toh aapka kaam kitna aasaan hoga? Ya koi fark nahi padega?"
7. "Is cheez ka decision kaun leta hai, aur kisse baat karni chahiye?"
8. Proof dikhao: "Aapke hisaab se isme kya kami hai?"

### D6. Insurance company (claims, fraud ya partnerships team), 20 minute
**Pehle:** LinkedIn pe chhota message:
> "Hi, we are students building tamper-evident repair photos (a live code from the customer's phone must appear in the repair photo). Not selling yet; we want 15 minutes to understand how your claims team checks repair evidence. Happy to show a 2-minute demo."

**Call mein:**
1. "Repair ya roadside claims mein sabse zyada paisa kahan leak hota hai?"
2. "Aap abhi photo ya bill kaise verify karte ho? Koi vendor ya tool use karte ho?"
3. "IRDAI ka fraud framework aane ke baad kya badla?"
4. "Roadside help vendor kaise choose karte ho? Ek chhoti local company kis tarah aapke saath kaam kar sakti hai: RSA vendor ke through, ya pilot?"
5. "Agar humare paas Bengaluru ka 3 mahine ka data ho (arrival time, proof ka rate), toh kya ek chhote pilot pe baat ho sakti hai? Kya data chahiye hoga?"
6. "Kis format mein evidence aapke system mein jaata hai?"

**Haan ka matlab:** ek next meeting ya pilot ki shartein. "Interesting" haan nahi hai.

### D7. RSA company (TVS Auto Assist, Global Assure, ReadyAssist, Europ), 15 minute
1. "Bengaluru mein aapke local partners kaise kaam karte hain? Har job ka kitna milta hai, aur kitne din mein?"
2. "Partner kaise choose karte ho? Kya documents aur kya SLA chahiye?"
3. "Aapke partners ka kaam verify kaise hota hai? Fake job ki problem hoti hai?"
4. "Agar hum partner banein, toh pehle kya dikhana hoga?"
5. "Kya aap aisa software (dispatch, proof) kisi aur se lete ho?"

### D8. College ya company transport office, 15 minute (sabse aasaan pehli meeting)
1. "Kitni buses ya cabs hain? Apni hain ya vendor ki?"
2. "Pichle semester mein kitni baar gaadi raaste mein kharab hui? Kya hua tha?"
3. "Vendor repair ka bill kaise deta hai? Aap check kaise karte ho?"
4. "Kabhi koi bill ya delay pe jhagda hua?"
5. "Ek mahine ka free pilot, 5 gaadiyon pe: kya aap allow karoge? Kisse permission leni hogi?"

### D9. EV brand ya dealer, 15 minute
1. "Aapke customers ki gaadi raaste mein rukti hai toh help kaun deta hai? Apna team ya koi vendor?"
2. "Sabse common problem kya hoti hai: puncture, battery ya electrical?"
3. "Customer complaints sabse zyada kis baat pe aati hain?"
4. "Bengaluru mein local partner change karne ke liye aapko kya chahiye?"

---

## Part E: Notes template (har baat ke baad bharo)

| Field | Bharo |
|---|---|
| Date, time, jagah | |
| Kaun (role; naam sirf permission ho toh) | |
| Type (fleet owner, manager, rider, mechanic, surveyor, insurer, RSA, college, EV) | |
| Gaadiyan / scale | |
| Pichla breakdown ya claim ki kahani | |
| Galat bill ka example (₹, kab) ya "koi nahi" | |
| Unke apne words mein sabse badi problem | |
| Kya pasand aaya / kya fazool laga | |
| Price ke chaar answers | |
| Commitment (pilot / next meeting / koi nahi) | |
| Naya contact mila? | |
| Hum kya galat soch rahe the? | |

**Score sheet:** saari baatein ek table mein rakho (purana format: [OWNER-INTERVIEW-SCRIPT](sahayak-fleet/OWNER-INTERVIEW-SCRIPT.md)). Presentation mein dikhao: "10 logon se baat ki, X ne yeh bola." Real data judges ko sabse zyada pasand aata hai.

---

## Part F: Log kahan milenge (Bengaluru)

| Kaun | Kahan dhundho |
|---|---|
| Delivery riders aur hub managers | Koramangala, HSR, Indiranagar mein dark stores ke bahar (dopahar 3-5 baje kam rush hota hai) |
| Scooter rental | Google Maps pe "bike rental" / "EV scooter rental"; chhote operators ko call ya visit karo |
| Cab fleet owners | Airport taxi stands, "cab fleet owner" WhatsApp ya Facebook groups, travel agencies |
| Mechanics | Har area ki puncture ki dukaan, EV service centres |
| Surveyors / agents | Policybazaar ya insurance agent offices, family ya dost ke contacts, LinkedIn pe "motor surveyor Bengaluru" |
| Insurers / RSA | LinkedIn: "claims manager", "fraud analytics", "partnerships"; company careers pages pe team names |
| College transport | Apne college ka transport ya admin office |

**Target is hafte:** 5 fleet owners ya managers, 5 riders, 3 mechanics, 2 surveyors, aur kam se kam 1 insurer, RSA company ya college transport office.

---

## Part G: Baad mein kya decide karna hai

| Kya suna | Kya karna |
|---|---|
| 10 mein se 3+ fleet owners pilot ke liye haan (naam, date, amount ke saath) | Pilot shuru karo; teammate mobile screens banaye (UI-PLAN) |
| Bill theek hai, par accident aur claim mein dikkat hai | Accident proof ko main bana do; surveyors se aur baat karo |
| Bill mein dikkat hai, par mechanics link nahi kholenge | Manager ya rider mechanic ki jagah photo bheje; dobara test karo |
| Insurers ko proof mein interest hai | Ek sample evidence file banao jo unke format mein ho |
| Kisi ko problem nahi lagi | Imaandari se presentation mein bolo; direction badlo |

**Presentation mein yeh sab bolna:** kitne logon se baat ki, kya seekha, aur kya galat nikla. Imaandar data koi bhi fancy feature se zyada score karta hai.
