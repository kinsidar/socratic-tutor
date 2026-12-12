#!/bin/sh
# Double-click this file on a Mac to start the tutor.
# It runs the launcher (serve.js) from this folder, and the launcher opens the page in your browser.
# Keep the window it opens: closing that window stops the tutor.
cd "$(dirname "$0")" || exit 1

NODE=$(command -v node)
for place in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.local/bin/node"; do
  if [ -z "$NODE" ] && [ -x "$place" ]; then NODE=$place; fi
done
if [ -z "$NODE" ]; then
  echo "Node.js is not installed. Install it from https://nodejs.org, then double-click this file again."
  printf "Press Return to close. "; read -r _
  exit 1
fi

# Already running? Then just show it.
INFO=$(curl -s -m 2 http://localhost:4747/__tutor/info 2>/dev/null)
case "$INFO" in
  *'"app":"socratic-tutor"'*)
    case "$*:$INFO" in
      *--subscriptions*:*'"subscriptions":false'*)
        echo "The tutor is already running, without subscriptions. Close its window, then start this again."
        printf "Press Return to close. "; read -r _
        exit 1;;
    esac
    echo "The tutor is already running. Opening it."
    open http://localhost:4747
    exit 0;;
esac

echo "Keep this window open while you use the tutor. To stop it, close the window or press Ctrl+C."
echo
exec "$NODE" serve.js "$@"
