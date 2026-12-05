#!/usr/bin/env bash
# UHD QA: technical checks on the files written by export-qa.cjs.
#   scripts/qa/analyze-exports.sh <outdir>
# PDF: fonts embedded, text selectable, Unicode intact, no placeholder leaks, no blank pages.
# DOCX/XLSX: converted with LibreOffice (DOCX → PDF) and checked the same way; XLSX opened to catch corruption.
# Determinism: run 1 and run 2 must yield the same text (timestamps ignored).
set -u; OUT="$1"; cd "$OUT" || exit 2; mkdir -p conv; fails=0
note() { echo "$1"; [ "${1:0:4}" = FAIL ] && fails=$((fails+1)); }
for f in *.run1.docx; do soffice --headless --convert-to pdf --outdir conv "$f" >/dev/null 2>&1; done
for f in *.run2.docx; do soffice --headless --convert-to pdf --outdir conv "$f" >/dev/null 2>&1; done
for f in *.run1.xlsx; do soffice --headless --convert-to csv --outdir conv "$f" >/dev/null 2>&1 || note "FAIL $f: LibreOffice could not open"; [ -s "conv/${f%.xlsx}.csv" ] || note "FAIL $f: empty or unreadable workbook"; done
check_pdf() { # $1 pdf, $2 label, $3 native(1)/converted(0)
  local p="$1" l="$2" pages txt
  pdfinfo "$p" >/dev/null 2>&1 || { note "FAIL $l: not a valid PDF"; return; }
  pages=$(pdfinfo "$p" | awk '/^Pages:/{print $2}')
  [ "$3" = 1 ] && pdffonts "$p" | awk 'NR>2 && $(NF-4)!="yes"{bad=1} END{exit bad}' || { [ "$3" = 1 ] && note "FAIL $l: a font is not embedded"; }
  txt=$(pdftotext -layout "$p" - 2>/dev/null)
  [ "$(echo "$txt" | tr -d '[:space:]' | wc -c)" -gt 40 ] || note "FAIL $l: no selectable text"
  echo "$txt" | grep -qE 'undefined|NaN|\[object Object\]|null null|Invalid Date' && note "FAIL $l: placeholder leak: $(echo "$txt" | grep -oE 'undefined|NaN|\[object Object\]|null null|Invalid Date' | sort -u | tr '\n' ' ')"
  echo "$txt" | grep -q '�' && note "FAIL $l: replacement character (lost Unicode)"
  for ((i=1;i<=pages;i++)); do n=$(pdftotext -f $i -l $i "$p" - 2>/dev/null | tr -d '[:space:]\f' | wc -c); [ "$n" -lt 3 ] && note "FAIL $l: page $i of $pages is blank"; done
  echo "ok   $l ($pages p)"
}
for p in *.run1.pdf; do check_pdf "$p" "$p" 1; done
for p in conv/*.run1.pdf; do check_pdf "$p" "$(basename "$p" .pdf).docx→pdf" 0; done
norm() { pdftotext "$1" - 2>/dev/null | sed -E 's/[0-9]{1,2}:[0-9]{2}( ?[AP]M)?//g; s/(Generated|Printed|Exported)[^\n]*//g'; }
for p in *.run1.pdf conv/*.run1.pdf; do q="${p/run1/run2}"; [ -f "$q" ] || continue; diff -q <(norm "$p") <(norm "$q") >/dev/null || note "FAIL $p: run 1 and run 2 differ: $(diff <(norm "$p") <(norm "$q") | head -4 | tr '\n' ' ' | cut -c1-200)"; done
echo "export analysis: $fails failure(s)"; exit $((fails>0))
