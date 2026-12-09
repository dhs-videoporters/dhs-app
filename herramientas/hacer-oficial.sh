#!/bin/sh
# Genera la página oficial (index.html en la raíz) a partir de la de pruebas: mismas pantallas, configuración oficial.
cd "$(dirname "$0")/.."
sed -e 's#\.\./#./#g' -e 's#config-pruebas\.js[^"]*#config-oficial.js?v=2#' -e 's#(pruebas)##g' -e 's#content="DHS Pruebas"#content="DHS App"#' pruebas/index.html > index.html
# Pruebas automáticas (pruebas-auto/pruebas.js): si alguna falla, se deja la oficial como estaba y no se publica.
if ! node pruebas-auto/pruebas.js > /tmp/pruebas-dhs.txt 2>&1; then
  git checkout -- index.html 2>/dev/null
  grep -E "✖|NO SE PUBLICA" /tmp/pruebas-dhs.txt
  echo "❌ Hay pruebas fallidas: la oficial NO se ha cambiado."
  exit 1
fi
tail -1 /tmp/pruebas-dhs.txt
echo "index.html oficial generado"
