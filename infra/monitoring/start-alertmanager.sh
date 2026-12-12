#!/bin/sh
set -eu

# Only accept plain mailbox addresses so substitution cannot change the YAML.
for address in "$ALERT_EMAIL_FROM" "$ALERT_EMAIL_TO"; do
  case "$address" in
    ''|*@*@*|*[!a-zA-Z0-9._+@-]*)
      echo "Configure ALERT_EMAIL_FROM and ALERT_EMAIL_TO as plain email addresses." >&2
      exit 1 ;;
  esac
  case "$address" in
    ?*@?*.?*) ;;
    *)
      echo "Configure ALERT_EMAIL_FROM and ALERT_EMAIL_TO as plain email addresses." >&2
      exit 1 ;;
  esac
done

umask 077
config=/tmp/younity-alertmanager.yml
sed -e "s/__ALERT_EMAIL_FROM__/$ALERT_EMAIL_FROM/g" \
    -e "s/__ALERT_EMAIL_TO__/$ALERT_EMAIL_TO/g" \
    /etc/alertmanager/alertmanager.yml > "$config"

exec /bin/alertmanager --config.file="$config" --storage.path=/alertmanager "$@"
