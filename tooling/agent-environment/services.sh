#!/usr/bin/env bash

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

agent_require_command curl

state_directory="$AGENT_ENV_ROOT/.daoyuan/agent-environment"
pid_file="$state_directory/development.pid"
log_file="$state_directory/development.log"
mkdir -p "$state_directory"

zone_port() {
  local zone="$1"
  local offset="${DAOYUAN_DEV_PORT_OFFSET:-0}"
  local variable default
  case "$zone" in
    wiki) variable=DAOYUAN_WIKI_PORT; default=3000 ;;
    workshop) variable=DAOYUAN_WORKSHOP_PORT; default=3001 ;;
    scripts) variable=DAOYUAN_SCRIPTS_PORT; default=3002 ;;
    check-ip) variable=DAOYUAN_CHECK_IP_PORT; default=3003 ;;
    notifications) variable=DAOYUAN_NOTIFICATIONS_PORT; default=3004 ;;
    *) agent_fail "unknown zone: $zone" ;;
  esac
  printf '%s\n' "${!variable:-$((default + offset))}"
}

zone_origin() {
  printf 'http://127.0.0.1:%s\n' "$(zone_port "$1")"
}

zone_ready() {
  local zone="$1"
  local headers
  headers="$(curl --silent --dump-header - --output /dev/null --max-time 2 \
    "$(zone_origin "$zone")/" 2>/dev/null)" || return 1
  [[ "$zone" == 'notifications' ]] && return 0
  printf '%s' "$headers" | tr -d '\r' | grep -qi "^x-daoyuan-zone:[[:space:]]*$zone$"
}

write_loopback_files() {
  local zone="$1"
  if [[ "$zone" == 'wiki' || "$zone" == 'workshop' || "$zone" == 'notifications' ]]; then
    if [[ ! -f "$AGENT_ENV_ROOT/apps/wiki/.env.local" ]]; then
      agent_log 'creating apps/wiki/.env.local with non-secret loopback settings'
      cat >"$AGENT_ENV_ROOT/apps/wiki/.env.local" <<'EOF'
DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare
DAOYUAN_ENVIRONMENT=development
DAOYUAN_AUTH_ORIGIN=http://127.0.0.1:3000
NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3000
NEXT_PUBLIC_CANONICAL_ORIGIN=http://127.0.0.1:3000
DAOYUAN_ENABLE_AGENT_FRIENDLY=true
EOF
    fi
  fi
  if [[ "$zone" == 'workshop' && ! -f "$AGENT_ENV_ROOT/apps/workshop/.env.cloudflare.development" ]]; then
    agent_log 'creating apps/workshop/.env.cloudflare.development with loopback origins'
    cat >"$AGENT_ENV_ROOT/apps/workshop/.env.cloudflare.development" <<'EOF'
DAOYUAN_AUTH_ORIGIN=http://127.0.0.1:3000
PUBLIC_SITE_ORIGIN=http://127.0.0.1:3000
EOF
  fi
}

all_zones_ready() {
  local zone
  for zone in "$@"; do
    zone_ready "$zone" || return 1
  done
}

process_alive() {
  kill -0 "$1" 2>/dev/null || return 1
  [[ "$(ps -p "$1" -o stat= 2>/dev/null || true)" != Z* ]]
}

managed_command() {
  local command
  command="$(ps -p "$1" -o command= 2>/dev/null || true)"
  [[ "$command" == *daoyuan* || "$command" == *pnpm* || "$command" == *agent-environment/services.sh* ]]
}

running_pid() {
  [[ -f "$pid_file" ]] || return 1
  local pid
  pid="$(cat "$pid_file")"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  process_alive "$pid" || return 1
  managed_command "$pid" || return 1
  printf '%s\n' "$pid"
}

process_tree() {
  local parent="$1"
  local pid parent_id
  while read -r pid parent_id; do
    [[ "$parent_id" == "$parent" ]] || continue
    process_tree "$pid"
  done < <(ps -ax -o pid=,ppid=)
  printf '%s\n' "$parent"
}

start_services() {
  local clean=false
  local -a zones=()
  local argument
  for argument in "$@"; do
    case "$argument" in
      --) ;;
      --clean) clean=true ;;
      --zone=*) zones+=("${argument#--zone=}") ;;
      --zone) agent_fail 'use --zone=<wiki|workshop|scripts|check-ip|notifications>' ;;
      *) agent_fail "unknown start option: $argument" ;;
    esac
  done
  if ((${#zones[@]} == 0)); then
    zones=(wiki workshop scripts check-ip notifications)
  fi

  local -a arguments=()
  local zone pid started_pid=''
  for zone in "${zones[@]}"; do
    zone_port "$zone" >/dev/null
    write_loopback_files "$zone"
    arguments+=("--zone=$zone")
  done
  if [[ "$clean" == 'true' ]]; then
    arguments+=(--clean)
  fi

  if [[ "$clean" == 'true' ]] && running_pid >/dev/null; then
    stop_services
  fi

  if [[ "$clean" != 'true' ]] && pid="$(running_pid)"; then
    agent_log "waiting for the existing development launcher (PID $pid)"
  elif [[ "$clean" != 'true' ]] && all_zones_ready "${zones[@]}"; then
    agent_log 'selected zones already answer on their configured ports'
  else
    : >"$log_file"
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "${AGENT_ENV_PNPM[@]}" -s daoyuan dev start \
      "${arguments[@]}" >>"$log_file" 2>&1 &
    pid=$!
    started_pid="$pid"
    printf '%s\n' "$pid" >"$pid_file"
    agent_log "started development launcher PID $pid (log: $log_file)"
  fi

  for ((waited = 0; waited < 240; waited += 2)); do
    if all_zones_ready "${zones[@]}"; then
      for zone in "${zones[@]}"; do
        printf '%s %s\n' "$zone" "$(zone_origin "$zone")"
      done
      return 0
    fi
    if [[ -n "${pid:-}" ]] && ! process_alive "$pid"; then
      break
    fi
    sleep 2
  done

  if [[ -n "$started_pid" ]]; then
    stop_services || true
    rm -f "$pid_file"
  fi
  agent_fail "selected zones did not become ready; inspect $log_file and docs/operations/cloud-development.md"
}

stop_services() {
  local pid
  if ! pid="$(running_pid)"; then
    rm -f "$pid_file"
    agent_log 'no managed development launcher is running'
    return 0
  fi
  local -a pids=()
  local tree_pid
  while IFS= read -r tree_pid; do
    pids+=("$tree_pid")
  done < <(process_tree "$pid")
  kill "${pids[@]}"
  for ((waited = 0; waited < 20; waited++)); do
    process_alive "$pid" || break
    sleep 1
  done
  if process_alive "$pid"; then
    agent_fail "development launcher PID $pid did not stop; inspect $log_file"
  fi
  rm -f "$pid_file"
  agent_log 'development launcher stopped'
}

case "${1:-}" in
  start)
    shift
    start_services "$@"
    ;;
  stop)
    stop_services
    ;;
  status)
    if pid="$(running_pid)"; then
      printf 'launcher PID %s; log %s\n' "$pid" "$log_file"
    else
      printf 'no managed launcher; log %s\n' "$log_file"
    fi
    for zone in wiki workshop scripts check-ip notifications; do
      if zone_ready "$zone"; then
        printf '%s ready %s\n' "$zone" "$(zone_origin "$zone")"
      else
        printf '%s unavailable %s\n' "$zone" "$(zone_origin "$zone")"
      fi
    done
    ;;
  logs)
    [[ -f "$log_file" ]] || agent_fail "no development log exists at $log_file"
    tail -n "${DAOYUAN_DEV_LOG_LINES:-100}" "$log_file"
    ;;
  *)
    agent_fail 'use start [--zone=<zone>] [--clean], stop, status, or logs'
    ;;
esac
