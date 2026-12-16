#!/usr/bin/env bash
set -euo pipefail

TABLE="ai_slop_renderer"
RULES_FILE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/renderer-egress.nft"

usage() {
  echo "Usage: $0 {check|apply|remove|status}" >&2
  exit 2
}

command -v nft >/dev/null 2>&1 || { echo "nftables (nft) is required" >&2; exit 1; }

case "${1:-}" in
  check)
    nft -c -f "$RULES_FILE"
    echo "Renderer nftables rules are syntactically valid."
    ;;
  apply)
    if [[ ! -d /sys/class/net/br-aislop-renderer ]]; then
      echo "Docker bridge br-aislop-renderer does not exist. Start the renderer Compose project first." >&2
      exit 1
    fi
    if [[ "$(id -u)" -ne 0 ]]; then
      echo "Run apply with root privileges (for example: sudo $0 apply)." >&2
      exit 1
    fi
    nft delete table inet "$TABLE" 2>/dev/null || true
    nft -f "$RULES_FILE"
    echo "Renderer egress policy installed. Verify with: sudo $0 status"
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
