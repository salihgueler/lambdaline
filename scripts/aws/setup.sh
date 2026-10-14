#!/usr/bin/env bash
# One-time AWS setup for LambdaLine: execution role, versioned code bucket and
# a DynamoDB global table in every Region the Web Function serves from.
# Safe to re-run: every step skips what already exists.
set -euo pipefail

: "${AWS_PROFILE:?set AWS_PROFILE}"
HOME_REGION="${HOME_REGION:-eu-west-1}"
REPLICAS="${REPLICAS:-us-east-1 ap-northeast-1}"
# The AWS resources keep their original "ghostline" names: renaming the
# function would mean a new global endpoint URL.
NAME="${FUNCTION_NAME:-ghostline}"
TABLE="${TABLE_NAME:-ghostline-runs}"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET="${CODE_BUCKET:-$NAME-code-$ACCOUNT-$HOME_REGION}"
ROLE="$NAME-web-role"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo "account=$ACCOUNT home=$HOME_REGION replicas=[$REPLICAS] bucket=$BUCKET table=$TABLE"

# ── Execution role ────────────────────────────────────────────────────────
if ! aws iam get-role --role-name "$ROLE" >/dev/null 2>&1; then
  cat >"$WORK/trust.json" <<'JSON'
{ "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Principal": { "Service": "lambda.amazonaws.com" }, "Action": "sts:AssumeRole" }] }
JSON
  aws iam create-role --role-name "$ROLE" --assume-role-policy-document "file://$WORK/trust.json" >/dev/null
  echo "created role $ROLE"
fi
cat >"$WORK/policy.json" <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "Logs", "Effect": "Allow",
      "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
      "Resource": ["arn:aws:logs:*:$ACCOUNT:log-group:/aws/lambda/web/$NAME:*",
                   "arn:aws:logs:*:$ACCOUNT:log-group:/aws/lambda/web/$NAME.local:*"] },
    { "Sid": "Runs", "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
      "Resource": ["arn:aws:dynamodb:*:$ACCOUNT:table/$TABLE", "arn:aws:dynamodb:*:$ACCOUNT:table/$TABLE/index/byTime"] }
  ]
}
JSON
aws iam put-role-policy --role-name "$ROLE" --policy-name "$NAME-runtime" --policy-document "file://$WORK/policy.json"
echo "role policy ok"

# ── Code bucket (versioned, private) ──────────────────────────────────────
if ! aws s3api head-bucket --bucket "$BUCKET" --region "$HOME_REGION" 2>/dev/null; then
  if [ "$HOME_REGION" = "us-east-1" ]; then
    aws s3api create-bucket --bucket "$BUCKET" --region "$HOME_REGION" >/dev/null
  else
    aws s3api create-bucket --bucket "$BUCKET" --region "$HOME_REGION" --create-bucket-configuration "LocationConstraint=$HOME_REGION" >/dev/null
  fi
  echo "created bucket $BUCKET"
fi
aws s3api put-public-access-block --bucket "$BUCKET" --region "$HOME_REGION" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-versioning --bucket "$BUCKET" --region "$HOME_REGION" --versioning-configuration Status=Enabled
cat >"$WORK/bucket.json" <<JSON
{ "Version": "2012-10-17",
  "Statement": [{ "Sid": "AllowLambdaWebFunctionCodeAccess", "Effect": "Allow",
    "Principal": { "Service": "lambda.amazonaws.com" },
    "Action": ["s3:GetObject", "s3:GetObjectVersion"],
    "Resource": "arn:aws:s3:::$BUCKET/*",
    "Condition": { "ArnLike": { "aws:SourceArn": "arn:aws:lambda:$HOME_REGION:$ACCOUNT:web-function/$NAME/revision/*" } } }] }
JSON
aws s3api put-bucket-policy --bucket "$BUCKET" --region "$HOME_REGION" --policy "file://$WORK/bucket.json"
echo "bucket ok"

# ── DynamoDB global table ─────────────────────────────────────────────────
if ! aws dynamodb describe-table --table-name "$TABLE" --region "$HOME_REGION" >/dev/null 2>&1; then
  aws dynamodb create-table --region "$HOME_REGION" --table-name "$TABLE" \
    --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S AttributeName=ticks,AttributeType=N \
    --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
    --global-secondary-indexes '[{"IndexName":"byTime","KeySchema":[{"AttributeName":"pk","KeyType":"HASH"},{"AttributeName":"ticks","KeyType":"RANGE"}],"Projection":{"ProjectionType":"INCLUDE","NonKeyAttributes":["playerId","name","region","createdAt"]}}]' \
    --stream-specification StreamEnabled=true,StreamViewType=NEW_AND_OLD_IMAGES >/dev/null
  echo "creating table $TABLE"
  aws dynamodb wait table-exists --table-name "$TABLE" --region "$HOME_REGION"
  aws dynamodb update-time-to-live --table-name "$TABLE" --region "$HOME_REGION" \
    --time-to-live-specification Enabled=true,AttributeName=expiresAt >/dev/null
fi

wait_active() {
  for _ in $(seq 1 120); do
    status=$(aws dynamodb describe-table --table-name "$TABLE" --region "$HOME_REGION" \
      --query "join(',', [Table.TableStatus, join(',', Table.Replicas[].ReplicaStatus || \`[]\`)])" --output text)
    case "$status" in *CREATING*|*UPDATING*) sleep 10 ;; *) echo "table: $status"; return 0 ;; esac
  done
  echo "table did not settle" >&2
  return 1
}

for r in $REPLICAS; do
  existing=$(aws dynamodb describe-table --table-name "$TABLE" --region "$HOME_REGION" --query "Table.Replicas[].RegionName" --output text)
  if ! printf '%s\n' "$existing" | tr '\t' '\n' | grep -qx "$r"; then
    wait_active
    aws dynamodb update-table --table-name "$TABLE" --region "$HOME_REGION" \
      --replica-updates "[{\"Create\":{\"RegionName\":\"$r\"}}]" >/dev/null
    echo "adding replica $r"
  fi
done
wait_active
for r in $REPLICAS; do
  ttl=$(aws dynamodb describe-time-to-live --table-name "$TABLE" --region "$r" --query TimeToLiveDescription.TimeToLiveStatus --output text 2>/dev/null || echo none)
  if [ "$ttl" = "DISABLED" ]; then
    aws dynamodb update-time-to-live --table-name "$TABLE" --region "$r" \
      --time-to-live-specification Enabled=true,AttributeName=expiresAt >/dev/null && echo "ttl enabled in $r"
  fi
done
echo "setup done"
