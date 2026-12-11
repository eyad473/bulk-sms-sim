#!/usr/bin/env python3
"""يولّد ملفات الاختبار الأربعة في /samples (يتطلب openpyxl)."""
import datetime as dt
import os
import random

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

random.seed(7)
OUT = os.path.join(os.path.dirname(__file__), "..", "samples")
os.makedirs(OUT, exist_ok=True)

FIRST = ["محمد", "أحمد", "محمود", "خالد", "إبراهيم", "يوسف", "عبد الله", "سامي", "رامي", "حسن", "عمر", "علي", "مصطفى", "فادي", "سعيد"]
FEM = ["فاطمة", "مريم", "آمنة", "خديجة", "سارة", "هدى", "رنا", "نور", "إيمان", "أسماء"]
FAM = ["أبو شمالة", "الحلبي", "النجار", "الأغا", "عياد", "شعث", "الفرا", "حمدان", "قديح", "البطش", "اللحام", "مهنا", "السقا", "عاشور", "الخطيب"]
AREAS = ["غزة - الرمال", "خانيونس - البلد", "رفح - تل السلطان", "دير البلح", "مخيم النصيرات", "جباليا", "بيت لاهيا", "الزوايدة"]


def name4():
    return f"{random.choice(FIRST + FEM)} {random.choice(FIRST)} {random.choice(FIRST)} {random.choice(FAM)}"


def phone(i):
    pre = random.choice(["059", "056"])
    return f"{pre}{random.randint(1000000, 9999999)}"


def ident():
    return str(random.choice([4, 8, 9])) + str(random.randint(10000000, 99999999))


def style_header(ws, row, cols):
    for c in range(1, cols + 1):
        cell = ws.cell(row=row, column=c)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="0F766E")
        cell.alignment = Alignment(horizontal="center", vertical="center")


# ───── 1) عناوين في الصف الأول ─────
wb = Workbook()
ws = wb.active
ws.title = "المستفيدين"
ws.sheet_view.rightToLeft = True
heads = ["الاسم", "رقم الجوال", "رقم الهوية", "المبلغ", "تاريخ الصرف", "العنوان", "ملاحظات"]
ws.append(heads)
style_header(ws, 1, len(heads))
special = [
    ("محمد أحمد علي النجار", "0599123456"),
    ("فاطمة يوسف حسن الحلبي", 599123457),                # رقم فقد الصفر الأول
    ("خالد سامي عمر الأغا", "+970 56 712 3456"),
    ("مريم علي محمود شعث", "٠٥٩٩١٢٣٤٥٨"),              # أرقام عربية هندية
    ("عبد الله رامي فادي عياد", "972-59-912-3459"),
    ("سارة مصطفى خالد الفرا", 970599123460),            # رقم كبير يظهر بصيغة علمية
    ("حسن عمر إبراهيم قديح", "0599123456"),            # مكرر
    ("هدى سعيد علي البطش", "12345"),                    # غير صالح
    ("يوسف محمد حسن اللحام", "0599111222 / 0567333444"), # رقمان في خلية
    ("رنا أحمد سامي مهنا", "082345678"),                # رقم أرضي
    ("علي محمود يوسف السقا", "۰۵۶۹۸۷۶۵۴۳"),             # أرقام فارسية
    ("نور خالد عمر عاشور", "9.70599E+11"),              # نص بصيغة علمية فقد دقته
]
base = dt.date(2026, 12, 15)
for i in range(40):
    if i < len(special):
        nm, ph = special[i]
    else:
        nm, ph = name4(), phone(i)
    amount = random.choice([250, 300, 450.5, 1200, 1500, 2750]) if i % 9 != 4 else None
    date = base + dt.timedelta(days=i % 5)
    ws.append([nm, ph, ident(), amount, date, random.choice(AREAS), "يرجى إحضار الهوية" if i % 7 == 0 else None])
    ws.cell(row=ws.max_row, column=5).number_format = "dd/mm/yyyy"
    if isinstance(ph, int) and ph > 10**11:
        ws.cell(row=ws.max_row, column=2).number_format = "0.00E+00"
ws.append([])
ws.append(["المجموع", None, None, "=SUM(D2:D41)"])
for col, w in zip("ABCDEFG", [28, 26, 14, 10, 14, 20, 22]):
    ws.column_dimensions[col].width = w
# ورقة ثانية بلا هواتف (لاختبار اقتراح الورقة)
ws2 = wb.create_sheet("ملخص")
ws2.append(["البند", "القيمة"])
ws2.append(["عدد المستفيدين", 40])
ws2.append(["الدفعة", "الثالثة"])
wb.move_sheet("ملخص", offset=-1)  # نجعلها الورقة الأولى لاختبار الاقتراح
wb.save(os.path.join(OUT, "1-headers-first-row.xlsx"))

# ───── 2) شعار وعنوانان فوق الجدول ─────
wb = Workbook()
ws = wb.active
ws.title = "كشف الدفعة"
ws.sheet_view.rightToLeft = True
ws.append(["جمعية الإغاثة الخيرية — غزة"])
ws.merge_cells("A1:G1")
ws.append(["كشف المستفيدين من المساعدات النقدية — الدفعة الثالثة 2026"])
ws.merge_cells("A2:G2")
ws.append([])
ws.append(["تاريخ الكشف:", "01/12/2026"])
ws.append([])
heads = ["م", "اسم رب الأسرة", "رقم الهوية", "جوال", "عدد الأفراد", "المبلغ (شيكل)", "المنطقة"]
ws.append(heads)
style_header(ws, 6, len(heads))
ws["A1"].font = Font(bold=True, size=16)
ws["A1"].alignment = Alignment(horizontal="center")
total = 0
for i in range(1, 61):
    amt = random.choice([300, 500, 700, 900])
    total += amt
    ph = phone(i) if i % 13 else None  # بعض الخلايا فارغة
    if i % 17 == 0:
        ph = int(ph[1:]) if ph else None  # رقم مخزن كعدد فقد الصفر
    ws.append([i, name4(), ident(), ph, random.randint(2, 11), amt, random.choice(AREAS)])
ws.append(["", "الإجمالي", "", "", "", total, ""])
wb.save(os.path.join(OUT, "2-logo-and-titles.xlsx"))

# ───── 3) خلايا مدمجة وعناوين من صفين ─────
wb = Workbook()
ws = wb.active
ws.title = "بيانات"
ws.sheet_view.rightToLeft = True
ws["A1"] = "سجل مواعيد الاستلام"
ws.merge_cells("A1:H1")
# صف عناوين رئيسي (2) وفرعي (3)
ws["A2"] = "م"; ws.merge_cells("A2:A3")
ws["B2"] = "بيانات المستفيد"; ws.merge_cells("B2:C2")
ws["B3"] = "الاسم"; ws["C3"] = "الهوية"
ws["D2"] = "بيانات التواصل"; ws.merge_cells("D2:E2")
ws["D3"] = "جوال"; ws["E3"] = "جوال بديل"
ws["F2"] = "الدفعة"; ws.merge_cells("F2:G2")
ws["F3"] = "المبلغ"; ws["G3"] = "الموعد"
ws["H2"] = "المنطقة"; ws.merge_cells("H2:H3")
style_header(ws, 2, 8); style_header(ws, 3, 8)
r = 4
k = 1
for area in ["رفح", "خانيونس", "دير البلح", "غزة"]:
    n = random.randint(4, 7)
    for j in range(n):
        alt = phone(k) if k % 3 == 0 else None
        main = phone(k) if k % 5 else None  # بعض الصفوف بلا جوال أساسي → "الأول المتوفر"
        if k == 6:
            main, alt = None, None
        ws.append([k, name4(), ident(), main, alt, random.choice([1000, 1250.75, 2000]), dt.datetime(2026, 12, 20 + j % 5, 10, 0), area])
        ws.cell(row=ws.max_row, column=7).number_format = "yyyy-mm-dd"
        k += 1
    ws.merge_cells(start_row=r, start_column=8, end_row=r + n - 1, end_column=8)  # المنطقة مدمجة رأسيًا
    r += n
wb.save(os.path.join(OUT, "3-merged-two-row-headers.xlsx"))

# ───── 4) CSV بترميز Windows-1256 وفاصل ; ─────
lines = ["الاسم;رقم الموبايل;المبلغ;ملاحظات"]
for i in range(25):
    lines.append(f"{name4()};{phone(i)};{random.choice(['150', '1,250.50', '980'])};{'دفعة أولى' if i % 2 else ''}")
lines.append("مستخدم تجريبي;+972 56-111-2233;75;رقم دولي")
with open(os.path.join(OUT, "4-windows-1256.csv"), "wb") as f:
    f.write(("\r\n".join(lines) + "\r\n").encode("cp1256"))

print("✓ samples:", sorted(os.listdir(OUT)))
