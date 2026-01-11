#!/usr/bin/env bash
# shellcheck shell=bash
# must be sourced not executed since this is meant to enable npm autocompletion


# This script modifies the current shell and must be sourced.
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  echo "Error: this script must be sourced, not executed." >&2
  echo "Usage: source ${BASH_SOURCE[0]}" >&2
  return 1 2>/dev/null || exit 1
fi


# use npm's stock completion
source <(npm completion)