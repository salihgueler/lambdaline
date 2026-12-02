#!/usr/bin/env bash
# Logs Insights queries behind slides 12 and 13 of the SVS327 deck.
#
#   ./queries.sh cold <log-group> <start-iso> <end-iso>   # slide 12: platform.initReport
#   ./queries.sh cpu  <log-group> <start-iso> <end-iso>   # slide 13: platform.invokeReport
#
# Examples:
#   ./queries.sh cold /aws/lambda/web/lambdaline-reinvent 2026-11-25T12:40:00Z 2026-11-25T12:58:00Z
#   ./queries.sh cpu  /aws/lambda/web/lambdaline 2026-11-18T12:45:00Z 2026-11-25T12:45:00Z
#
# Set AWS_PROFILE first. Region defaults to eu-west-1 (AWS_REGION overrides it).
set -euo pipefail

kind=${1:?cold or cpu}
group=${2:?log group}
start=${3:?start time, ISO 8601}
end=${4:?end time, ISO 8601}
region=${AWS_REGION:-eu-west-1}

case "$kind" in
  cold) query='filter type="platform.initReport" | stats count() as inits, pct(record.metrics.totalDurationMs,50) as p50, pct(record.metrics.totalDurationMs,90) as p90, max(record.metrics.totalDurationMs) as worst by region' ;;
  cpu)  query='filter type="platform.invokeReport" | stats count() as envs, sum(record.metrics.totalCpuTimeMs) as cpu, sum(record.metrics.totalDurationMs) as up, sum(record.metrics.totalRequests) as reqs, sum(record.metrics.maxMemoryUsageMb * record.metrics.totalDurationMs) as mbms' ;;
  *) echo "first argument must be cold or cpu" >&2; exit 1 ;;
esac

to_epoch() { node -e 'console.log(Math.floor(Date.parse(process.argv[1]) / 1000))' "$1"; }

id=$(aws logs start-query --region "$region" --log-group-name "$group" \
  --start-time "$(to_epoch "$start")" --end-time "$(to_epoch "$end")" \
  --query-string "$query" --query queryId --output text)

while true; do
  sleep 2
  status=$(aws logs get-query-results --region "$region" --query-id "$id" --query status --output text)
  if [ "$status" != "Running" ] && [ "$status" != "Scheduled" ]; then break; fi
done

aws logs get-query-results --region "$region" --query-id "$id" --query 'results' --output table
# For cpu: CPU share = cpu / up. Only environments that have shut down are counted,
# because invokeReport is written at spin-down.
