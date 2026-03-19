#!/usr/bin/env bash
# shellcheck shell=bash
# must be sourced not executed since this is meant to setup the development shell


# This script modifies the current shell and must be sourced.
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  echo "Error: this script must be sourced, not executed." >&2
  echo "Usage: source ${BASH_SOURCE[0]}" >&2
  return 1 2>/dev/null || exit 1
fi


script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

echo "running in: $(pwd)"
echo "script dir: ${script_dir}"


. "$script_dir/aliases/git-aliases.sh"
. "$script_dir/completions/npm.sh"
. ~/hack.sh
