#!/usr/bin/env bash
# Hidden Shelf: install or update on a small always-on Linux server (systemd).
#
# From a clone of the repository (run it from the repository folder):
#   sudo bash install-linux.sh              # port 8080
#   sudo bash install-linux.sh 8090         # another port
#   sudo bash install-linux.sh --uninstall  # stop it and remove the app (your shelf data stays)
#   sudo bash install-linux.sh --uninstall --purge   # also delete the shelf data
# From a server package (tools/package_server.py): unpack it, cd into it, sudo ./install.sh (same options).
#
# What it does: copies the app to /opt/hidden-shelf/app, creates a system user "hiddenshelf" that cannot log in,
# and runs "python3 serve.py <port> --server" as the systemd service "hidden-shelf" (starts at boot, restarts if it
# stops). Running it again updates the app in place. The shelf itself is kept in /opt/hidden-shelf/data (made on
# the first install, owned by hiddenshelf, never touched by updates) and every client syncs with it.
set -euo pipefail

NAME=hidden-shelf
DEST=/opt/hidden-shelf
SVC_USER=hiddenshelf
UNIT=/etc/systemd/system/${NAME}.service
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT=8080
UNINSTALL=0
PURGE=0
for a in "$@"; do
  case "$a" in
    --uninstall) UNINSTALL=1 ;;
    --purge) PURGE=1 ;;
    ''|*[!0-9]*) echo "Unknown option: $a (use a port number or --uninstall)"; exit 2 ;;
    *) PORT="$a" ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then echo "Please run with sudo: sudo ./install.sh $*"; exit 1; fi
have_systemd() { command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; }

if [ "$UNINSTALL" = 1 ]; then
  if have_systemd; then systemctl disable --now "$NAME" 2>/dev/null || true; rm -f "$UNIT"; systemctl daemon-reload; fi
  rm -rf "$DEST/app" "$DEST/app.new" "$DEST/app.old"
  if [ "$PURGE" = 1 ]; then
    rm -rf "$DEST"
    id "$SVC_USER" >/dev/null 2>&1 && userdel "$SVC_USER" 2>/dev/null || true
    echo "Hidden Shelf and the shelf data on this server are removed. (Clients still have their own copy.)"
  else
    echo "Hidden Shelf is removed. The shelf data is kept in $DEST/data (delete it with: sudo ./install.sh --uninstall --purge)."
  fi
  exit 0
fi

# Python 3.8 or newer, standard library only. Use the system's Python: sudo can keep your own PATH, and a Python in a
# home folder (miniconda, pyenv) is invisible to the service, which may not read home folders.
PY=""
for c in /usr/bin/python3 /usr/local/bin/python3 /bin/python3 "$(command -v python3 2>/dev/null || true)"; do
  case "$c" in ''|/home/*|/root/*) continue ;; esac
  if [ -x "$c" ]; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "The system's Python 3 was not found (one inside a home folder, such as miniconda, cannot be used by the service)."
  echo "Install it first, for example:"
  echo "  Manjaro/Arch:                   sudo pacman -S python"
  echo "  Debian/Ubuntu/Raspberry Pi OS:  sudo apt install python3"
  echo "  Fedora:                         sudo dnf install python3"
  echo "  Alpine:                         sudo apk add python3"
  exit 1
fi
if ! "$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'; then
  echo "Python $("$PY" -V 2>&1) is too old; Hidden Shelf needs 3.8 or newer."; exit 1
fi
# the app files: next to this script (a clone of the repository) or in app/ beside it (a server package)
if [ -f "$HERE/app/serve.py" ]; then SRC="$HERE/app"
elif [ -f "$HERE/serve.py" ]; then SRC="$HERE"
else echo "serve.py was not found next to this script. Run it from the Hidden Shelf folder (or the unpacked package)."; exit 1; fi

# the app files: copy to a fresh folder, then swap, so a half-copied update never runs
mkdir -p "$DEST"
rm -rf "$DEST/app.new"
cp -R "$SRC" "$DEST/app.new"
find "$DEST/app.new" -name '__pycache__' -prune -exec rm -rf {} +
rm -rf "$DEST/app.new/.git" "$DEST/app.new/.github"          # repository files are not part of the app
rm -rf "$DEST/app.old"
[ -d "$DEST/app" ] && mv "$DEST/app" "$DEST/app.old"
mv "$DEST/app.new" "$DEST/app"
rm -rf "$DEST/app.old"

# a user with no login and no home, owning nothing it needs to write
if ! id "$SVC_USER" >/dev/null 2>&1; then
  if command -v useradd >/dev/null 2>&1; then useradd --system --no-create-home --shell /usr/sbin/nologin "$SVC_USER" 2>/dev/null || useradd -r -M -s /sbin/nologin "$SVC_USER"
  else adduser -S -H -s /sbin/nologin "$SVC_USER"; fi                       # BusyBox / Alpine
fi
# app files: owned by root, or by the deploy account "shelfdeploy" if it exists (so updates can be copied without root)
APP_OWNER=root:root
id shelfdeploy >/dev/null 2>&1 && APP_OWNER=shelfdeploy:shelfdeploy
chown -R "$APP_OWNER" "$DEST/app"
chmod -R a+rX "$DEST/app"
# the shelf data: made once, owned by the service, kept across updates
mkdir -p "$DEST/data"
chown -R "$SVC_USER":"$SVC_USER" "$DEST/data"
chmod 750 "$DEST/data"

ADDR="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<NF;i++) if ($i=="src") {print $(i+1); exit}}')"
[ -n "$ADDR" ] || ADDR="$(hostname -I 2>/dev/null | awk '{print $1}')"
ADDR="${ADDR:-<server address>}"

if ! have_systemd; then
  echo "The app is in $DEST/app, but this system has no systemd, so it was not set up as a service."
  echo "Start it by hand (or from your init system) with:"
  echo "  $PY -u $DEST/app/serve.py $PORT --server --data $DEST/data"
  echo "(run it as the user $SVC_USER, which owns the data folder)"
  echo "Then open http://$ADDR:$PORT"
  exit 0
fi

cat > "$UNIT" <<EOF
[Unit]
Description=Hidden Shelf (board game shelf app and BoardGameGeek lookup helper)
After=network-online.target
Wants=network-online.target

[Service]
User=$SVC_USER
ExecStart=$PY -u $DEST/app/serve.py $PORT --server --data $DEST/data
Environment=PYTHONDONTWRITEBYTECODE=1
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DEST/data
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "$NAME" >/dev/null 2>&1
systemctl restart "$NAME"
sleep 2

if systemctl is-active --quiet "$NAME" && "$PY" - "$PORT" <<'EOF'
import sys, urllib.request
urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/api/ping", timeout=5).read()
EOF
then
  VER="$(sed -n "s/.*APP_VERSION = '\([^']*\)'.*/\1/p" "$DEST/app/js/version.js")"
  echo
  echo "Hidden Shelf $VER is running: http://$ADDR:$PORT"
  echo "It starts by itself after a reboot. Status: systemctl status $NAME   Log: journalctl -u $NAME"
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
    echo "Note: the ufw firewall is on. To let your home devices in:  sudo ufw allow from 192.168.0.0/16 to any port $PORT proto tcp"
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    echo "Note: firewalld is on. To let your home devices in:  sudo firewall-cmd --permanent --add-port=$PORT/tcp && sudo firewall-cmd --reload"
  fi
  echo "The shelf is kept in $DEST/data. Open the address on one client and restore a backup there (or load the sample):"
  echo "every other client then gets it by itself."
else
  echo "The service did not start. See: journalctl -u $NAME -n 30"
  echo "A common cause is another program already using port $PORT: try  sudo ./install.sh 8090"
  exit 1
fi
