#!/usr/bin/env bash
# Ship a new build: upload the zip, create a revision, then route traffic.
#   first run: creates the Web Function with a HomeRegion "dev" endpoint
#              (auto-deploys every revision) and a MultiRegion "global" endpoint.
#   later:     the dev endpoint picks the revision up by itself; the global
#              endpoint moves only when you pass CANARY=<percent> or PROMOTE=1.
set -euo pipefail

: "${AWS_PROFILE:?set AWS_PROFILE}"
HOME_REGION="${HOME_REGION:-eu-west-1}"
REGIONS="${REGIONS:-eu-west-1 us-east-1 ap-northeast-1}"
# The AWS resources keep their original "ghostline" names: renaming the
# function would mean a new global endpoint URL.
NAME="${FUNCTION_NAME:-ghostline}"
TABLE="${TABLE_NAME:-ghostline-runs}"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET="${CODE_BUCKET:-$NAME-code-$ACCOUNT-$HOME_REGION}"
ROLE_ARN="arn:aws:iam::$ACCOUNT:role/$NAME-web-role"
KEY="$NAME/function.zip"
LW=(aws lambda-web --region "$HOME_REGION")

VERSION="$(git rev-parse --short HEAD 2>/dev/null || date +%s)"
VERSION_ID=$(aws s3api put-object --bucket "$BUCKET" --key "$KEY" --body dist/function.zip --region "$HOME_REGION" --query VersionId --output text)
echo "uploaded $KEY version $VERSION_ID (build $VERSION)"

BUILD=$(cat <<JSON
{"codeConfig":{"s3Object":{"bucket":"$BUCKET","key":"$KEY","versionId":"$VERSION_ID"}},"runtimeConfig":{"runtime":"nodejs24.x"}}
JSON
)
SERVICE=$(cat <<JSON
{"executionRoleArn":"$ROLE_ARN","timeoutSeconds":300,"maxConcurrencyPerEnvironment":96,
 "environmentVariables":{"TABLE_NAME":"$TABLE","LAMBDALINE_VERSION":"$VERSION","NODE_OPTIONS":"--enable-source-maps"},
 "telemetryConfig":{"loggingConfig":{"applicationLogLevel":"INFO","systemLogLevel":"INFO"}}}
JSON
)

if ! "${LW[@]}" get-web-function --function-name "$NAME" >/dev/null 2>&1; then
  "${LW[@]}" create-web-function --function-name "$NAME" \
    --revision-config "{\"buildConfig\":$BUILD,\"serviceConfig\":$SERVICE}" \
    --endpoint-config '{"endpointName":"dev","endpointType":"HomeRegion","authType":"ApplicationManaged","autoDeploymentMode":"LatestRevision"}' >/dev/null
  echo "created web function $NAME"
else
  "${LW[@]}" create-web-function-revision --function-name "$NAME" --build-config "$BUILD" --service-config "$SERVICE" >/dev/null
  echo "created revision"
fi

# Newest revision, wait for Active.
REV=""
for _ in $(seq 1 90); do
  read -r REV STATE < <("${LW[@]}" list-web-function-revisions --function-name "$NAME" --query 'revisions[0].[revisionId, state]' --output text)
  [ "$STATE" = "Active" ] && break
  [ "$STATE" = "Failed" ] && { "${LW[@]}" get-web-function-revision --function-name "$NAME" --revision-id "$REV"; exit 1; }
  sleep 5
done
echo "revision $REV is $STATE"

wait_endpoint() {
  for _ in $(seq 1 120); do
    out=$("${LW[@]}" get-web-function-endpoint --function-name "$NAME" --endpoint-name "$1" --query '[state, updateStatus, domainName]' --output text)
    case "$out" in Active*Successful*|Active*None*) echo "$1: $out"; return 0 ;; *Failed*) echo "$1 failed: $out" >&2; return 1 ;; esac
    sleep 5
  done
  echo "$1 did not settle" >&2
  return 1
}
wait_endpoint dev

if ! "${LW[@]}" get-web-function-endpoint --function-name "$NAME" --endpoint-name global >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  "${LW[@]}" create-web-function-endpoint --function-name "$NAME" --endpoint-name global \
    --endpoint-type MultiRegion --regions $REGIONS --auth-type ApplicationManaged \
    --revision-weights "[{\"revisionId\":\"$REV\",\"weight\":100}]" >/dev/null
  echo "created global endpoint"
elif [ -n "${CANARY:-}" ]; then
  CURRENT=$("${LW[@]}" get-web-function-endpoint --function-name "$NAME" --endpoint-name global --query 'revisionWeights[0].revisionId' --output text)
  "${LW[@]}" update-web-function-endpoint --function-name "$NAME" --endpoint-name global \
    --revision-weights "[{\"revisionId\":\"$CURRENT\",\"weight\":$((100 - CANARY))},{\"revisionId\":\"$REV\",\"weight\":$CANARY}]" >/dev/null
  echo "global: $CANARY% to $REV, rest on $CURRENT"
elif [ -n "${PROMOTE:-}" ]; then
  "${LW[@]}" update-web-function-endpoint --function-name "$NAME" --endpoint-name global \
    --revision-weights "[{\"revisionId\":\"$REV\",\"weight\":100}]" >/dev/null
  echo "global: 100% to $REV"
fi
wait_endpoint global
"${LW[@]}" get-web-function-endpoint --function-name "$NAME" --endpoint-name global \
  --query 'regionalEndpoints[].[region || regionName, state, updateStatus]' --output text || true
