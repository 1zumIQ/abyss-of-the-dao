#!/usr/bin/env bash
# Jog dedicates a VM to each job. Compare VM counters over the check and
# report the runner cgroup's lifetime memory peak when the kernel exposes it.
[[ -n $RUNNER_TEMP && -n $GITHUB_STEP_SUMMARY ]] || exit 0
baseline="$RUNNER_TEMP/check-resources"
group=/sys/fs/cgroup$(awk -F: '$1 == "0" {print $3}' /proc/self/cgroup 2>/dev/null)
snapshot() {
  awk '/^cpu / {busy=$2+$3+$4+$7+$8; print "busy",busy; print "total",busy+$5+$6+$9; print "wait",$6}
       /^cpu[0-9]+ / {cores++}
       /^(MemTotal:|MemAvailable:|oom_kill|pgpgin|pgpgout) / {print $1,$2}
       END {print "cores",cores}' /proc/stat /proc/meminfo /proc/vmstat
  if [[ -r $group/cpu.stat ]]; then grep '^throttled_usec ' "$group/cpu.stat"; fi
}
if [[ $1 == start ]]; then snapshot > "$baseline"; exit 0; fi
if [[ ! -s $baseline ]]; then echo 'Runner resources unavailable.' >> "$GITHUB_STEP_SUMMARY"; exit 0; fi
snapshot | awk -v group="$group" '
  NR==FNR {before[$1]=$2; next}
  {now[$1]=$2}
  function delta(key, scale, unit) {
    if (!(key in before && key in now) || !scale) return "n/a"
    return sprintf(key=="oom_kill" ? "%d" : "%.1f%s", (now[key]-before[key])/scale, unit)
  }
  function readLimit(name, value) {return (getline value < (group "/" name)) > 0 ? value : "n/a"}
  function mib(value) {return value ~ /^[0-9]+$/ ? sprintf("%.0f MiB", value/1048576) : value}
  END {
    ticks=now["total"]-before["total"]
    print "### Runner resources"
    printf "VM (%d CPUs) — busy %s, I/O wait %s, OOM kills %s\n\n", now["cores"], delta("busy",ticks/100,"%"), delta("wait",ticks/100,"%"), delta("oom_kill",1,"")
    printf "VM memory available at end %.0f / %.0f MiB, read %s, written %s\n\n", now["MemAvailable:"]/1024, now["MemTotal:"]/1024, delta("pgpgin",1024," MiB"), delta("pgpgout",1024," MiB")
    printf "Cgroup — peak / limit %s / %s, CPU quota / period (µs) %s, throttled %s\n", mib(readLimit("memory.peak")), mib(readLimit("memory.max")), readLimit("cpu.max"), delta("throttled_usec",1000," ms")
  }' "$baseline" - | tee -a "$GITHUB_STEP_SUMMARY"
exit 0
