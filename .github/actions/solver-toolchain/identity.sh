#!/usr/bin/env bash
# Prints the solver's Cargo cache key and the effective Cargo home as step
# outputs. Run from packages/previewer/solver with LOCK_DIGEST set to the
# digest of its rust-toolchain.toml and Cargo.lock.
set -Eeuo pipefail

home="${CARGO_HOME:-$HOME/.cargo}"

# Cargo merges `.cargo/config.toml` (or the legacy `config`) from the working
# directory and each ancestor, and from Cargo home.
configs=()
dir="$PWD"
while :; do
  configs+=("$dir/.cargo/config.toml" "$dir/.cargo/config")
  [[ "$dir" == / ]] && break
  dir="$(dirname "$dir")"
done
configs+=("$home/config.toml" "$home/config")

# Keep only the settings that choose where crates come from. Credentials, and
# any user information in a URL, never reach the digest.
registry_settings() {
  local file
  declare -A seen=()
  for file in "${configs[@]}"; do
    [[ -f "$file" ]] || continue
    file="$(realpath "$file")"
    [[ -n "${seen[$file]:-}" ]] && continue
    seen[$file]=1
    awk '
      /^[[:space:]]*#/ { next }
      /^[[:space:]]*\[/ {
        section = $0
        gsub(/^[[:space:]]*\[+[[:space:]]*|[[:space:]]*\]+.*$/, "", section)
        next
      }
      /=/ {
        key = $0
        sub(/[[:space:]]*=.*/, "", key)
        gsub(/^[[:space:]]+|"/, "", key)
        name = section == "" ? key : section "." key
        if (name !~ /^(source|registries|registry)[.]/) next
        if (name ~ /(token|credential)/) next
        value = $0
        sub(/^[^=]*=[[:space:]]*/, "", value)
        gsub(/(token|credential-provider)[[:space:]]*=[[:space:]]*("[^"]*"|\[[^]]*\])/, "", value)
        gsub(/:\/\/[^\/@"]*@/, "://", value)
        print name "=" value
      }
    ' "$file"
  done
  env | grep -E '^CARGO_(REGISTRIES|REGISTRY|SOURCE)_' | grep -v -E 'TOKEN|CREDENTIAL' \
    | sed -E 's#://[^/@]*@#://#' || true
}

digest() { sha256sum | cut -c1-16; }

compiler="$(rustc -vV)"
registry="$(registry_settings | LC_ALL=C sort -u | digest)"
toolchain="$(printf '%s\n' "$compiler" | digest)"

echo "Cargo home: $home"
echo "Compiler: $(printf '%s\n' "$compiler" | head -n 1) (digest $toolchain)"
echo "Registry source digest: $registry"

{
  echo "home=$home"
  echo "key=cargo-v2-$RUNNER_OS-$RUNNER_ARCH-$LOCK_DIGEST-$toolchain-$registry"
} >> "$GITHUB_OUTPUT"
