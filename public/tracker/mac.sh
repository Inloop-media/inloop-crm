#!/bin/bash
# Loop work activity: sets up the sender on this Mac.   Remove it again:  curl -fsSL https://inloophub.com/tracker/mac.sh | bash -s remove
set -u
LOOP="${LOOP_URL:-https://inloophub.com}"
DIR="$HOME/Library/Application Support/Loop Activity"
NAME="com.inloophub.activity"
PLIST="$HOME/Library/LaunchAgents/$NAME.plist"
say() { printf '%s\n' "$*"; }

remove() {
  launchctl bootout "gui/$(id -u)/$NAME" 2>/dev/null
  /bin/rm -f "$PLIST" "$DIR/send.js" "$DIR/auth" "$DIR/server" "$DIR/device" "$DIR/state" "$DIR/log.txt"
  rmdir "$DIR" 2>/dev/null
  say "Removed. This Mac no longer sends anything to Loop."
  say "ActivityWatch is still installed: drag it to the Bin if you don't want it either."
}

setup() {
  say ""
  say "Loop work activity"
  say "Sends: app names, website names and the time spent on each, while you are clocked in."
  say "Never sends: page titles, links, anything you type, screenshots."
  say ""
  if ! curl -fsS -m 5 http://127.0.0.1:5600/api/0/info >/dev/null 2>&1; then
    say "ActivityWatch isn't running on this Mac. Install it from activitywatch.net, open it, then run this again."
    exit 1
  fi
  if pgrep -f '^/Volumes/.*ActivityWatch' >/dev/null 2>&1; then
    say "ActivityWatch is running from the download window, so it will be gone after a restart."
    say "Quit it, drag ActivityWatch into Applications, open it from there, then run this again."
    exit 1
  fi
  printf 'Paste your code from Loop and press Enter: '
  IFS= read -r CODE < "${LOOP_TTY:-/dev/tty}"
  CODE="$(printf '%s' "$CODE" | tr -cd 'A-Za-z0-9_-')"
  mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
  chmod 700 "$DIR"
  (umask 077; printf 'Authorization: Bearer %s\n' "$CODE" > "$DIR/auth")
  printf '%s' "$LOOP" > "$DIR/server"
  [ -s "$DIR/device" ] || printf 'mac-%s' "$(uuidgen | tr 'A-Z' 'a-z' | cut -c1-13)" > "$DIR/device"
  if ! curl -fsSL "$LOOP/tracker/mac-send.txt" -o "$DIR/send.js"; then say "Couldn't reach Loop. Check the internet and run this again."; exit 1; fi

  RESULT="$(/usr/bin/osascript -l JavaScript "$DIR/send.js" "$DIR" 2>&1)"
  say "$RESULT"
  case "$RESULT" in
    "Loop said no"*) /bin/rm -f "$DIR/auth"; exit 1 ;;
  esac

  cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$NAME</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>-c</string>
    <string>OUT="\$(/usr/bin/osascript -l JavaScript "\$0/send.js" "\$0" auto 2&gt;&amp;1)"; if [ -n "\$OUT" ]; then printf "%s\n" "\$OUT" &gt; "\$0/log.txt"; fi</string>
    <string>$DIR</string>
  </array>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL
  launchctl bootout "gui/$(id -u)/$NAME" 2>/dev/null
  if launchctl bootstrap "gui/$(id -u)" "$PLIST"; then say "Done. It now runs by itself every 5 minutes."; else say "Couldn't start it by itself. Tell the Loop admin."; exit 1; fi
}

if [ "${1:-}" = "remove" ]; then remove; else setup; fi
