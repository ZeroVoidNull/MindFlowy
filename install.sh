#!/usr/bin/env bash
# MindFlowy macOS one-line installer
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/ZeroVoidNull/MindFlowy/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/ZeroVoidNull/MindFlowy/main/install.sh | bash -s -- --version v1.0.1

set -euo pipefail

REPO="${MINDFLOWY_REPO:-ZeroVoidNull/MindFlowy}"
APP_NAME="MindFlowy.app"
INSTALL_DIR="${MINDFLOWY_INSTALL_DIR:-/Applications}"
REQUESTED_VERSION="${MINDFLOWY_VERSION:-}"
REQUESTED_ARCH="${MINDFLOWY_ARCH:-}"
OPEN_AFTER_INSTALL=1

TMP_DIR=""
MOUNT_POINT=""

# --- Output helpers ---
if [ -t 1 ] || [ -t 2 ]; then
  C_RESET='\033[0m'
  C_BOLD='\033[1m'
  C_BLUE='\033[0;34m'
  C_GREEN='\033[0;32m'
  C_YELLOW='\033[0;33m'
  C_RED='\033[0;31m'
else
  C_RESET=''
  C_BOLD=''
  C_BLUE=''
  C_GREEN=''
  C_YELLOW=''
  C_RED=''
fi

info()  { printf "${C_BLUE}==>${C_RESET} ${C_BOLD}%s${C_RESET}\n" "$*"; }
ok()    { printf "${C_GREEN}✓${C_RESET} %s\n" "$*"; }
warn()  { printf "${C_YELLOW}!${C_RESET} %s\n" "$*" >&2; }
fail()  { printf "${C_RED}✗${C_RESET} %s\n" "$*" >&2; exit 1; }

usage() {
  cat <<EOF
MindFlowy macOS Installer

Usage:
  curl -fsSL https://raw.githubusercontent.com/${REPO}/main/install.sh | bash
  curl -fsSL https://raw.githubusercontent.com/${REPO}/main/install.sh | bash -s -- [options]

Options:
  --version <tag>   Install a specific release tag (e.g. v1.0.1). Defaults to latest release.
  --dir <path>      Target Applications directory (default: /Applications).
  --arch <arch>     Override architecture: arm64 or x64 (default: auto-detected).
  --no-open         Do not launch MindFlowy after installation.
  -h, --help        Show this help message.
EOF
}

cleanup() {
  if [ -n "${MOUNT_POINT}" ] && [ -d "${MOUNT_POINT}" ]; then
    hdiutil detach "${MOUNT_POINT}" -quiet 2>/dev/null || hdiutil detach "${MOUNT_POINT}" -force -quiet 2>/dev/null || true
  fi
  if [ -n "${TMP_DIR}" ] && [ -d "${TMP_DIR}" ]; then
    rm -rf "${TMP_DIR}"
  fi
}
trap cleanup EXIT

parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --version|-v)
        [ $# -ge 2 ] || fail "Missing value for $1"
        REQUESTED_VERSION="$2"
        shift 2
        ;;
      --dir|-d)
        [ $# -ge 2 ] || fail "Missing value for $1"
        INSTALL_DIR="$2"
        shift 2
        ;;
      --arch)
        [ $# -ge 2 ] || fail "Missing value for $1"
        REQUESTED_ARCH="$2"
        shift 2
        ;;
      --no-open)
        OPEN_AFTER_INSTALL=0
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        fail "Unknown option: $1 (use --help for usage)"
        ;;
    esac
  done
}

detect_arch() {
  if [ -n "${REQUESTED_ARCH}" ]; then
    case "${REQUESTED_ARCH}" in
      arm64|aarch64) echo "arm64"; return ;;
      x64|x86_64|amd64) echo "x64"; return ;;
      *) fail "Unsupported architecture '${REQUESTED_ARCH}'. Expected arm64 or x64." ;;
    esac
  fi

  local machine translated
  machine="$(uname -m)"
  if [ "${machine}" = "arm64" ] || [ "${machine}" = "aarch64" ]; then
    echo "arm64"
    return
  fi

  # Prefer native Apple Silicon build even if running inside a Rosetta shell
  translated="$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)"
  if [ "${translated}" = "1" ]; then
    echo "arm64"
    return
  fi

  if [ "${machine}" = "x86_64" ]; then
    echo "x64"
    return
  fi

  fail "Unsupported macOS architecture: ${machine}"
}

fetch_release_json() {
  local api_url json
  if [ -n "${REQUESTED_VERSION}" ]; then
    local tag="${REQUESTED_VERSION}"
    case "${tag}" in
      v*) ;;
      *) tag="v${tag}" ;;
    esac
    api_url="https://api.github.com/repos/${REPO}/releases/tags/${tag}"
    json="$(curl -fsSL -H 'Accept: application/vnd.github+json' "${api_url}")" \
      || fail "Failed to fetch release '${tag}' from https://github.com/${REPO}/releases"
    printf '%s' "${json}"
    return
  fi

  api_url="https://api.github.com/repos/${REPO}/releases/latest"
  if json="$(curl -fsSL -H 'Accept: application/vnd.github+json' "${api_url}" 2>/dev/null)"; then
    printf '%s' "${json}"
    return
  fi

  # Fallback to the most recent release (including prereleases)
  api_url="https://api.github.com/repos/${REPO}/releases?per_page=1"
  json="$(curl -fsSL -H 'Accept: application/vnd.github+json' "${api_url}")" \
    || fail "Failed to fetch releases from https://github.com/${REPO}/releases"
  printf '%s' "${json}"
}

extract_urls() {
  printf '%s' "$1" \
    | grep -oE '"browser_download_url"[[:space:]]*:[[:space:]]*"[^"]+"' \
    | sed -E 's/^"browser_download_url"[[:space:]]*:[[:space:]]*"([^"]+)"$/\1/'
}

extract_tag() {
  printf '%s' "$1" \
    | grep -oE '"tag_name"[[:space:]]*:[[:space:]]*"[^"]+"' \
    | head -n 1 \
    | sed -E 's/^"tag_name"[[:space:]]*:[[:space:]]*"([^"]+)"$/\1/'
}

# Pick the best macOS asset URL (.zip preferred over .dmg) for the target arch.
select_asset_url() {
  local urls="$1"
  local arch="$2"
  local candidate=""

  if [ "${arch}" = "arm64" ]; then
    # 1. arm64 mac zip (e.g. MindFlowy-1.0.1-arm64-mac.zip)
    candidate="$(printf '%s\n' "${urls}" | grep -iE 'arm64.*\.(zip)$' | grep -viE '(win|linux|blockmap)' | head -n 1 || true)"
    [ -n "${candidate}" ] && { printf '%s' "${candidate}"; return; }
    # 2. arm64 dmg (e.g. MindFlowy-1.0.1-arm64.dmg)
    candidate="$(printf '%s\n' "${urls}" | grep -iE 'arm64.*\.dmg$' | grep -viE '\.blockmap$' | head -n 1 || true)"
    [ -n "${candidate}" ] && { printf '%s' "${candidate}"; return; }
  else
    # 1. explicit x64 mac zip
    candidate="$(printf '%s\n' "${urls}" | grep -iE '(x64|x86_64).*\.zip$' | grep -viE '(win|linux|arm64|blockmap)' | head -n 1 || true)"
    [ -n "${candidate}" ] && { printf '%s' "${candidate}"; return; }
    # 2. electron-builder default Intel mac zip (e.g. MindFlowy-1.0.1-mac.zip without arm64)
    candidate="$(printf '%s\n' "${urls}" | grep -iE 'mac\.zip$' | grep -viE '(arm64|win|linux|blockmap)' | head -n 1 || true)"
    [ -n "${candidate}" ] && { printf '%s' "${candidate}"; return; }
    # 3. explicit x64 dmg
    candidate="$(printf '%s\n' "${urls}" | grep -iE '(x64|x86_64).*\.dmg$' | grep -viE '(arm64|blockmap)' | head -n 1 || true)"
    [ -n "${candidate}" ] && { printf '%s' "${candidate}"; return; }
    # 4. electron-builder default Intel dmg (e.g. MindFlowy-1.0.1.dmg without arm64)
    candidate="$(printf '%s\n' "${urls}" | grep -iE '\.dmg$' | grep -viE '(arm64|blockmap)' | head -n 1 || true)"
    [ -n "${candidate}" ] && { printf '%s' "${candidate}"; return; }
  fi

  return 1
}

verify_checksum() {
  local sums_url="$1"
  local file_path="$2"
  local asset_name="$3"

  [ -n "${sums_url}" ] || return 0
  command -v shasum >/dev/null 2>&1 || return 0

  local sums_file="${TMP_DIR}/SHA256SUMS.txt"
  if ! curl -fsSL "${sums_url}" -o "${sums_file}" 2>/dev/null; then
    warn "Could not download SHA256SUMS.txt; skipping checksum verification."
    return 0
  fi

  local expected actual
  expected="$(awk -v name="${asset_name}" '
    {
      f = $2
      sub(/^\*/, "", f)
      if (f == name) { print $1; exit }
    }
  ' "${sums_file}")"

  if [ -z "${expected}" ]; then
    warn "No SHA-256 entry found for ${asset_name}; skipping checksum verification."
    return 0
  fi

  actual="$(shasum -a 256 "${file_path}" | awk '{print $1}')"
  if [ "${expected}" != "${actual}" ]; then
    fail "SHA-256 mismatch for ${asset_name}! Expected ${expected}, got ${actual}."
  fi
  ok "SHA-256 checksum verified."
}

main() {
  parse_args "$@"

  if [ "$(uname -s)" != "Darwin" ]; then
    fail "This installer is for macOS only. Download Windows/Linux packages from https://github.com/${REPO}/releases"
  fi

  command -v curl >/dev/null 2>&1 || fail "curl is required."
  command -v ditto >/dev/null 2>&1 || fail "ditto is required."

  local arch release_json tag urls asset_url sums_url asset_name download_path
  arch="$(detect_arch)"
  info "Detecting macOS environment (${arch})..."

  info "Fetching release metadata from ${REPO}..."
  release_json="$(fetch_release_json)"
  tag="$(extract_tag "${release_json}")"
  urls="$(extract_urls "${release_json}")"

  [ -n "${urls}" ] || fail "No downloadable release assets found for ${REPO}."

  asset_url="$(select_asset_url "${urls}" "${arch}")" \
    || fail "Could not find a macOS (${arch}) package in release ${tag:-latest}."

  sums_url="$(printf '%s\n' "${urls}" | grep -E '/SHA256SUMS\.txt$' | head -n 1 || true)"
  asset_name="${asset_url##*/}"

  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/mindflowy-install.XXXXXX")"
  download_path="${TMP_DIR}/${asset_name}"

  info "Downloading MindFlowy ${tag:-latest} (${asset_name})..."
  curl -fL --progress-bar "${asset_url}" -o "${download_path}" \
    || fail "Failed to download ${asset_url}"

  verify_checksum "${sums_url}" "${download_path}" "${asset_name}"

  # Extract or mount to locate MindFlowy.app
  local src_app=""
  case "${asset_name}" in
    *.zip)
      info "Extracting archive..."
      local extract_dir="${TMP_DIR}/extracted"
      mkdir -p "${extract_dir}"
      ditto -xk "${download_path}" "${extract_dir}"
      src_app="$(find "${extract_dir}" -maxdepth 3 -name "${APP_NAME}" -type d | head -n 1 || true)"
      ;;
    *.dmg)
      info "Mounting disk image..."
      MOUNT_POINT="${TMP_DIR}/mnt"
      mkdir -p "${MOUNT_POINT}"
      hdiutil attach "${download_path}" -nobrowse -quiet -mountpoint "${MOUNT_POINT}"
      src_app="$(find "${MOUNT_POINT}" -maxdepth 2 -name "${APP_NAME}" -type d | head -n 1 || true)"
      ;;
    *)
      fail "Unsupported package format: ${asset_name}"
      ;;
  esac

  [ -n "${src_app}" ] && [ -d "${src_app}" ] || fail "Could not locate ${APP_NAME} inside ${asset_name}."

  # Close running instance cleanly before replacing bundle
  if pgrep -xq "MindFlowy" 2>/dev/null; then
    warn "MindFlowy is currently running; closing it before updating..."
    osascript -e 'tell application "MindFlowy" to quit' 2>/dev/null || true
    sleep 1
  fi

  # Determine installation directory & permissions
  local use_sudo=0
  if [ ! -d "${INSTALL_DIR}" ]; then
    mkdir -p "${INSTALL_DIR}" 2>/dev/null || use_sudo=1
  elif [ ! -w "${INSTALL_DIR}" ]; then
    if [ "${INSTALL_DIR}" = "/Applications" ] && [ ! -r /dev/tty ]; then
      INSTALL_DIR="${HOME}/Applications"
      mkdir -p "${INSTALL_DIR}"
      warn "/Applications is not writable non-interactively; installing to ${INSTALL_DIR} instead."
    else
      use_sudo=1
    fi
  fi

  local dest_app="${INSTALL_DIR}/${APP_NAME}"
  info "Installing ${APP_NAME} to ${dest_app}..."

  if [ "${use_sudo}" -eq 1 ]; then
    sudo mkdir -p "${INSTALL_DIR}" < /dev/tty
    sudo rm -rf "${dest_app}" < /dev/tty
    sudo ditto "${src_app}" "${dest_app}" < /dev/tty
    info "Clearing macOS quarantine attributes so Gatekeeper allows opening..."
    sudo xattr -dr com.apple.quarantine "${dest_app}" 2>/dev/null || true
    sudo xattr -cr "${dest_app}" 2>/dev/null || true
  else
    rm -rf "${dest_app}"
    ditto "${src_app}" "${dest_app}"
    info "Clearing macOS quarantine attributes so Gatekeeper allows opening..."
    xattr -dr com.apple.quarantine "${dest_app}" 2>/dev/null || true
    xattr -cr "${dest_app}" 2>/dev/null || true
  fi

  ok "MindFlowy ${tag:-latest} installed successfully to ${dest_app}!"

  if [ "${OPEN_AFTER_INSTALL}" -eq 1 ]; then
    info "Launching MindFlowy..."
    open "${dest_app}" || warn "Run 'open \"${dest_app}\"' to start MindFlowy."
  else
    printf "Run: open \"%s\"\n" "${dest_app}"
  fi
}

main "$@"
