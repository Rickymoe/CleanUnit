#!/usr/bin/env bash
# Lager dist/ slik den skal lastes opp til Domeneshop (/www): testet, bygget,
# uten kommentarer og med .htaccess. Minifiseringen er den samme som i
# .github/workflows. lab/ og jul2026/ skal ikke med.
set -euo pipefail
cd "$(dirname "$0")/.."

node --test test/*.test.js
node bygg.js

for f in $(find dist -name '*.html' | sort); do
  npx --no-install html-minifier-terser --remove-comments \
    --minify-js '{"compress":false,"mangle":false}' "$f" -o "$f"
done
npx --no-install cleancss -O1 --format keep-breaks -o dist/css/style.css dist/css/style.css
npx --no-install terser dist/js/main.js -f beautify -o dist/js/main.js
cp domeneshop/.htaccess dist/.htaccess

if grep -rlE '<!--|/\*' dist --include=*.html --include=*.css --include=*.js --include=*.svg; then
  echo 'FEIL: det ligger fortsatt kommentarer i filene over' >&2
  exit 1
fi
echo 'dist/ er klar til opplasting'
