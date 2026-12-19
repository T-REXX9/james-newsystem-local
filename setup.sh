#!/usr/bin/env bash
set -euo pipefail

# One-command Ubuntu setup for james-newsystem (API + webapp).
# This script installs dependencies, configures MySQL, clones repos,
# builds frontend, starts API + preview, and prints access URLs.

API_REPO_URL="${API_REPO_URL:-https://github.com/T-REXX9/james-newsystem-api.git}"
WEB_REPO_URL="${WEB_REPO_URL:-https://github.com/T-REXX9/james-newsystem-local.git}"
GITHUB_TOKEN="${GITHUB_TOKEN:-}"
DEFAULT_OWNER_USER="${SUDO_USER:-$(id -un)}"
DEFAULT_OWNER_HOME="$(eval echo "~${DEFAULT_OWNER_USER}")"
INSTALL_DIR="${INSTALL_DIR:-$DEFAULT_OWNER_HOME/james-system}"
API_DIR="$INSTALL_DIR/api"
WEB_DIR="$INSTALL_DIR/james-newsystem"

DB_NAME="${DB_NAME:-}"
DB_USER="${DB_USER:-james}"
DB_PASS="${DB_PASS:-james123}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"

API_HOST="${API_HOST:-0.0.0.0}"
API_PORT="${API_PORT:-8081}"
WEB_HOST="${WEB_HOST:-0.0.0.0}"
WEB_PORT="${WEB_PORT:-8080}"
REALTIME_HOST="${REALTIME_HOST:-127.0.0.1}"
REALTIME_PORT="${REALTIME_PORT:-8082}"

# Optional DB dump source:
# 1) local file path passed via DB_DUMP_PATH
# 2) local file at ./topnotch.sql (next to setup.sh)
# 3) downloadable URL via DB_DUMP_URL
DB_DUMP_PATH="${DB_DUMP_PATH:-}"
DB_DUMP_URL="${DB_DUMP_URL:-}"

SUPABASE_URL_DEFAULT="https://fevdccbmjejkzyofzwpx.supabase.co"
SUPABASE_ANON_KEY_DEFAULT="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZldmRjY2JtamVqa3p5b2Z6d3B4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQwNzk3OTEsImV4cCI6MjA3OTY1NTc5MX0.FMUbzthMJ1H8325kHcPWPlkAxkdfKTuJkR-_WAUM3t4"
VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-$SUPABASE_URL_DEFAULT}"
VITE_SUPABASE_ANON_KEY="${VITE_SUPABASE_ANON_KEY:-$SUPABASE_ANON_KEY_DEFAULT}"
VITE_MAIN_ID="${VITE_MAIN_ID:-1}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$INSTALL_DIR/logs"
API_LOG="$LOG_DIR/api.log"
WEB_LOG="$LOG_DIR/web.log"
REALTIME_LOG="$LOG_DIR/realtime.log"
DB_DUMP_TMP="/tmp/topnotch_setup_dump.sql"
DB_IMPORT_USER="${DB_IMPORT_USER:-root}"
DB_COMPAT_TRANSFORM="${DB_COMPAT_TRANSFORM:-1}"
PRODUCTION_ROOT="${PRODUCTION_ROOT:-/var/www/james-newsystem}"
PRODUCTION_WEB_DIR="${PRODUCTION_WEB_DIR:-$PRODUCTION_ROOT/web}"
PRODUCTION_API_DIR="${PRODUCTION_API_DIR:-$PRODUCTION_ROOT/api}"
PRODUCTION_REALTIME_DIR="${PRODUCTION_REALTIME_DIR:-$PRODUCTION_ROOT/realtime}"
PRODUCTION_NGINX_SITE="${PRODUCTION_NGINX_SITE:-james-newsystem}"
PRODUCTION_PORT="${PRODUCTION_PORT:-80}"
# Keep the previous tunnel target working while production is served by Nginx.
PRODUCTION_LEGACY_PORT="${PRODUCTION_LEGACY_PORT:-8080}"
SERVER_NAME="${SERVER_NAME:-_}"

MODE="${1:-install}"
if [[ "$MODE" == "--help" || "$MODE" == "-h" || "$MODE" == "help" ]]; then
  cat <<'EOF'
Usage:
  ./setup.sh            # full fresh install (default)
  ./setup.sh install    # same as default
  ./setup.sh update     # update api + web repos, rebuild, restart services
  ./setup.sh -production  # configure a full production deployment without starting it
  ./setup.sh -productionupdate  # update production files/config without restarting services
  ./setup.sh restart    # restart api + web preview only
  ./setup.sh status     # check API, realtime, web, database, and running versions
  ./setup.sh chat-realtime-init  # start/fix internal chat realtime + preview proxy
  ./setup.sh systemd-init  # create/enable persistent systemd services
EOF
  exit 0
fi

if [[ "$MODE" != "install" && "$MODE" != "update" && "$MODE" != "-production" && "$MODE" != "production" && "$MODE" != "-productionupdate" && "$MODE" != "productionupdate" && "$MODE" != "restart" && "$MODE" != "status" && "$MODE" != "chat-realtime-init" && "$MODE" != "systemd-init" ]]; then
  echo "ERROR: unknown mode '$MODE'. Use: install | update | -production | -productionupdate | restart | status | chat-realtime-init | systemd-init"
  exit 1
fi

TOTAL_STEPS=16
if [[ "$MODE" == "update" ]]; then
  TOTAL_STEPS=9
elif [[ "$MODE" == "-production" || "$MODE" == "production" ]]; then
  TOTAL_STEPS=15
elif [[ "$MODE" == "-productionupdate" || "$MODE" == "productionupdate" ]]; then
  TOTAL_STEPS=10
elif [[ "$MODE" == "restart" ]]; then
  TOTAL_STEPS=4
elif [[ "$MODE" == "chat-realtime-init" ]]; then
  TOTAL_STEPS=6
elif [[ "$MODE" == "systemd-init" ]]; then
  TOTAL_STEPS=7
fi
CURRENT_STEP=0

progress_bar() {
  local current="$1"
  local total="$2"
  local width=36
  local percent=$(( current * 100 / total ))
  local filled=$(( current * width / total ))
  local empty=$(( width - filled ))
  printf "\n["
  printf "%0.s#" $(seq 1 "$filled")
  printf "%0.s-" $(seq 1 "$empty")
  printf "] %3d%% (%d/%d)\n" "$percent" "$current" "$total"
}

step() {
  CURRENT_STEP=$((CURRENT_STEP + 1))
  progress_bar "$CURRENT_STEP" "$TOTAL_STEPS"
  echo "[$CURRENT_STEP/$TOTAL_STEPS] $1"
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "ERROR: required command not found: $1"
    exit 1
  }
}

need_running_systemd() {
  need_cmd systemctl
  if [[ "$(ps -p 1 -o comm= 2>/dev/null || true)" != "systemd" ]]; then
    echo "ERROR: production modes require Ubuntu booted with systemd as PID 1." >&2
    echo "Run this on the deployment server, not in a plain Docker shell/container." >&2
    exit 1
  fi
  if ! systemctl list-unit-files >/dev/null 2>&1; then
    echo "ERROR: systemd is installed but not responding to systemctl." >&2
    exit 1
  fi
}

wait_for_http() {
  local url="$1"
  local label="$2"
  local max_attempts="${3:-30}"
  local attempt=1

  while (( attempt <= max_attempts )); do
    if curl -fsS "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
    attempt=$((attempt + 1))
  done

  echo "ERROR: Timed out waiting for ${label} at ${url}" >&2
  return 1
}

db_query_scalar() {
  local query="$1"
  local result=""
  if result=$(mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "-p$DB_PASS" -Nse "$query" 2>/dev/null); then
    echo "$result"
    return 0
  fi
  if result=$(sudo mysql -Nse "$query" 2>/dev/null); then
    echo "$result"
    return 0
  fi
  return 1
}

apply_required_database_migrations() {
  local migration=""
  local migrations=()
  local migration_dir="$API_DIR/migrations"

  if [[ ! -d "$migration_dir" ]]; then
    echo "ERROR: Migration directory not found: $migration_dir" >&2
    return 1
  fi

  # Always apply every *.sql under api/migrations/ in numeric/filename order.
  # New migration files are picked up automatically — do not maintain a hand list.
  while IFS= read -r migration; do
    migrations+=("$migration")
  done < <(find "$migration_dir" -maxdepth 1 -type f -name '*.sql' | LC_ALL=C sort)

  if [[ ${#migrations[@]} -eq 0 ]]; then
    echo "ERROR: No *.sql migrations found in $migration_dir" >&2
    return 1
  fi

  echo "Applying required database migrations (${#migrations[@]} files)..."
  for migration in "${migrations[@]}"; do
    echo "  Applying $(basename "$migration")..."
    if mysql --batch --raw --skip-column-names -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "-p$DB_PASS" "$DB_NAME" < "$migration" \
      || sudo mysql --batch --raw --skip-column-names "$DB_NAME" < "$migration"; then
      echo "  [OK] $(basename "$migration")"
      continue
    fi

    echo "ERROR: Failed to apply $(basename "$migration")." >&2
    return 1
  done
}

validate_stack() {
  local api_health_url="$1"
  local health_code=""
  local table_count=""
  local account_count=""
  local patient_count=""
  local incident_issue_type=""

  echo
  echo "Post-setup validation:"

  health_code="$(curl -sS -o /tmp/james_api_health.json -w "%{http_code}" "$api_health_url" || true)"
  if [[ "$health_code" != "200" ]]; then
    echo "  [FAIL] API health check failed (${health_code:-no-response})"
    return 1
  fi
  echo "  [OK] API health returned 200"

  table_count="$(db_query_scalar "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}';" || echo "")"
  account_count="$(db_query_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`.tblaccount;" || echo "")"
  patient_count="$(db_query_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`.tblpatient;" || echo "")"

  if [[ -z "$table_count" || "$table_count" -eq 0 ]]; then
    echo "  [FAIL] Database '${DB_NAME}' has no tables."
    return 1
  fi
  if [[ -z "$account_count" || "$account_count" -eq 0 ]]; then
    echo "  [FAIL] tblaccount is empty."
    return 1
  fi
  if [[ -z "$patient_count" || "$patient_count" -eq 0 ]]; then
    echo "  [FAIL] tblpatient is empty."
    return 1
  fi
  echo "  [OK] Database rows: tblaccount=${account_count}, tblpatient=${patient_count}"

  incident_issue_type="$(db_query_scalar "SELECT COLUMN_TYPE FROM information_schema.columns WHERE table_schema='${DB_NAME}' AND table_name='incident_reports' AND column_name='issue_type';" || echo "")"
  if [[ "$incident_issue_type" != *"'lbc_rto'"* ]]; then
    echo "  [FAIL] incident_reports.issue_type does not support lbc_rto. Apply 022_add_lbc_rto_to_incident_reports.sql." >&2
    return 1
  fi
  echo "  [OK] incident_reports supports LBC RTO"

  return 0
}

write_api_env() {
  local env_example="$API_DIR/.env.example"
  # A deployment update must never replace the token signing key. Doing so
  # invalidates every active browser session and makes a successfully signed-in
  # user receive "Invalid token signature" on their next protected request.
  # Read the current values before the file is rebuilt from .env.example.
  local existing_auth_secret=""
  local existing_app_key=""
  existing_auth_secret="$(read_env_example_value "$API_DIR/.env" "AUTH_SECRET" || true)"
  existing_app_key="$(read_env_example_value "$API_DIR/.env" "APP_KEY" || true)"

  if [[ -f "$env_example" ]]; then
    awk \
      -v app_url="http://127.0.0.1:${API_PORT}" \
      -v db_host="${DB_HOST}" \
      -v db_port="${DB_PORT}" \
      -v db_name="${DB_NAME}" \
      -v db_user="${DB_USER}" \
      -v db_pass="${DB_PASS}" '
      BEGIN {
        overrides["APP_URL"] = app_url;
        overrides["DB_HOST"] = db_host;
        overrides["DB_PORT"] = db_port;
        overrides["DB_NAME"] = db_name;
        overrides["DB_USER"] = db_user;
        overrides["DB_PASS"] = db_pass;
      }
      /^[A-Za-z_][A-Za-z0-9_]*=/ {
        split($0, parts, "=");
        key = parts[1];
        if (key in overrides) {
          print key "=" overrides[key];
          seen[key] = 1;
          next;
        }
      }
      { print }
      END {
        for (key in overrides) {
          if (!(key in seen)) {
            print key "=" overrides[key];
          }
        }
      }
    ' "$env_example" > "$API_DIR/.env"

    # Keep AUTH_SECRET and APP_KEY aligned. AUTH_SECRET takes precedence, with
    # APP_KEY retained as a compatibility fallback for older installations.
    if [[ -z "$existing_auth_secret" ]]; then
      existing_auth_secret="$existing_app_key"
    fi
    if [[ -z "$existing_auth_secret" ]]; then
      existing_auth_secret="${AUTH_SECRET:-${APP_KEY:-}}"
    fi
    if [[ -z "$existing_auth_secret" ]]; then
      existing_auth_secret="$(generate_secret)"
    fi
    set_env_value "$API_DIR/.env" "AUTH_SECRET" "$existing_auth_secret"
    set_env_value "$API_DIR/.env" "APP_KEY" "$existing_auth_secret"
    return 0
  fi

  cat > "$API_DIR/.env" <<EOF
APP_ENV=local
APP_DEBUG=true
APP_URL=http://127.0.0.1:${API_PORT}

DB_HOST=${DB_HOST}
DB_PORT=${DB_PORT}
DB_NAME=${DB_NAME}
DB_USER=${DB_USER}
DB_PASS=${DB_PASS}
EOF
  local generated_auth_secret="${AUTH_SECRET:-${APP_KEY:-}}"
  if [[ -z "$generated_auth_secret" ]]; then
    generated_auth_secret="$(generate_secret)"
  fi
  set_env_value "$API_DIR/.env" "AUTH_SECRET" "$generated_auth_secret"
  set_env_value "$API_DIR/.env" "APP_KEY" "$generated_auth_secret"
}

write_web_env() {
  cat > "$WEB_DIR/.env.local" <<EOF
VITE_SUPABASE_URL=${VITE_SUPABASE_URL}
VITE_SUPABASE_ANON_KEY=${VITE_SUPABASE_ANON_KEY}
# Keep browser API calls on the same host as the page. This is required when
# the web app is opened through a tunnel: 127.0.0.1 in the visitor's browser
# is not the deployment server. Vite proxies /api to the local API process.
VITE_API_BASE_URL=/api/v1
VITE_MAIN_ID=${VITE_MAIN_ID}
EOF
}

verify_tunnel_safe_web_bundle() {
  local bundle_dir="$WEB_DIR/dist"
  if [[ ! -f "$bundle_dir/index.html" ]]; then
    echo "ERROR: Frontend build output is missing: $bundle_dir/index.html" >&2
    return 1
  fi

  # Vite replaces VITE_* values at build time. Do not start a public/tunnelled
  # web server if a browser bundle still contains a loopback API address.
  if grep -RIlE --exclude='*.map' 'https?://(127\.0\.0\.1|localhost|\[::1\])(:[0-9]+)?/api' "$bundle_dir" 2>/dev/null; then
    echo "ERROR: Refusing to deploy a browser bundle with a loopback API URL." >&2
    echo "Rebuild after setting VITE_API_BASE_URL=/api/v1." >&2
    return 1
  fi
}

build_web_bundle() {
  (cd "$WEB_DIR" && npm run build)
  verify_tunnel_safe_web_bundle
}

read_api_runtime_value() {
  local key="$1"
  read_env_example_value "$API_DIR/.env" "$key" || true
}

restart_services() {
  local runtime_auth_secret=""
  local runtime_app_key=""
  local runtime_socket_secret=""
  local realtime_notify_url=""

  runtime_auth_secret="$(read_api_runtime_value "AUTH_SECRET")"
  runtime_app_key="$(read_api_runtime_value "APP_KEY")"

  if [[ -z "$runtime_auth_secret" ]]; then
    runtime_auth_secret="${AUTH_SECRET:-${runtime_app_key:-change-me-in-env}}"
  fi
  if [[ -z "$runtime_app_key" ]]; then
    runtime_app_key="${APP_KEY:-$runtime_auth_secret}"
  fi

  runtime_socket_secret="${INTERNAL_CHAT_SOCKET_SECRET:-$runtime_auth_secret}"
  realtime_notify_url="http://${REALTIME_HOST}:${REALTIME_PORT}/internal-chat/events"

  if command -v systemctl >/dev/null 2>&1 \
    && systemctl list-unit-files james-api.service james-realtime.service james-web.service --no-legend 2>/dev/null | grep -q '^james-api.service'; then
    restart_managed_services
    return 0
  fi

  # Stop the actual listeners, not only processes whose command line happens
  # to match. Otherwise Vite can choose another port and the tunnel keeps
  # serving an old process on the original port.
  release_james_ports

  nohup bash -lc "cd '$API_DIR' && AUTH_SECRET='$runtime_auth_secret' APP_KEY='$runtime_app_key' INTERNAL_CHAT_SOCKET_NOTIFY_URL='$realtime_notify_url' INTERNAL_CHAT_SOCKET_SECRET='$runtime_socket_secret' PHP_CLI_SERVER_WORKERS='${PHP_CLI_SERVER_WORKERS:-4}' php -S ${API_HOST}:${API_PORT} -t public" >"$API_LOG" 2>&1 &
  wait_for_http "http://127.0.0.1:${API_PORT}/api/v1/health" "API health endpoint"

  nohup bash -lc "cd '$WEB_DIR' && INTERNAL_CHAT_SOCKET_HOST='${REALTIME_HOST}' INTERNAL_CHAT_SOCKET_PORT='${REALTIME_PORT}' INTERNAL_CHAT_SOCKET_SECRET='${runtime_socket_secret}' AUTH_SECRET='${runtime_auth_secret}' APP_KEY='${runtime_app_key}' npm run realtime" >"$REALTIME_LOG" 2>&1 &
  wait_for_http "http://${REALTIME_HOST}:${REALTIME_PORT}/health" "internal chat realtime"

  nohup bash -lc "cd '$WEB_DIR' && REALTIME_HOST='${REALTIME_HOST}' REALTIME_PORT='${REALTIME_PORT}' npm run preview -- --host ${WEB_HOST} --port ${WEB_PORT}" >"$WEB_LOG" 2>&1 &
  wait_for_http "http://127.0.0.1:${WEB_PORT}" "web preview"
}

release_james_ports() {
  local port

  # Older setup versions launched detached processes outside systemd. Stop only
  # listeners on the three ports dedicated to this James installation.
  for port in "$API_PORT" "$REALTIME_PORT" "$WEB_PORT"; do
    if command -v fuser >/dev/null 2>&1; then
      sudo fuser -k "${port}/tcp" >/dev/null 2>&1 || true
    fi
  done

  # Keep compatibility with machines where psmisc/fuser was not installed yet.
  pkill -f "php -S [^ ]*:${API_PORT} -t public" >/dev/null 2>&1 || true
  pkill -f "node scripts/internal-chat-realtime-server.mjs" >/dev/null 2>&1 || true
  pkill -f "npm run realtime" >/dev/null 2>&1 || true
  pkill -f "vite preview --host [^ ]* --port ${WEB_PORT}" >/dev/null 2>&1 || true
}

require_active_service() {
  local service="$1"
  local label="$2"

  if sudo systemctl is-active --quiet "$service"; then
    return 0
  fi

  echo "ERROR: ${label} failed to start (${service})." >&2
  sudo systemctl status "$service" --no-pager -l || true
  return 1
}

restart_managed_services() {
  echo "Restarting managed james-api, james-realtime, and james-web services..."
  sudo systemctl daemon-reload
  sudo systemctl stop james-web james-realtime james-api >/dev/null 2>&1 || true
  release_james_ports

  # Start and verify in dependency order. Endpoint checks alone are not enough:
  # a stale detached process may answer while the systemd unit is crash-looping.
  sudo systemctl start james-api
  wait_for_http "http://127.0.0.1:${API_PORT}/api/v1/health" "API health endpoint"
  require_active_service james-api "API"

  sudo systemctl start james-realtime
  wait_for_http "http://${REALTIME_HOST}:${REALTIME_PORT}/health" "internal chat realtime"
  require_active_service james-realtime "realtime service"

  sudo systemctl start james-web
  wait_for_http "http://127.0.0.1:${WEB_PORT}" "web preview"
  require_active_service james-web "web service"
}

check_stack_status() {
  local failures=0
  local service_state=""
  local api_url="http://127.0.0.1:${API_PORT}/api/v1/health"
  local realtime_url="http://${REALTIME_HOST}:${REALTIME_PORT}/health"
  local web_url="http://127.0.0.1:${WEB_PORT}"
  local socket_url="http://127.0.0.1:${WEB_PORT}/socket.io/?EIO=4&transport=polling"

  check_endpoint() {
    local label="$1"
    local url="$2"
    local expected="${3:-200}"
    local code
    code="$(curl -sS -o /dev/null --max-time 5 -w '%{http_code}' "$url" 2>/dev/null || true)"
    if [[ "$code" =~ ^(${expected})$ ]]; then
      printf '  [OK]   %-12s %s\n' "$label" "$url"
    else
      printf '  [FAIL] %-12s %s (HTTP %s)\n' "$label" "$url" "${code:-no response}"
      failures=$((failures + 1))
    fi
  }

  echo
  echo "James system status"
  check_endpoint "API" "$api_url"
  check_endpoint "Realtime" "$realtime_url"
  check_endpoint "Web" "$web_url" "200|301|302"
  check_endpoint "Socket.IO" "$socket_url"

  local runtime_db_name runtime_db_user runtime_db_pass runtime_db_host runtime_db_port
  runtime_db_name="${DB_NAME:-$(read_env_example_value "$API_DIR/.env" "DB_NAME" || true)}"
  runtime_db_user="$(read_env_example_value "$API_DIR/.env" "DB_USER" || true)"
  runtime_db_pass="$(read_env_example_value "$API_DIR/.env" "DB_PASS" || true)"
  runtime_db_host="$(read_env_example_value "$API_DIR/.env" "DB_HOST" || true)"
  runtime_db_port="$(read_env_example_value "$API_DIR/.env" "DB_PORT" || true)"
  runtime_db_user="${runtime_db_user:-$DB_USER}"
  runtime_db_pass="${runtime_db_pass:-$DB_PASS}"
  runtime_db_host="${runtime_db_host:-$DB_HOST}"
  runtime_db_port="${runtime_db_port:-$DB_PORT}"
  if [[ -n "$runtime_db_name" ]] \
    && mysql -h "$runtime_db_host" -P "$runtime_db_port" -u "$runtime_db_user" "-p$runtime_db_pass" -Nse "SELECT 1 FROM \`${runtime_db_name}\`.tblaccount LIMIT 1;" >/dev/null 2>&1; then
    printf '  [OK]   %-12s %s\n' "Database" "$runtime_db_name"
  else
    printf '  [FAIL] %-12s %s\n' "Database" "${runtime_db_name:-not configured}"
    failures=$((failures + 1))
  fi

  echo
  if [[ -d "$API_DIR/.git" ]]; then
    echo "  API commit: $(git -C "$API_DIR" rev-parse --short HEAD) ($(git -C "$API_DIR" log -1 --format=%s))"
  fi
  if [[ -d "$WEB_DIR/.git" ]]; then
    echo "  Web commit: $(git -C "$WEB_DIR" rev-parse --short HEAD) ($(git -C "$WEB_DIR" log -1 --format=%s))"
  fi
  if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files james-api.service --no-legend 2>/dev/null | grep -q '^james-api.service'; then
    echo
    echo "Managed services:"
    for service in james-api james-realtime james-web; do
      service_state="$(systemctl is-active "$service" 2>/dev/null || true)"
      if [[ "$service_state" == "active" ]]; then
        printf '  [OK]   %-16s %s\n' "$service" "$service_state"
      else
        printf '  [FAIL] %-16s %s\n' "$service" "${service_state:-unknown}"
        failures=$((failures + 1))
      fi
    done
  fi

  echo
  if (( failures > 0 )); then
    echo "Status check failed: ${failures} service(s) need attention."
    echo "Restart everything with: ./setup.sh restart"
    return 1
  fi
  echo "Everything is running."
}

print_service_urls() {
  local host_ip
  host_ip="$(hostname -I | awk '{print $1}')"

  echo
  echo "API health endpoint: http://127.0.0.1:${API_PORT}/api/v1/health"
  echo "Realtime health:     http://${REALTIME_HOST}:${REALTIME_PORT}/health"
  echo "Web app (local):     http://127.0.0.1:${WEB_PORT}"
  echo "Web app (LAN):       http://${host_ip}:${WEB_PORT}"
  echo
  echo "Logs:"
  echo "  API log: ${API_LOG}"
  echo "  Realtime log: ${REALTIME_LOG}"
  echo "  Web log: ${WEB_LOG}"
}

install_systemd_services() {
  local service_user service_group php_bin npm_bin bash_bin

  service_user="${SERVICE_USER:-${SUDO_USER:-$(id -un)}}"
  service_group="${SERVICE_GROUP:-$(id -gn "${service_user}")}"
  php_bin="$(command -v php)"
  npm_bin="$(command -v npm)"
  bash_bin="$(command -v bash)"

  sudo tee /etc/systemd/system/james-api.service >/dev/null <<EOF
[Unit]
Description=James API
After=network.target

[Service]
Type=simple
User=${service_user}
Group=${service_group}
WorkingDirectory=${API_DIR}
Environment=PHP_CLI_SERVER_WORKERS=${PHP_CLI_SERVER_WORKERS:-4}
Environment=INTERNAL_CHAT_SOCKET_NOTIFY_URL=http://${REALTIME_HOST}:${REALTIME_PORT}/internal-chat/events
EnvironmentFile=${API_DIR}/.env
ExecStart=${php_bin} -S ${API_HOST}:${API_PORT} -t public
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

  sudo tee /etc/systemd/system/james-realtime.service >/dev/null <<EOF
[Unit]
Description=James Internal Chat Realtime
After=network.target james-api.service
Requires=james-api.service

[Service]
Type=simple
User=${service_user}
Group=${service_group}
WorkingDirectory=${WEB_DIR}
Environment=INTERNAL_CHAT_SOCKET_HOST=${REALTIME_HOST}
Environment=INTERNAL_CHAT_SOCKET_PORT=${REALTIME_PORT}
EnvironmentFile=${API_DIR}/.env
ExecStart=${bash_bin} -lc 'export INTERNAL_CHAT_SOCKET_SECRET="\${INTERNAL_CHAT_SOCKET_SECRET:-\${AUTH_SECRET:-\${APP_KEY:-change-me-in-env}}}"; exec ${npm_bin} run realtime'
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

  sudo tee /etc/systemd/system/james-web.service >/dev/null <<EOF
[Unit]
Description=James Web Preview
After=network.target james-api.service james-realtime.service
Requires=james-api.service james-realtime.service

[Service]
Type=simple
User=${service_user}
Group=${service_group}
WorkingDirectory=${WEB_DIR}
Environment=REALTIME_HOST=${REALTIME_HOST}
Environment=REALTIME_PORT=${REALTIME_PORT}
ExecStart=${npm_bin} run preview -- --host ${WEB_HOST} --port ${WEB_PORT}
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
}

enable_and_restart_systemd_services() {
  sudo systemctl daemon-reload
  sudo systemctl enable james-api james-realtime james-web
  restart_managed_services
}

build_auth_repo_url() {
  local url="$1"
  if [[ -z "$GITHUB_TOKEN" ]]; then
    echo "$url"
    return 0
  fi

  if [[ "$url" == https://github.com/* ]]; then
    echo "${url/https:\/\/github.com\//https:\/\/x-access-token:${GITHUB_TOKEN}@github.com\/}"
    return 0
  fi

  echo "$url"
}

read_env_example_value() {
  local env_file="$1"
  local key="$2"

  [[ -f "$env_file" ]] || return 1

  awk -F= -v wanted_key="$key" '
    $1 == wanted_key {
      sub(/^[^=]*=/, "", $0)
      print $0
      exit
    }
  ' "$env_file"
}

run_as_install_owner() {
  if [[ "$(id -u)" -eq 0 && "$DEFAULT_OWNER_USER" != "root" ]]; then
    sudo -u "$DEFAULT_OWNER_USER" -H "$@"
    return
  fi
  "$@"
}

clean_deployment_lockfile_drift() {
  local target_dir="$1"
  local repo_label="$2"
  local dirty_lockfiles

  dirty_lockfiles="$(run_as_install_owner git -C "$target_dir" status --porcelain -- package-lock.json 2>/dev/null || true)"
  if [[ -z "$dirty_lockfiles" ]]; then
    return 0
  fi

  echo "Notice: Discarding local package-lock.json drift in $repo_label before pulling updates."
  run_as_install_owner git -C "$target_dir" restore -- package-lock.json || {
    echo "ERROR: Unable to restore package-lock.json in $repo_label."
    exit 1
  }
}

git_safe_clone_or_pull() {
  local repo_url="$1"
  local target_dir="$2"
  local repo_label="$3"
  local auth_url
  auth_url="$(build_auth_repo_url "$repo_url")"

  if [[ -d "$target_dir/.git" ]]; then
    run_as_install_owner env GIT_TERMINAL_PROMPT=0 git -C "$target_dir" fetch --all --prune || {
      echo "ERROR: Unable to fetch $repo_label."
      echo "If repo is private, export GITHUB_TOKEN=<token-with-repo-scope> and re-run."
      exit 1
    }
    run_as_install_owner git -C "$target_dir" checkout main
    clean_deployment_lockfile_drift "$target_dir" "$repo_label"
    run_as_install_owner env GIT_TERMINAL_PROMPT=0 git -C "$target_dir" pull --ff-only origin main || {
      echo "ERROR: Unable to pull latest changes for $repo_label."
      echo "If repo is private, export GITHUB_TOKEN=<token-with-repo-scope> and re-run."
      exit 1
    }
  else
    run_as_install_owner env GIT_TERMINAL_PROMPT=0 git clone "$auth_url" "$target_dir" || {
      echo "ERROR: Unable to clone $repo_label."
      echo "If repo is private, export GITHUB_TOKEN=<token-with-repo-scope> and re-run."
      echo "Example: GITHUB_TOKEN=ghp_xxx ./setup.sh"
      exit 1
    }
  fi
}

ensure_node_runtime() {
  if ! command -v node >/dev/null 2>&1 || [[ "$(node -v 2>/dev/null | cut -d. -f1 | tr -d 'v')" -lt 22 ]]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
  fi
  need_cmd node
  need_cmd npm
}

set_env_value() {
  local file="$1"
  local key="$2"
  local value="$3"
  local tmp
  tmp="$(mktemp)"

  if [[ -f "$file" ]] && grep -qE "^${key}=" "$file"; then
    awk -v k="$key" -v v="$value" 'BEGIN { done=0 } $0 ~ "^" k "=" { print k "=" v; done=1; next } { print } END { if (!done) print k "=" v }' "$file" > "$tmp"
  else
    [[ -f "$file" ]] && cat "$file" > "$tmp"
    printf '%s=%s\n' "$key" "$value" >> "$tmp"
  fi

  mv "$tmp" "$file"
}

detect_php_fpm_service() {
  local version
  version="$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;' 2>/dev/null || true)"
  if [[ -n "$version" ]] && systemctl list-unit-files "php${version}-fpm.service" --no-legend 2>/dev/null | awk '{ print $1 }' | grep -qx "php${version}-fpm.service"; then
    echo "php${version}-fpm"
    return 0
  fi

  systemctl list-unit-files 'php*-fpm.service' --no-legend 2>/dev/null | awk '{ sub(/\.service$/, "", $1); print $1; exit }'
}

detect_php_fpm_socket() {
  local socket=""
  socket="$(find /run/php -maxdepth 1 -name 'php*-fpm.sock' 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "$socket" ]]; then
    echo "$socket"
    return 0
  fi

  local version
  version="$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;' 2>/dev/null || true)"
  if [[ -n "$version" ]]; then
    echo "/run/php/php${version}-fpm.sock"
    return 0
  fi

  echo "/run/php/php-fpm.sock"
}

generate_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
    return 0
  fi
  od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
}

resolve_production_auth_secret() {
  local existing_secret=""
  existing_secret="${AUTH_SECRET:-}"
  # Preserve the signing key already used by the live PHP application. Without
  # this, a source checkout missing its local .env can generate a new key on an
  # update and invalidate every active browser session.
  if [[ -z "$existing_secret" ]]; then
    existing_secret="$(read_env_example_value "$PRODUCTION_API_DIR/.env" "AUTH_SECRET" || true)"
  fi
  if [[ -z "$existing_secret" ]]; then
    existing_secret="$(read_env_example_value "$PRODUCTION_API_DIR/.env" "APP_KEY" || true)"
  fi
  if [[ -z "$existing_secret" ]]; then
    existing_secret="$(read_env_example_value "$API_DIR/.env" "AUTH_SECRET" || true)"
  fi
  if [[ -z "$existing_secret" ]]; then
    existing_secret="$(read_env_example_value "$API_DIR/.env.example" "AUTH_SECRET" || true)"
  fi
  if [[ -z "$existing_secret" ]]; then
    existing_secret="$(read_env_example_value "$API_DIR/.env" "APP_KEY" || true)"
  fi
  if [[ -z "$existing_secret" ]]; then
    existing_secret="$(read_env_example_value "$API_DIR/.env.example" "APP_KEY" || true)"
  fi

  case "$existing_secret" in
    ""|"change-this-secret"|"change-me-in-env"|"local-dev-secret-change-me")
      generate_secret
      ;;
    *)
      echo "$existing_secret"
      ;;
  esac
}

write_production_api_env() {
  local auth_secret socket_secret
  auth_secret="$(resolve_production_auth_secret)"
  socket_secret="${INTERNAL_CHAT_SOCKET_SECRET:-$auth_secret}"

  write_api_env
  set_env_value "$API_DIR/.env" "APP_ENV" "production"
  set_env_value "$API_DIR/.env" "APP_DEBUG" "false"
  set_env_value "$API_DIR/.env" "APP_URL" "/"
  set_env_value "$API_DIR/.env" "AUTH_SECRET" "$auth_secret"
  set_env_value "$API_DIR/.env" "APP_KEY" "$auth_secret"
  set_env_value "$API_DIR/.env" "AUTH_TOKEN_TTL_SECONDS" "${AUTH_TOKEN_TTL_SECONDS:-315360000}"
  set_env_value "$API_DIR/.env" "INTERNAL_CHAT_SOCKET_NOTIFY_URL" "http://${REALTIME_HOST}:${REALTIME_PORT}/internal-chat/events"
  set_env_value "$API_DIR/.env" "INTERNAL_CHAT_SOCKET_SECRET" "$socket_secret"
}

write_production_web_env() {
  cat > "$WEB_DIR/.env.local" <<EOF
VITE_SUPABASE_URL=${VITE_SUPABASE_URL}
VITE_SUPABASE_ANON_KEY=${VITE_SUPABASE_ANON_KEY}
VITE_API_BASE_URL=/api/v1
VITE_MAIN_ID=${VITE_MAIN_ID}
EOF
}

production_transform_sql_stream() {
  sed -E \
    -e 's/DEFAULT[[:space:]]+CURRENT_DATE(\(\))?/DEFAULT NULL/gI' \
    -e 's/ON[[:space:]]+UPDATE[[:space:]]+CURRENT_DATE(\(\))?//gI' \
    -e 's/utf8mb4_0900_ai_ci/utf8mb4_unicode_ci/g' \
    -e 's/DEFINER=`[^`]+`@`[^`]+`//g'
}

configure_mysql_database() {
  sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
}

# A deployment backup is intentionally not kept in Git. When no explicit path
# is supplied, accept the newest SQL backup copied to the shared installation
# backups directory (or the web repository's own backups directory).
find_latest_local_database_dump() {
  local backup_dir=""
  local newest_dump=""

  for backup_dir in "$INSTALL_DIR/backups" "$SCRIPT_DIR/backups"; do
    [[ -d "$backup_dir" ]] || continue
    newest_dump="$(find "$backup_dir" -maxdepth 1 -type f \( -name '*.sql' -o -name '*.sql.gz' \) -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n 1 | cut -d' ' -f2- || true)"
    if [[ -n "$newest_dump" && -f "$newest_dump" ]]; then
      printf '%s\n' "$newest_dump"
      return 0
    fi
  done

  return 1
}

import_mysql_dump_if_available() {
  local found_dump=""
  if [[ -n "$DB_DUMP_PATH" && -f "$DB_DUMP_PATH" ]]; then
    found_dump="$DB_DUMP_PATH"
  elif [[ -f "$SCRIPT_DIR/backup.sql" ]]; then
    found_dump="$SCRIPT_DIR/backup.sql"
  elif [[ -f "$SCRIPT_DIR/backup.sql.gz" ]]; then
    found_dump="$SCRIPT_DIR/backup.sql.gz"
  elif [[ -f "$SCRIPT_DIR/topnotch.sql" ]]; then
    found_dump="$SCRIPT_DIR/topnotch.sql"
  elif [[ -f "$SCRIPT_DIR/topnotch.sql.gz" ]]; then
    found_dump="$SCRIPT_DIR/topnotch.sql.gz"
  elif [[ -f "$INSTALL_DIR/topnotch.sql" ]]; then
    found_dump="$INSTALL_DIR/topnotch.sql"
  elif [[ -f "$INSTALL_DIR/topnotch.sql.gz" ]]; then
    found_dump="$INSTALL_DIR/topnotch.sql.gz"
  elif found_dump="$(find_latest_local_database_dump || true)"; [[ -n "$found_dump" ]]; then
    : # The newest copied backup is restored automatically during install/production setup.
  elif [[ -n "$DB_DUMP_URL" ]]; then
    echo "Downloading DB dump from DB_DUMP_URL..."
    if [[ "$DB_DUMP_URL" == *.gz ]]; then
      curl -fL "$DB_DUMP_URL" -o "${DB_DUMP_TMP}.gz"
      found_dump="${DB_DUMP_TMP}.gz"
    else
      curl -fL "$DB_DUMP_URL" -o "$DB_DUMP_TMP"
      found_dump="$DB_DUMP_TMP"
    fi
  fi

  if [[ -z "$found_dump" ]]; then
    echo "WARNING: No DB dump provided."
    echo "The app will run, but real data/login may not work until you import your topnotch SQL dump."
    echo "Provide one via DB_DUMP_PATH=/path/to/topnotch.sql, DB_DUMP_URL=..., or copy a .sql/.sql.gz file to $INSTALL_DIR/backups/."
    return 0
  fi

  echo "Importing dump: $found_dump"
  if [[ "$DB_IMPORT_USER" == "root" ]]; then
    sudo mysql -u root -e "SET GLOBAL innodb_strict_mode=0;"
    MYSQL_IMPORT_CMD=(
      sudo mysql
      -u root
      --default-character-set=utf8mb4
      --max_allowed_packet=1G
      --net_buffer_length=1048576
      --connect-timeout=30
      --init-command="SET SESSION innodb_strict_mode=0; SET SESSION foreign_key_checks=0; SET SESSION unique_checks=0; SET SESSION sql_log_bin=0;"
      "$DB_NAME"
    )
  else
    MYSQL_IMPORT_CMD=(
      mysql
      -h "$DB_HOST"
      -P "$DB_PORT"
      -u "$DB_USER"
      "-p$DB_PASS"
      --default-character-set=utf8mb4
      --max_allowed_packet=1G
      --net_buffer_length=1048576
      --connect-timeout=30
      --init-command="SET SESSION innodb_strict_mode=0; SET SESSION foreign_key_checks=0; SET SESSION unique_checks=0; SET SESSION sql_log_bin=0;"
      "$DB_NAME"
    )
  fi

  if [[ "$found_dump" == *.gz ]]; then
    if [[ "$DB_COMPAT_TRANSFORM" == "1" ]]; then
      pv "$found_dump" | gzip -dc | production_transform_sql_stream | "${MYSQL_IMPORT_CMD[@]}"
    else
      pv "$found_dump" | gzip -dc | "${MYSQL_IMPORT_CMD[@]}"
    fi
  else
    if [[ "$DB_COMPAT_TRANSFORM" == "1" ]]; then
      pv "$found_dump" | production_transform_sql_stream | "${MYSQL_IMPORT_CMD[@]}"
    else
      pv "$found_dump" | "${MYSQL_IMPORT_CMD[@]}"
    fi
  fi
}

# Boot the API source that is about to be deployed on a throwaway port and
# require /api/v1/health to answer. A bootstrap error (e.g. a route registered
# outside app_router) passes `php -l` but takes every endpoint down, so this
# runs BEFORE the live files are replaced: a failure leaves production as it was.
preflight_api_boot() {
  local api_dir="$1"
  local port=18099 log body
  log="$(mktemp)"

  local bad_syntax=""
  while IFS= read -r -d '' file; do
    if ! php -l "$file" >/dev/null 2>&1; then
      bad_syntax+="  $file"$'\n'
    fi
  done < <(find "$api_dir/src" "$api_dir/public" "$api_dir/scripts" -name '*.php' -print0)
  if [[ -n "$bad_syntax" ]]; then
    echo "ERROR: API has PHP syntax errors; production was NOT updated:" >&2
    printf '%s' "$bad_syntax" >&2
    return 1
  fi

  # Routes written in bootstrap.php but never registered (e.g. placed inside another
  # route's handler) boot fine and pass /health, then 404 in production (case 59).
  if [[ -f "$api_dir/scripts/check-routes-registered.php" ]] \
    && ! php "$api_dir/scripts/check-routes-registered.php" "$api_dir" >&2; then
    echo "ERROR: The new API code has routes that never register; production was NOT updated." >&2
    return 1
  fi

  while (echo >"/dev/tcp/127.0.0.1/$port") >/dev/null 2>&1; do
    port=$((port + 1))
  done

  php -S "127.0.0.1:${port}" -t "$api_dir/public" "$api_dir/public/index.php" >"$log" 2>&1 &
  local pid=$!
  local attempt ok=0
  for attempt in $(seq 1 20); do
    sleep 0.5
    body="$(curl -s -m 5 "http://127.0.0.1:${port}/api/v1/health" || true)"
    if [[ "$body" == *'"ok":true'* ]]; then
      ok=1
      break
    fi
  done
  kill "$pid" >/dev/null 2>&1 || true
  wait "$pid" 2>/dev/null || true

  if [[ "$ok" != "1" ]] || grep -qi "fatal error" "$log"; then
    echo "ERROR: The new API code does not boot; production was NOT updated." >&2
    echo "Health response: ${body:-<none>}" >&2
    grep -i -m 5 "fatal\|error" "$log" >&2 || tail -5 "$log" >&2
    rm -f "$log"
    return 1
  fi
  rm -f "$log"
  echo "API preflight passed: new code boots and /api/v1/health is up."
}

deploy_production_files() {
  local realtime_user
  realtime_user="${SERVICE_USER:-www-data}"

  if ! preflight_api_boot "$API_DIR"; then
    echo "Fix the API (or check out the last good commit in $API_DIR) and re-run." >&2
    exit 1
  fi

  # Avoid changing the live dependency tree while the realtime process is
  # importing it. The caller starts it again after the deployment is complete.
  if sudo systemctl list-unit-files james-realtime.service --no-legend 2>/dev/null | grep -q '^james-realtime.service'; then
    sudo systemctl stop james-realtime >/dev/null 2>&1 || true
  fi

  sudo install -d -m 0755 "$PRODUCTION_ROOT" "$PRODUCTION_WEB_DIR" "$PRODUCTION_API_DIR" "$PRODUCTION_REALTIME_DIR"
  sudo rsync -a --delete "$WEB_DIR/dist/" "$PRODUCTION_WEB_DIR/"
  # Attachment files and backup settings/files are runtime data and must survive
  # source-based API deploys (--delete would otherwise wipe them every update).
  sudo rsync -a --delete \
    --exclude='.git' \
    --exclude='/storage/call-report-attachments/***' \
    --exclude='/storage/incident-attachments/***' \
    --exclude='/storage/daily-call-qa-attachments/***' \
    --exclude='/storage/automatic-backups/***' \
    --exclude='/storage/automatic-backup-settings.json' \
    --exclude='/storage/automatic-backup-scheduler.json' \
    --exclude='/storage/automatic-backup.log' \
    --exclude='/storage/customer-status-sync.log' \
    --exclude='/storage/staff-activity-summary.log' \
    --exclude='/storage/google-drive-backup.json' \
    --exclude='/storage/facebook-connection.json' \
    --exclude='/storage/messenger-webhook-events/' \
    "$API_DIR/" "$PRODUCTION_API_DIR/"
  # Never copy a workstation's node_modules to production. Native/platform
  # package layouts can be incomplete or incompatible after rsync. Install a
  # clean, production-only dependency tree on the server instead.
  sudo rsync -a --delete --exclude='.git' --exclude='dist' --exclude='node_modules' "$WEB_DIR/" "$PRODUCTION_REALTIME_DIR/"
  sudo chown -R www-data:www-data "$PRODUCTION_WEB_DIR" "$PRODUCTION_API_DIR" "$PRODUCTION_REALTIME_DIR"
  sudo rm -rf "$PRODUCTION_REALTIME_DIR/node_modules"
  sudo -u "$realtime_user" env NPM_CONFIG_CACHE=/tmp/james-realtime-npm-cache \
    npm ci --omit=dev --prefix "$PRODUCTION_REALTIME_DIR"
}

write_production_nginx_config() {
  local php_fpm_socket="$1"
  local site_path="/etc/nginx/sites-available/${PRODUCTION_NGINX_SITE}"
  local listen_directives="    listen ${PRODUCTION_PORT};"

  if [[ "$PRODUCTION_LEGACY_PORT" != "$PRODUCTION_PORT" ]]; then
    listen_directives+=$'\n'"    listen ${PRODUCTION_LEGACY_PORT};"
  fi

  sudo tee "$site_path" >/dev/null <<EOF
server {
${listen_directives}
    server_name ${SERVER_NAME};

    # Send relative redirects (Location: /james-newsystem/). Absolute ones
    # carry this server's scheme and listen port, so visitors coming through
    # a Cloudflare tunnel were bounced to http://<domain>:8080/.
    absolute_redirect off;

    client_max_body_size 100M;

    location = / {
        return 302 /james-newsystem/;
    }

    location = /james-newsystem {
        return 301 /james-newsystem/;
    }

    location = /james-newsystem/index.html {
        alias ${PRODUCTION_WEB_DIR}/index.html;
        # The HTML shell selects the current hashed Vite assets. Never let a
        # browser reuse an old shell after a production update.
        add_header Cache-Control "no-store, no-cache, must-revalidate, max-age=0" always;
        add_header Pragma "no-cache" always;
        add_header Expires "0" always;
    }

    # Vite fingerprints every compiled asset. Those URLs are safe to retain
    # indefinitely, while the HTML shell above remains fresh on each visit.
    location ^~ /james-newsystem/assets/ {
        alias ${PRODUCTION_WEB_DIR}/assets/;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }

    location /james-newsystem/ {
        alias ${PRODUCTION_WEB_DIR}/;
        index index.html;
        # This covers SPA URLs such as /james-newsystem/dashboard. Without
        # these headers, an old cached fallback response can keep loading a
        # previous frontend bundle even after a successful deployment.
        add_header Cache-Control "no-store, no-cache, must-revalidate, max-age=0" always;
        add_header Pragma "no-cache" always;
        add_header Expires "0" always;
        try_files \$uri \$uri/ /james-newsystem/index.html;
    }

    location /api/ {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME ${PRODUCTION_API_DIR}/public/index.php;
        fastcgi_param SCRIPT_NAME /index.php;
        fastcgi_param DOCUMENT_ROOT ${PRODUCTION_API_DIR}/public;
        fastcgi_param REQUEST_URI \$request_uri;
        fastcgi_param QUERY_STRING \$query_string;
        fastcgi_pass unix:${php_fpm_socket};
    }

    location /socket.io/ {
        proxy_pass http://${REALTIME_HOST}:${REALTIME_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF

  sudo ln -sfn "$site_path" "/etc/nginx/sites-enabled/${PRODUCTION_NGINX_SITE}"
  if [[ -L /etc/nginx/sites-enabled/default ]]; then
    sudo rm -f /etc/nginx/sites-enabled/default
  fi
}

write_production_systemd_units() {
  local php_fpm_service="$1"
  local service_user service_group npm_bin bash_bin
  service_user="${SERVICE_USER:-www-data}"
  service_group="${SERVICE_GROUP:-www-data}"
  npm_bin="$(command -v npm)"
  bash_bin="$(command -v bash)"

  sudo tee /etc/systemd/system/james-realtime.service >/dev/null <<EOF
[Unit]
Description=James Internal Chat Realtime
After=network.target ${php_fpm_service}.service
Wants=${php_fpm_service}.service

[Service]
Type=simple
User=${service_user}
Group=${service_group}
WorkingDirectory=${PRODUCTION_REALTIME_DIR}
Environment=INTERNAL_CHAT_SOCKET_HOST=${REALTIME_HOST}
Environment=INTERNAL_CHAT_SOCKET_PORT=${REALTIME_PORT}
Environment=INTERNAL_CHAT_SOCKET_PATH=/socket.io
Environment=NPM_CONFIG_CACHE=/tmp/james-realtime-npm-cache
EnvironmentFile=${PRODUCTION_API_DIR}/.env
ExecStart=${bash_bin} -lc 'export AUTH_SECRET="\${AUTH_SECRET:-\${APP_KEY:-change-me-in-env}}"; export APP_KEY="\${APP_KEY:-\$AUTH_SECRET}"; export INTERNAL_CHAT_SOCKET_SECRET="\${INTERNAL_CHAT_SOCKET_SECRET:-\$AUTH_SECRET}"; exec ${npm_bin} run realtime'
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

  sudo tee /etc/systemd/system/james-production.target >/dev/null <<EOF
[Unit]
Description=James Production Stack
Wants=nginx.service ${php_fpm_service}.service james-realtime.service
After=nginx.service ${php_fpm_service}.service james-realtime.service

[Install]
WantedBy=multi-user.target
EOF

  sudo systemctl daemon-reload
}

print_production_init_commands() {
  local php_fpm_service="$1"
  local host_ip
  host_ip="$(hostname -I 2>/dev/null | awk '{print $1}')"

  echo
  echo "Production files and service definitions are ready."
  echo "The James production app stack was not started or restarted by this script."
  echo
  echo "Run this command when you are ready to initialize/reload the production system:"
  echo "  sudo systemctl daemon-reload && sudo systemctl enable nginx ${php_fpm_service} james-realtime james-production.target && sudo systemctl restart ${php_fpm_service} nginx james-realtime"
  echo
  echo "Then verify:"
  echo "  sudo systemctl status nginx ${php_fpm_service} james-realtime"
  echo "  curl -fsS http://127.0.0.1/james-newsystem/"
  echo "  curl -fsS http://127.0.0.1/api/v1/health"
  echo "  curl -fsS http://${REALTIME_HOST}:${REALTIME_PORT}/health"
  echo "  curl -fsS 'http://127.0.0.1/socket.io/?EIO=4&transport=polling'"
  echo
  echo "Production URLs:"
  echo "  Local: http://127.0.0.1/james-newsystem/"
  if [[ -n "$host_ip" ]]; then
    echo "  LAN:   http://${host_ip}/james-newsystem/"
  fi
}

write_automatic_backup_cron() {
  local service_user cron_path php_bin
  service_user="${SERVICE_USER:-www-data}"
  cron_path="/etc/cron.d/james-automatic-backup"
  php_bin="$(command -v php || echo /usr/bin/php)"

  # Runs every minute as the web user; the runner decides when a backup is due
  # and picks up "Back up now" requests from Server Maintenance.
  sudo tee "$cron_path" >/dev/null <<EOF
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * * ${service_user} flock -n /tmp/james-automatic-backup.lock ${php_bin} ${PRODUCTION_API_DIR}/scripts/run-automatic-backup.php >> ${PRODUCTION_API_DIR}/storage/automatic-backup.log 2>&1
EOF
  sudo chmod 0644 "$cron_path"
  sudo install -d -o "$service_user" -g "$service_user" -m 0700 "${PRODUCTION_API_DIR}/storage/automatic-backups"
  sudo systemctl enable --now cron >/dev/null 2>&1 || true
}

write_customer_status_sync_cron() {
  local service_user cron_path php_bin
  service_user="${SERVICE_USER:-www-data}"
  cron_path="/etc/cron.d/james-customer-status-sync"
  php_bin="$(command -v php || echo /usr/bin/php)"

  # Hourly: Customer Status becomes Inactive after 3 months without an
  # Invoice/Order Slip and Active again after the next purchase.
  sudo tee "$cron_path" >/dev/null <<EOF
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
7 * * * * ${service_user} flock -n /tmp/james-customer-status-sync.lock ${php_bin} ${PRODUCTION_API_DIR}/scripts/run-customer-status-sync.php >> ${PRODUCTION_API_DIR}/storage/customer-status-sync.log 2>&1
EOF
  sudo chmod 0644 "$cron_path"
  sudo systemctl enable --now cron >/dev/null 2>&1 || true
}

write_staff_activity_summary_cron() {
  local service_user cron_path php_bin
  service_user="${SERVICE_USER:-www-data}"
  cron_path="/etc/cron.d/james-staff-activity-summary"
  php_bin="$(command -v php || echo /usr/bin/php)"

  # Daily at 8 PM: Staff Activity summary notifications, then cleanup of
  # activity rows older than 12 months.
  sudo tee "$cron_path" >/dev/null <<EOF
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 20 * * * ${service_user} flock -n /tmp/james-staff-activity-summary.lock ${php_bin} ${PRODUCTION_API_DIR}/scripts/run-staff-activity-summary.php >> ${PRODUCTION_API_DIR}/storage/staff-activity-summary.log 2>&1
EOF
  sudo chmod 0644 "$cron_path"
  sudo systemctl enable --now cron >/dev/null 2>&1 || true
}

restart_production_services() {
  local php_fpm_service="$1"

  sudo systemctl daemon-reload
  sudo systemctl enable nginx "$php_fpm_service" james-realtime james-production.target
  # Production Nginx now owns the legacy tunnel port too. Stop the old Vite
  # preview service so it cannot reserve 8080 again after a reboot.
  sudo systemctl disable --now james-web >/dev/null 2>&1 || true
  sudo systemctl restart "$php_fpm_service" nginx james-realtime

  require_active_service nginx "Nginx"
  require_active_service "$php_fpm_service" "PHP-FPM"
  require_active_service james-realtime "realtime service"
  wait_for_http "http://127.0.0.1/api/v1/health" "production API health endpoint"
  wait_for_http "http://${REALTIME_HOST}:${REALTIME_PORT}/health" "production realtime health endpoint"
  wait_for_http "http://127.0.0.1:${PRODUCTION_PORT}/james-newsystem/" "production web endpoint"
  if [[ "$PRODUCTION_LEGACY_PORT" != "$PRODUCTION_PORT" ]]; then
    wait_for_http "http://127.0.0.1:${PRODUCTION_LEGACY_PORT}/james-newsystem/" "legacy tunnel web endpoint"
  fi
}

run_production_mode() {
  step "Checking production prerequisites and sudo access"
  need_cmd bash
  need_cmd curl
  need_cmd awk
  need_cmd sed
  need_running_systemd
  sudo_keepalive

  step "Updating apt package index"
  sudo apt-get update -y

  step "Installing production packages"
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
    ca-certificates \
    curl \
    git \
    gnupg \
    lsb-release \
    build-essential \
    mysql-server \
    nginx \
    php \
    php-cli \
    php-fpm \
    php-mysql \
    psmisc \
    pv \
    unzip \
    jq \
    rsync \
    cron

  step "Installing Node.js 22 + npm"
  ensure_node_runtime

  step "Creating installation and production directories"
  mkdir -p "$INSTALL_DIR" "$LOG_DIR"
  sudo install -d -m 0755 "$PRODUCTION_ROOT" "$PRODUCTION_WEB_DIR" "$PRODUCTION_API_DIR" "$PRODUCTION_REALTIME_DIR"

  step "Cloning or updating API repository"
  git_safe_clone_or_pull "$API_REPO_URL" "$API_DIR" "API repository"

  step "Cloning or updating web repository"
  git_safe_clone_or_pull "$WEB_REPO_URL" "$WEB_DIR" "web repository"

  if [[ -z "$DB_NAME" ]]; then
    DB_NAME="$(read_env_example_value "$API_DIR/.env.example" "DB_NAME" || true)"
  fi
  DB_NAME="${DB_NAME:-topnotch_migrate}"

  step "Starting and configuring MySQL"
  sudo systemctl enable --now mysql
  configure_mysql_database

  step "Importing MySQL data dump if provided"
  import_mysql_dump_if_available

  step "Writing production environment files and applying database migrations"
  write_production_api_env
  write_production_web_env
  apply_required_database_migrations

  step "Installing frontend and realtime npm dependencies"
  (cd "$WEB_DIR" && npm install)

  step "Building frontend production bundle"
  build_web_bundle

  step "Deploying production files under ${PRODUCTION_ROOT}"
  deploy_production_files

  local php_fpm_service php_fpm_socket
  php_fpm_service="$(detect_php_fpm_service)"
  php_fpm_socket="$(detect_php_fpm_socket)"
  if [[ -z "$php_fpm_service" ]]; then
    echo "ERROR: Could not detect php-fpm systemd service."
    exit 1
  fi

  step "Writing Nginx and systemd production configuration"
  write_production_nginx_config "$php_fpm_socket"
  write_production_systemd_units "$php_fpm_service"
  sudo nginx -t
  write_automatic_backup_cron
  write_customer_status_sync_cron
  write_staff_activity_summary_cron

  step "Printing production initialization command"
  print_production_init_commands "$php_fpm_service"
}

run_production_update_mode() {
  step "Checking production update prerequisites and sudo access"
  need_cmd git
  need_cmd npm
  need_cmd rsync
  need_running_systemd
  sudo_keepalive

  step "Updating API repository"
  git_safe_clone_or_pull "$API_REPO_URL" "$API_DIR" "API repository"

  step "Updating web repository"
  git_safe_clone_or_pull "$WEB_REPO_URL" "$WEB_DIR" "web repository"

  if [[ -z "$DB_NAME" ]]; then
    DB_NAME="$(read_env_example_value "$API_DIR/.env.example" "DB_NAME" || true)"
  fi
  DB_NAME="${DB_NAME:-topnotch_migrate}"

  step "Refreshing production environment files and applying database migrations"
  write_production_api_env
  write_production_web_env
  apply_required_database_migrations

  step "Installing/updating npm dependencies"
  (cd "$WEB_DIR" && npm install)

  step "Rebuilding frontend production bundle"
  build_web_bundle

  step "Deploying updated production files under ${PRODUCTION_ROOT}"
  deploy_production_files

  local php_fpm_service php_fpm_socket
  php_fpm_service="$(detect_php_fpm_service)"
  php_fpm_socket="$(detect_php_fpm_socket)"
  if [[ -z "$php_fpm_service" ]]; then
    echo "ERROR: Could not detect php-fpm systemd service."
    exit 1
  fi

  step "Refreshing Nginx and realtime systemd configuration"
  write_production_nginx_config "$php_fpm_socket"
  write_production_systemd_units "$php_fpm_service"
  sudo nginx -t
  write_automatic_backup_cron
  write_customer_status_sync_cron
  write_staff_activity_summary_cron

  step "Restarting and verifying production services"
  restart_production_services "$php_fpm_service"

  step "Production update complete"
  echo "Production services are running and healthy."
}

sudo_keepalive() {
  sudo -v
  while true; do sudo -n true; sleep 50; kill -0 "$$" || exit; done 2>/dev/null &
  SUDO_PID=$!
}

cleanup() {
  if [[ -n "${SUDO_PID:-}" ]] && kill -0 "$SUDO_PID" >/dev/null 2>&1; then
    kill "$SUDO_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if [[ "$MODE" == "-production" || "$MODE" == "production" ]]; then
  run_production_mode
  exit 0
fi

if [[ "$MODE" == "-productionupdate" || "$MODE" == "productionupdate" ]]; then
  run_production_update_mode
  exit 0
fi

if [[ "$MODE" == "status" ]]; then
  need_cmd curl
  need_cmd git
  need_cmd mysql
  check_stack_status
  exit $?
fi

step "Checking prerequisites and sudo access"
need_cmd bash
need_cmd curl
need_cmd awk
need_cmd sed
sudo_keepalive

step "Updating apt package index"
sudo apt-get update -y

step "Installing system packages (git, mysql, php, build tools)"
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
  ca-certificates \
  curl \
  git \
  gnupg \
  lsb-release \
  build-essential \
  mysql-server \
  php \
  php-cli \
  php-mysql \
  psmisc \
  pv \
  unzip \
  jq

step "Installing Node.js 22 + npm"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v 2>/dev/null | cut -d. -f1 | tr -d 'v')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
fi
need_cmd node
need_cmd npm

step "Creating installation directories"
mkdir -p "$INSTALL_DIR" "$LOG_DIR"

if [[ "$MODE" == "restart" ]]; then
  step "Restarting API server, internal chat realtime, and web preview"
  restart_services

  step "Verifying services and printing access URLs"
  API_HEALTH_URL="http://127.0.0.1:${API_PORT}/api/v1/health"
  curl -fsS "$API_HEALTH_URL" >/dev/null

  echo
  echo "Restart complete."
  print_service_urls
  exit 0
fi

step "Cloning or updating API repository"
git_safe_clone_or_pull "$API_REPO_URL" "$API_DIR" "API repository"

step "Cloning or updating web repository"
git_safe_clone_or_pull "$WEB_REPO_URL" "$WEB_DIR" "web repository"

if [[ -z "$DB_NAME" ]]; then
  DB_NAME="$(read_env_example_value "$API_DIR/.env.example" "DB_NAME" || true)"
fi
DB_NAME="${DB_NAME:-topnotch_migrate}"

if [[ "$MODE" == "chat-realtime-init" ]]; then
  step "Checking deployed API and web directories"
  [[ -f "$API_DIR/public/index.php" ]] || {
    echo "ERROR: API entry point not found at $API_DIR/public/index.php"
    exit 1
  }
  [[ -f "$API_DIR/.env" ]] || {
    echo "ERROR: API env file not found at $API_DIR/.env"
    exit 1
  }
  [[ -f "$WEB_DIR/package.json" ]] || {
    echo "ERROR: Web package.json not found at $WEB_DIR/package.json"
    exit 1
  }

  step "Installing/updating frontend npm dependencies"
  (cd "$WEB_DIR" && npm install)

  step "Building frontend for preview"
  build_web_bundle

  step "Restarting API server, internal chat realtime, and web preview"
  restart_services

  step "Verifying API, realtime, and socket polling endpoints"
  curl -fsS "http://127.0.0.1:${API_PORT}/api/v1/health" >/dev/null
  curl -fsS "http://${REALTIME_HOST}:${REALTIME_PORT}/health" >/dev/null
  socket_status="$(curl -sS -o /tmp/james_socketio_probe.txt -w "%{http_code}" "http://127.0.0.1:${WEB_PORT}/socket.io/?EIO=4&transport=polling" || true)"
  if [[ "$socket_status" != "200" ]]; then
    echo "ERROR: Socket.IO polling endpoint returned ${socket_status:-no-response}."
    echo "Inspect logs:"
    echo "  tail -n 100 ${REALTIME_LOG}"
    echo "  tail -n 100 ${WEB_LOG}"
    exit 1
  fi

  step "Printing access URLs"
  echo
  echo "Chat realtime initialization complete."
  print_service_urls
  exit 0
fi

if [[ "$MODE" == "systemd-init" ]]; then
  step "Checking systemd, deployed API, and web directories"
  need_cmd systemctl
  need_cmd php
  need_cmd npm
  [[ -f "$API_DIR/public/index.php" ]] || {
    echo "ERROR: API entry point not found at $API_DIR/public/index.php"
    exit 1
  }
  [[ -f "$API_DIR/.env" ]] || {
    echo "ERROR: API env file not found at $API_DIR/.env"
    exit 1
  }
  [[ -f "$WEB_DIR/package.json" ]] || {
    echo "ERROR: Web package.json not found at $WEB_DIR/package.json"
    exit 1
  }

  step "Installing/updating frontend npm dependencies"
  (cd "$WEB_DIR" && npm install)

  step "Building frontend for preview"
  build_web_bundle

  step "Writing systemd service files"
  install_systemd_services

  step "Enabling and restarting systemd services"
  enable_and_restart_systemd_services

  step "Verifying API, realtime, and web endpoints"
  wait_for_http "http://127.0.0.1:${API_PORT}/api/v1/health" "API health endpoint"
  wait_for_http "http://${REALTIME_HOST}:${REALTIME_PORT}/health" "internal chat realtime"
  wait_for_http "http://127.0.0.1:${WEB_PORT}" "web preview"

  step "Verifying Socket.IO polling through the web preview"
  socket_status="$(curl -sS -o /tmp/james_systemd_socketio_probe.txt -w "%{http_code}" "http://127.0.0.1:${WEB_PORT}/socket.io/?EIO=4&transport=polling" || true)"
  if [[ "$socket_status" != "200" ]]; then
    echo "ERROR: Socket.IO polling endpoint returned ${socket_status:-no-response}."
    echo "Inspect service logs:"
    echo "  sudo journalctl -u james-api -n 100 --no-pager"
    echo "  sudo journalctl -u james-realtime -n 100 --no-pager"
    echo "  sudo journalctl -u james-web -n 100 --no-pager"
    exit 1
  fi

  step "Printing service management commands"
  echo
  echo "Systemd services installed and running."
  print_service_urls
  echo
  echo "Service commands:"
  echo "  sudo systemctl status james-api james-realtime james-web"
  echo "  sudo systemctl restart james-api james-realtime james-web"
  echo "  sudo journalctl -u james-api -f"
  echo "  sudo journalctl -u james-realtime -f"
  echo "  sudo journalctl -u james-web -f"
  exit 0
fi

if [[ "$MODE" == "update" ]]; then
  step "Writing API and web environment files and applying database migrations"
  write_api_env
  write_web_env
  apply_required_database_migrations

  step "Installing/updating frontend npm dependencies"
  (cd "$WEB_DIR" && npm install)

  step "Building frontend for preview"
  build_web_bundle

  step "Restarting API server, internal chat realtime, and web preview"
  restart_services

  step "Verifying services and printing access URLs"
  HOST_IP="$(hostname -I | awk '{print $1}')"
  API_HEALTH_URL="http://127.0.0.1:${API_PORT}/api/v1/health"
  WEB_URL_LOCAL="http://127.0.0.1:${WEB_PORT}"
  WEB_URL_LAN="http://${HOST_IP}:${WEB_PORT}"
  validate_stack "$API_HEALTH_URL"

  echo
  echo "Update complete."
  print_service_urls
  exit 0
fi

step "Starting MySQL service"
sudo systemctl enable --now mysql

step "Applying MySQL large-import tuning"
sudo tee /etc/mysql/conf.d/99-james-import.cnf >/dev/null <<'EOF'
[mysqld]
max_allowed_packet=1G
net_read_timeout=600
net_write_timeout=600
wait_timeout=28800
interactive_timeout=28800
innodb_lock_wait_timeout=600

[mysql]
max_allowed_packet=1G
EOF
sudo systemctl restart mysql

step "Configuring MySQL database and application user"
sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

step "Importing MySQL data dump (if provided)"
FOUND_DUMP=""
if [[ -n "$DB_DUMP_PATH" && -f "$DB_DUMP_PATH" ]]; then
  FOUND_DUMP="$DB_DUMP_PATH"
elif [[ -f "$SCRIPT_DIR/backup.sql" ]]; then
  FOUND_DUMP="$SCRIPT_DIR/backup.sql"
elif [[ -f "$SCRIPT_DIR/backup.sql.gz" ]]; then
  FOUND_DUMP="$SCRIPT_DIR/backup.sql.gz"
elif [[ -f "$SCRIPT_DIR/topnotch.sql" ]]; then
  FOUND_DUMP="$SCRIPT_DIR/topnotch.sql"
elif [[ -f "$SCRIPT_DIR/topnotch.sql.gz" ]]; then
  FOUND_DUMP="$SCRIPT_DIR/topnotch.sql.gz"
elif [[ -f "$INSTALL_DIR/topnotch.sql" ]]; then
  FOUND_DUMP="$INSTALL_DIR/topnotch.sql"
elif [[ -f "$INSTALL_DIR/topnotch.sql.gz" ]]; then
  FOUND_DUMP="$INSTALL_DIR/topnotch.sql.gz"
elif FOUND_DUMP="$(find_latest_local_database_dump || true)"; [[ -n "$FOUND_DUMP" ]]; then
  : # The newest copied backup is restored automatically during install.
elif [[ -n "$DB_DUMP_URL" ]]; then
  echo "Downloading DB dump from DB_DUMP_URL..."
  if [[ "$DB_DUMP_URL" == *.gz ]]; then
    curl -fL "$DB_DUMP_URL" -o "${DB_DUMP_TMP}.gz"
    FOUND_DUMP="${DB_DUMP_TMP}.gz"
  else
    curl -fL "$DB_DUMP_URL" -o "$DB_DUMP_TMP"
    FOUND_DUMP="$DB_DUMP_TMP"
  fi
fi

if [[ -n "$FOUND_DUMP" ]]; then
  echo "Importing dump: $FOUND_DUMP"
  # Follow the known-good import pattern from legacy setup:
  # mysql -u root --init-command="SET SESSION innodb_strict_mode=0; SET GLOBAL innodb_strict_mode=0;" topnotch < backup.sql
  # while keeping large-file streaming support.
  if [[ "$DB_IMPORT_USER" == "root" ]]; then
    sudo mysql -u root -e "SET GLOBAL innodb_strict_mode=0;"
    MYSQL_IMPORT_CMD=(
      sudo mysql
      -u root
      --default-character-set=utf8mb4
      --max_allowed_packet=1G
      --net_buffer_length=1048576
      --connect-timeout=30
      --init-command="SET SESSION innodb_strict_mode=0; SET SESSION foreign_key_checks=0; SET SESSION unique_checks=0; SET SESSION sql_log_bin=0;"
      "$DB_NAME"
    )
  else
    MYSQL_IMPORT_CMD=(
      mysql
      -h "$DB_HOST"
      -P "$DB_PORT"
      -u "$DB_USER"
      "-p$DB_PASS"
      --default-character-set=utf8mb4
      --max_allowed_packet=1G
      --net_buffer_length=1048576
      --connect-timeout=30
      --init-command="SET SESSION innodb_strict_mode=0; SET SESSION foreign_key_checks=0; SET SESSION unique_checks=0; SET SESSION sql_log_bin=0;"
      "$DB_NAME"
    )
  fi

  transform_sql_stream() {
    # Compatibility transforms for older MySQL/MariaDB engines.
    # 1) MySQL8-style date defaults may fail in MariaDB.
    # 2) MySQL8 collation may not exist in older engines.
    # 3) DEFINER clauses can fail when accounts don't exist.
    sed -E \
      -e 's/DEFAULT[[:space:]]+CURRENT_DATE(\(\))?/DEFAULT NULL/gI' \
      -e 's/ON[[:space:]]+UPDATE[[:space:]]+CURRENT_DATE(\(\))?//gI' \
      -e 's/utf8mb4_0900_ai_ci/utf8mb4_unicode_ci/g' \
      -e 's/DEFINER=`[^`]+`@`[^`]+`//g'
  }

  if [[ "$FOUND_DUMP" == *.gz ]]; then
    if [[ "$DB_COMPAT_TRANSFORM" == "1" ]]; then
      pv "$FOUND_DUMP" | gzip -dc | transform_sql_stream | "${MYSQL_IMPORT_CMD[@]}"
    else
      pv "$FOUND_DUMP" | gzip -dc | "${MYSQL_IMPORT_CMD[@]}"
    fi
  else
    if [[ "$DB_COMPAT_TRANSFORM" == "1" ]]; then
      pv "$FOUND_DUMP" | transform_sql_stream | "${MYSQL_IMPORT_CMD[@]}"
    else
      pv "$FOUND_DUMP" | "${MYSQL_IMPORT_CMD[@]}"
    fi
  fi
else
  echo "WARNING: No DB dump provided."
  echo "The app will run, but real data/login may not work until you import your topnotch SQL dump."
  echo "Provide one via DB_DUMP_PATH=/path/to/topnotch.sql, DB_DUMP_URL=..., or copy a .sql/.sql.gz file to $INSTALL_DIR/backups/."
fi

step "Writing API environment file and applying database migrations"
write_api_env
apply_required_database_migrations

step "Writing web environment file"
write_web_env

step "Installing frontend npm dependencies"
(cd "$WEB_DIR" && npm install)

step "Building frontend for preview"
build_web_bundle

step "Starting API server, internal chat realtime, and web preview in background"
restart_services

step "Verifying services and printing access URLs"
HOST_IP="$(hostname -I | awk '{print $1}')"

API_HEALTH_URL="http://127.0.0.1:${API_PORT}/api/v1/health"
WEB_URL_LOCAL="http://127.0.0.1:${WEB_PORT}"
WEB_URL_LAN="http://${HOST_IP}:${WEB_PORT}"
BENCHMARK_MAIN_ID="$(db_query_scalar "SELECT CAST(lmain_id AS UNSIGNED) FROM \`${DB_NAME}\`.tblpatient WHERE lmain_id IS NOT NULL AND lmain_id <> '' ORDER BY lid ASC LIMIT 1;" || true)"
if [[ -z "$BENCHMARK_MAIN_ID" ]]; then
  BENCHMARK_MAIN_ID="$VITE_MAIN_ID"
fi
BENCHMARK_URL="http://127.0.0.1:${API_PORT}/api/v1/daily-call-monitoring/excel?main_id=${BENCHMARK_MAIN_ID}&status=all&search="

validate_stack "$API_HEALTH_URL" "$BENCHMARK_URL"

echo
echo "Setup complete."
echo "Node version: $(node -v)"
echo "NPM version:  $(npm -v)"
echo
echo "API health endpoint: ${API_HEALTH_URL}"
echo "Web app (local):     ${WEB_URL_LOCAL}"
echo "Web app (LAN):       ${WEB_URL_LAN}"
echo
echo "Logs:"
echo "  API log: ${API_LOG}"
echo "  Web log: ${WEB_LOG}"
echo
echo "If API health check fails, inspect:"
echo "  tail -n 100 ${API_LOG}"
echo "  tail -n 100 ${WEB_LOG}"
