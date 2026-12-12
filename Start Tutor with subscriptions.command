#!/bin/sh
# Double-click this file on a Mac to start the tutor with subscriptions switched on:
# the tutor can then use the Claude Code, Codex or Antigravity app you are signed in to.
# Each reply counts against that plan. See "Using a subscription" in the README.
exec "$(dirname "$0")/Start Tutor.command" --subscriptions
