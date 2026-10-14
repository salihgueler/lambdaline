#!/usr/bin/env bash
# Remove everything setup.sh and deploy.sh created. Asks before deleting.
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
LW=(aws lambda-web --region "$HOME_REGION")

echo "This deletes web function $NAME, table $TABLE (all replicas, all runs), bucket $BUCKET and role $NAME-web-role in account $ACCOUNT."
read -r -p "Type the function name to confirm: " answer
[ "$answer" = "$NAME" ] || { echo "aborted"; exit 1; }

for ep in global dev; do
  "${LW[@]}" delete-web-function-endpoint --function-name "$NAME" --endpoint-name "$ep" 2>/dev/null && echo "deleted endpoint $ep" || true
done
sleep 10
"${LW[@]}" delete-web-function --function-name "$NAME" 2>/dev/null && echo "deleted function" || true

for r in $REPLICAS; do
  aws dynamodb update-table --table-name "$TABLE" --region "$HOME_REGION" --replica-updates "[{\"Delete\":{\"RegionName\":\"$r\"}}]" >/dev/null 2>&1 && echo "removing replica $r" || true
  sleep 60
done
aws dynamodb delete-table --table-name "$TABLE" --region "$HOME_REGION" >/dev/null 2>&1 && echo "deleted table" || true

# Empty the versioned bucket, then delete it.
VERSIONS=$(mktemp)
aws s3api list-object-versions --bucket "$BUCKET" --region "$HOME_REGION" --output json \
  --query '{Objects: [Versions[], DeleteMarkers[]][][].{Key: Key, VersionId: VersionId}}' > "$VERSIONS" 2>/dev/null || true
if grep -q VersionId "$VERSIONS" 2>/dev/null; then
  aws s3api delete-objects --bucket "$BUCKET" --region "$HOME_REGION" --delete "file://$VERSIONS" >/dev/null
fi
rm -f "$VERSIONS"
aws s3api delete-bucket --bucket "$BUCKET" --region "$HOME_REGION" 2>/dev/null && echo "deleted bucket" || true

aws iam delete-role-policy --role-name "$NAME-web-role" --policy-name "$NAME-runtime" 2>/dev/null || true
aws iam delete-role --role-name "$NAME-web-role" 2>/dev/null && echo "deleted role" || true
echo "Log groups /aws/lambda/web/$NAME* are kept; delete them in CloudWatch if you want them gone."
