#!/usr/bin/env bash
# Apenas runners descartáveis do GitHub Actions. Não alterar APT local.
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${CI:-}" != true || "${RUNNER_OS:-}" != Linux ]]; then
  echo 'Instalação isolada permitida somente em CI Linux.' >&2
  exit 64
fi
. /etc/os-release
if [[ "$ID" != ubuntu || "$VERSION_ID" != 24.04 ]]; then
  echo 'Distribuição não homologada para instalação de Chromium.' >&2
  exit 64
fi

# Usar somente a fonte Ubuntu da imagem, sem substituir mirror ou chave.
ubuntu_sources=/etc/apt/sources.list.d/ubuntu.sources
[[ -f "$ubuntu_sources" && -s "$ubuntu_sources" ]] || {
  echo 'Fonte oficial Ubuntu ausente no runner.' >&2
  exit 1
}
work=$(mktemp -d)
apt_override=''
cleanup() {
  local status=$?
  if [[ -n "$apt_override" ]]; then
    sudo -n rm -f -- "$apt_override" || status=1
  fi
  rm -rf -- "$work" || status=1
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir "$work/empty-sources"
printf 'Dir::Etc::sourcelist "%s";\nDir::Etc::sourceparts "%s";\n' \
  "$ubuntu_sources" "$work/empty-sources" > "$work/apt.conf"
apt_override=$(sudo -n mktemp /etc/apt/apt.conf.d/zz-ntc-chromium-XXXXXX)
sudo -n install -m 0644 "$work/apt.conf" "$apt_override"
effective=$(sudo -n apt-config shell SOURCES Dir::Etc::sourcelist PARTS Dir::Etc::sourceparts)
expected=$(printf "SOURCES='%s'\nPARTS='%s'\n" "$ubuntu_sources" "$work/empty-sources")
[[ "$effective" == "$expected" ]] || {
  echo 'Isolamento das fontes APT não confirmado.' >&2
  exit 1
}
echo 'APT temporariamente restrito à fonte Ubuntu do runner; assinaturas mantidas.'
# Mesmo Chromium fixado pelo lockfile, mesma instalação completa e mesmo código de saída.
npx playwright install --with-deps chromium
