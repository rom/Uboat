#!/usr/bin/env bash
# Builds (and optionally installs) the uboat SELinux policy module.
#
# Usage: deploy/selinux/build.sh [--install] [PORT ...]
#   (no option)  compile uboat.pp in this directory and print how to install it
#   --install    also load it (semodule -i), label the game port(s) as
#                uboat_port_t and relabel the installed files (needs root)
#   PORT         TCP port(s) or ranges for uboat_port_t (default: 8090).
#                80 and 443 are already http_port_t, which the module allows.
#
# Requires the policy development files: selinux-policy-devel (Fedora, RHEL,
# Alma, Rocky) or selinux-policy-dev (Debian); semanage comes from
# policycoreutils-python-utils.
set -euo pipefail

usage() { sed -n '2,/^set -euo/{/^set -euo/d;s/^# \{0,1\}//;p;}' "$0"; }

install=0
ports=()
for a in "$@"; do
  case "$a" in
    --install) install=1 ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "unknown option: $a" >&2; usage >&2; exit 2 ;;
    *) [[ $a =~ ^[0-9]+(-[0-9]+)?$ ]] || { echo "not a port or range: $a" >&2; exit 2; }
       ports+=("$a") ;;
  esac
done
[ ${#ports[@]} -gt 0 ] || ports=(8090)

cd "$(dirname "$0")"
devel=/usr/share/selinux/devel/Makefile
if ! command -v make >/dev/null 2>&1 || [ ! -f "$devel" ]; then
  echo "error: $devel not found; install selinux-policy-devel (or selinux-policy-dev)" >&2
  exit 1
fi

# The refpolicy macros (init_daemon_domain, corenet_*, ...) need the devel
# Makefile; plain checkmodule/semodule_package cannot expand them.
make -f "$devel" uboat.pp
echo "built $(pwd)/uboat.pp"

if [ "$install" -eq 0 ]; then
  cat <<EOF

Install as root with:
  semodule -i $(pwd)/uboat.pp
  semanage port -a -t uboat_port_t -p tcp ${ports[0]}    # -m instead of -a if already labelled
  restorecon -RF /usr/local/bin/uboat /etc/uboat /var/lib/uboat
  systemctl restart uboat
or simply:  sudo $0 --install ${ports[*]}
Verify:     ps -eZ | grep uboat_t
EOF
  exit 0
fi

[ "$(id -u)" -eq 0 ] || { echo "--install must run as root" >&2; exit 1; }
command -v semanage >/dev/null 2>&1 || { echo "semanage not found (install policycoreutils-python-utils)" >&2; exit 1; }

semodule -i uboat.pp
for p in "${ports[@]}"; do
  case "$p" in 80|443) continue ;; esac   # already http_port_t
  semanage port -a -t uboat_port_t -p tcp "$p" 2>/dev/null \
    || semanage port -m -t uboat_port_t -p tcp "$p"
done
for path in /usr/local/bin/uboat /etc/uboat /var/lib/uboat \
            /etc/systemd/system/uboat.service /etc/systemd/system/uboat-certs-reload.path \
            /etc/systemd/system/uboat-certs-reload.service; do
  if [ -e "$path" ]; then restorecon -RF "$path"; fi
done

echo "SELinux module loaded. Check with:"
echo "  semodule -l | grep -w uboat"
echo "  semanage port -l | grep uboat_port_t"
echo "  ps -eZ | grep uboat_t              (after: systemctl restart uboat)"
echo "  ausearch -m AVC -c uboat -ts recent"
