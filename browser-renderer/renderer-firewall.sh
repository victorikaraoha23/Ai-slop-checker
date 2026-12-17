#!/usr/bin/env bash
set -euo pipefail

TABLE="ai_slop_renderer"
BRIDGE="br-aislop-rend"
RULES_FILE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/renderer-egress.nft"

usage() {
  echo "Usage: $0 {check|apply|remove|status}" >&2
  exit 2
}

command -v nft >/dev/null 2>&1 || { echo "nftables (nft) is required" >&2; exit 1; }

# Build one nftables transaction. If a previous policy exists, delete and
# recreate it in the same atomic batch so a failed replacement preserves it.
policy_batch() {
  if nft list table inet "$TABLE" >/dev/null 2>&1; then
    printf 'delete table inet %s\n' "$TABLE"
  fi
  cat "$RULES_FILE"
}

case "${1:-}" in
  check)
    policy_batch | nft -c -f -
    echo "Renderer nftables rules are syntactically valid."
    ;;
  apply)
    if [[ ! -d "/sys/class/net/$BRIDGE" ]]; then
      echo "Docker bridge $BRIDGE does not exist. Create the renderer Compose network first." >&2
      exit 1
    fi
    if [[ "$(id -u)" -ne 0 ]]; then
      echo "Run apply with root privileges (for example: sudo bash $0 apply)." >&2
      exit 1
    fi
    policy_batch | nft -c -f -
    policy_batch | nft -f -
    echo "Renderer egress policy installed. Verify with: sudo bash $0 status"
    ;;
  remove)
    if [[ "$(id -u)" -ne 0 ]]; then
      echo "Run remove with root privileges." >&2
      exit 1
    fi
    nft delete table inet "$TABLE" 2>/dev/null || true
    echo "Renderer egress policy removed."
    ;;
  status)
    nft list table inet "$TABLE"
    ;;
  *)
    usage
    ;;
esac
