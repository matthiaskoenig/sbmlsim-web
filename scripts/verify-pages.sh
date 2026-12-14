#!/usr/bin/env bash
# Check that GitHub Pages serves every file of a deployed site as it was built.
#
#   scripts/verify-pages.sh SITE_DIR PAGE_URL
#
# SITE_DIR is the site as uploaded (the extracted artifact of upload-pages-artifact), PAGE_URL the
# address it is published at, with its trailing slash. Every file is fetched with the commit as its
# query, past the cache of the CDN, and compared with the built one by its SHA-256. A deployment
# which succeeded has served files of the site as empty files (the assets of the glimepiride
# example and examples/index.html, deployed on 2026-12-13), so the deployment alone does not say
# that the site works. The CDN keeps a file for up to 10 minutes, so a file which differs is fetched
# again for up to 12 minutes (VERIFY_ATTEMPTS rounds of 30 s, 24 without) before the check fails;
# it exits 1 then and names the files.
set -euo pipefail

site="${1:?the directory of the built site}"
url="${2:?the address of the published site}"
query="v=${GITHUB_SHA:-$(date +%s)}"
attempts=${VERIFY_ATTEMPTS:-24}

cd "$site"
mapfile -d '' files < <(find . -type f -print0 | sort -z)
echo "${#files[@]} files to check against $url"

for ((attempt = 1; attempt <= attempts; attempt++)); do
  differ=()
  for file in "${files[@]}"; do
    path="${file#./}"
    want="$(sha256sum <"$file" | cut -d' ' -f1)"
    got="$(curl --fail --silent --show-error --retry 3 "$url$path?$query" | sha256sum | cut -d' ' -f1)" || got="unreachable"
    [[ "$got" == "$want" ]] || differ+=("$path")
  done
  if ((${#differ[@]} == 0)); then
    echo "every file is served as it was built"
    exit 0
  fi
  echo "attempt $attempt of $attempts: ${#differ[@]} files differ, e.g. ${differ[0]}"
  ((attempt < attempts)) && sleep 30
done

printf 'served other than built: %s\n' "${differ[@]}"
exit 1
