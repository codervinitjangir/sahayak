import sys
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table,
                                TableStyle, KeepTogether)

OUT = sys.argv[1]
ss = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=ss["Title"], fontSize=19, spaceAfter=4, alignment=0)
SUB = ParagraphStyle("SUB", parent=ss["Normal"], fontSize=9.5, textColor=colors.HexColor("#555555"), spaceAfter=10)
H2 = ParagraphStyle("H2", parent=ss["Heading2"], fontSize=13.5, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#1f3a5f"))
H3 = ParagraphStyle("H3", parent=ss["Heading3"], fontSize=11, spaceBefore=8, spaceAfter=4)
B = ParagraphStyle("B", parent=ss["Normal"], fontSize=10, leading=14, spaceAfter=4)
BL = ParagraphStyle("BL", parent=B, leftIndent=12, bulletIndent=2)
CELL = ParagraphStyle("CELL", parent=B, fontSize=9.2, leading=12, spaceAfter=0)
CELLB = ParagraphStyle("CELLB", parent=CELL, fontName="Helvetica-Bold")
NOTE = ParagraphStyle("NOTE", parent=B, fontSize=9, textColor=colors.HexColor("#666666"))

def p(t): return Paragraph(t, B)
def bullets(items): return [Paragraph(i, BL, bulletText="•") for i in items]

def table(rows, widths, header=True):
    data = [[Paragraph(c, CELLB if (header and r == 0) or (not header and ci == 0) else CELL)
             for ci, c in enumerate(row)] for r, row in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    st = [("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#bbbbbb")),
          ("VALIGN", (0, 0), (-1, -1), "TOP"),
          ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]
    if header:
        st.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8eef6")))
    else:
        st.append(("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f3f3f3")))
    t.setStyle(TableStyle(st))
    return t

W = A4[0] - 36 * mm
s = []
s.append(Paragraph("Sahayak: Cold Call Notes (Round 1)", H1))
s.append(Paragraph("Mechanics aur two-wheeler rental / fleet owners se baat. Compiled: 2 December 2026. "
                   "Script aur template: docs/CUSTOMER-TALKS-B2B.md (Part D4, D1, Part E).", SUB))

s.append(Paragraph("1. Short mein kya mila", H2))
s += bullets([
    "<b>Mechanic ka range chhota hai aur har jagah alag:</b> ek ne 2-3 km bola, doosre ne 8-10 km.",
    "<b>Pricing ka koi standard nahi:</b> ek mechanic normal repair ke upar Rs 200-300 extra leta hai on-site aane ka; "
    "doosre ka minimum Rs 700 hai, gaadi theek ho ya na ho.",
    "<b>Har mechanic on-site nahi aata.</b> Sirf kuch mechanics spot pe aate hain.",
    "<b>Towing mechanic khud karta hai:</b> gaadi spot pe nahi bani toh woh use apne garage/store tak le jaate hain.",
    "<b>Rental waale breakdown ka kharcha zyada tar rider pe daalte hain.</b> Kuch ne seedha mana kar diya; "
    "kuch mechanic dete hain par fault kiska hai, uske hisaab se charge karte hain.",
    "<b>Ek garage ne insurance companies (unhone Tata, TVS bola) ke saath tie-up kiya hai</b> aur claim inspection bhi karte hain. "
    "Unke multiple stores aur 4 mechanics hain.",
])

s.append(Paragraph("2. Har call ke notes", H2))

s.append(Paragraph("Call M1: Mechanic (chhota, local)", H3))
s.append(table([
    ["Field", "Kya bola"],
    ["Type", "Mechanic"],
    ["Range", "Sirf 2-3 km ke andar service deta hai."],
    ["On-site charge", "Kaam ke hisaab se normal charge ke upar Rs 200-300 extra."],
    ["Towing", "Haan. Gaadi ko us jagah se lift karke apne garage tak le jaate hain."],
    ["Important point", "Sab type ke mechanics on-site nahi aa sakte; sirf kuch hi spot pe aate hain."],
    ["Date, jagah, naam", "Abhi likha nahi (bharna hai)."],
], [38 * mm, W - 38 * mm]))

s.append(Paragraph("Call M2: Mechanic / garage (bada setup, multiple stores)", H3))
s.append(table([
    ["Field", "Kya bola"],
    ["Type", "Mechanic garage, multiple stores"],
    ["Scale", "Total 4 mechanics. Aur bhi stores hain."],
    ["Range", "Around 8-10 km cover karte hain."],
    ["Minimum charge", "Rs 700 minimum, chahe gaadi theek ho ya na ho."],
    ["Extra charge", "Minor issue nikla toh Rs 700 ke upar extra."],
    ["Spot pe nahi bani toh", "Gaadi ko tow karke apne store laate hain, wahan fix karte hain (agar ho sake)."],
    ["Insurance tie-up", "Insurance companies ke saath tie-up (unke words: Tata, TVS). Jab claim aata hai toh "
                         "inspection ke liye bhi jaate hain. Exact company naam confirm karna hai "
                         "(jaise Tata AIG, TVS ka insurance arm)."],
    ["Woh kya target kar rahe hain", "Roadside repair, towing, insurance inspection, aur multiple stores se cover badhana."],
    ["Date, jagah, naam", "Abhi likha nahi (bharna hai)."],
], [38 * mm, W - 38 * mm]))

s.append(Paragraph("Calls R1+: Two-wheeler / scooty rental owners", H3))
s.append(p("Kitne rental owners se baat hui, yeh count likhna baaki hai. Jawab do group mein aaye:"))
s.append(table([
    ["Group", "Kya bola", "Rider pe asar"],
    ["A: mana kar diya", "Scooty raaste mein kharab hui toh fix karna rider ki zimmedari hai, "
                         "warna rider se extra charge hoga.", "Poora kharcha aur jhanjhat rider ka."],
    ["B: mechanic dete hain", "Mechanic bhej dete hain par extra charge lete hain. Technical fault hai toh "
                              "charge nahi; koi aur fault (rider ki wajah se) hai toh charge.",
     "Kaun pay karega, yeh is baat pe hai ki fault kiska hai."],
], [34 * mm, W - 34 * mm - 46 * mm, 46 * mm]))

s.append(Paragraph("3. Numbers ek jagah", H2))
s.append(table([
    ["", "Mechanic M1", "Mechanic M2"],
    ["Range", "2-3 km", "8-10 km"],
    ["On-site pricing", "Normal charge + Rs 200-300", "Rs 700 minimum (fix ho ya na ho) + minor issue ka extra"],
    ["Towing", "Haan, garage tak", "Haan, store tak"],
    ["Team", "Pata nahi", "4 mechanics, multiple stores"],
    ["Insurance kaam", "Nahi bataya", "Haan, claim inspection (Tata, TVS bola)"],
], [30 * mm, (W - 30 * mm) / 2, (W - 30 * mm) / 2]))

s.append(Paragraph("4. Sahayak ke liye iska matlab (hamari soch, unka statement nahi)", H2))
s.append(Paragraph("Yeh hamari interpretation hai. Har point ko agli calls mein test karna hai.", NOTE))
s += bullets([
    "<b>Range partner-wise alag hai.</b> Matching mein har partner ka apna service radius hona chahiye "
    "(2-3 km waala aur 8-10 km waala ek jaisa treat nahi ho sakta).",
    "<b>On-site vs sirf garage, aur towing hai ya nahi</b>, yeh partner ki capability honi chahiye, sab mechanic ek jaise nahi.",
    "<b>Price pehle se pata nahi hota</b> (Rs 200-300 extra se Rs 700 minimum tak). Upfront estimate aur "
    "manager approval ki value ho sakti hai. Test karo: kya rider/owner ko surprise bill mila kabhi?",
    "<b>Rental mein \"fault kiska hai\" se tay hota hai kaun pay karega.</b> Wahan jhagda ho sakta hai. "
    "Photo / proof wala feature isi jagah kaam aa sakta hai. Rental owners se poochna hai: pichli baar fault pe "
    "rider se behas hui thi kya?",
    "<b>M2 jaisa garage (multiple stores, towing, insurance inspection) achha pilot partner ya channel ho sakta hai</b>. "
    "Par yeh insurance inspection ke side mein competitor bhi ho sakta hai. Dono possibility check karni hai.",
    "<b>Jo rental waale sab rider pe daalte hain</b>, wahan rider hi customer ho sakta hai (B2C angle), owner nahi.",
])

s.append(Paragraph("5. Agli call mein kya poochna hai (jo is baar chhoot gaya)", H2))
s += bullets([
    "Har call ka date, area aur role likhna (naam sirf permission ho toh).",
    "Mechanic: din mein kitne roadside call aate hain, aur kahan se (direct, fleet, app)?",
    "Mechanic: towing ka alag charge kitna hai? Raat mein ya door ke liye kya rate hai?",
    "M2: insurance company ka exact naam, inspection ka kitna milta hai, aur kitne din mein payment aata hai?",
    "Rental: kitni scooters hain? Pichle mahine kitni baar breakdown hua? Sabse latest case kya tha?",
    "Rental: technical fault vs rider ki galti, yeh decide kaun karta hai aur kaise? Kabhi jhagda hua?",
    "Price ke chaar sawaal aur pilot ka sawaal (script D1 Part 3) abhi kisi se nahi pooche gaye.",
    "Har baat ke end mein ek naya contact maango.",
])

s.append(Paragraph("6. Recorded call: Rental owner (travel agency), 18 min", H2))
s.append(Paragraph("Poori detail, time ke hisaab se: docs/business/CALL-2026-12-02-rental-owner.md. "
                   "Yahan short version hai.", NOTE))
s.append(table([
    ["Field", "Kya bola"],
    ["Setup", "Travel agency, 6 cars + 4 bikes rent pe. Lagbhag 2 saal se."],
    ["Breakdown cover", "Sab gaadiyon pe insurance ka roadside assistance (RSA). Call karo, woh aata hai, "
                        "paas ka mechanic ya nearest service center."],
    ["Kitni baar hua", "\"Abhi tak ek bhi baar nahi hua.\" 2 saal mein ek baar battery low hui; "
                       "paas ka battery vendor khud aake battery badal gaya."],
    ["Sabse common wajah", "1) Battery. 2) Chooha petrol pipe kaat de, tab tow karke service center."],
    ["Bikes", "\"Bike mein kuch kharab hota hi nahi\": puncture ya accident. Time pe servicing se issue nahi aata."],
    ["Towing rate", "Bina insurance highway (Mysuru-Bengaluru): Rs 5,000-7,000. City 4-5 km: Rs 1,000-1,500 (approx)."],
    ["Competition", "Nearby mechanic search, GoMechanic, brand ka paid RSA, insurer RSA, highway toll-free number."],
    ["Unke sawaal", "Kya yeh chalega (gaadi saal mein kam kharab hoti hai)? Mechanic theek na kar paaye toh? "
                    "Insurer aapse tie-up kyun karega? Customer kahan se aayega, 1-2 case/mahina mein kamai? "
                    "Live tracking mehnga padega."],
    ["Unke ideas", "Bounce aur local mechanics se tie-up. B2C: pickup-drop servicing local mechanic se (bina GST, "
                   "updates ke saath; premium car waale nahi denge). Car wash add-on. Diagnosis visit, "
                   "battery wahin badlo, bada issue ho toh towing."],
    ["Commitment", "Pilot nahi. Bola: future mein update dena. Achha contact."],
], [38 * mm, W - 38 * mm]))
s.append(Paragraph("Hamari soch (test karni hai)", H3))
s += bullets([
    "Insurance RSA waala chhota car rental owner shayad customer nahi hai. Bade scooter fleets, riders, "
    "aur jinke paas RSA nahi hai, woh zyada sahi target ho sakte hain.",
    "Battery aur towing sabse zaroori partner skills lagti hain. Battery vendors bhi partner ho sakte hain.",
    "Insurer tie-up pe unka sawaal (\"woh aapse kyun karenge?\") ka jawab taiyaar karna hai.",
    "Call mein demo jaldi aa gaya aur kuch claims (\"10-20 mechanics\", GoMechanic) notes ya source se match "
    "nahi the. Agli call mein pehle unki kahani, aur sirf verified baat.",
])

doc = SimpleDocTemplate(OUT, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                        topMargin=16 * mm, bottomMargin=16 * mm,
                        title="Sahayak Cold Call Notes", author="Sahayak team")
doc.build(s)
print("ok")
