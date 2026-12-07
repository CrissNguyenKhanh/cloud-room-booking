#!/usr/bin/env bash
set -euo pipefail

if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_ENVIRONMENT:-} != github-hosted || ${GITHUB_REF:-} != refs/heads/test/commerce-runtime-verification ]]; then
  echo "Compose smoke requires the isolated GitHub-hosted runtime branch" >&2
  exit 1
fi
umask 077
env_file=$(mktemp "${RUNNER_TEMP}/commerce-compose.XXXXXX")
export ENV_FILE="$env_file"
project=commerce014ci
compose() { docker compose --project-name "$project" --env-file "$env_file" "$@"; }
cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -f -- "$env_file"
}
trap cleanup EXIT

dbpass=$(openssl rand -hex 20)
jwt=$(openssl rand -hex 32)
internal=$(openssl rand -hex 32)
for value in "$dbpass" "$jwt" "$internal"; do printf '::add-mask::%s\n' "$value"; done
cat > "$env_file" <<EOF
NODE_ENV=production
FRONTEND_ORIGIN=http://127.0.0.1:5173
POSTGRES_DB=cloudstay_lab
POSTGRES_ADMIN_USER=commerce_smoke
POSTGRES_ADMIN_PASSWORD=$dbpass
IDENTITY_DB_USER=identity_user
IDENTITY_DB_PASSWORD=$dbpass
BOOKING_DB_USER=booking_user
BOOKING_DB_PASSWORD=$dbpass
NOTIFICATION_DB_USER=notification_user
NOTIFICATION_DB_PASSWORD=$dbpass
IDENTITY_DATABASE_URL=postgresql://identity_user:$dbpass@postgres:5432/cloudstay_lab
BOOKING_DATABASE_URL=postgresql://booking_user:$dbpass@postgres:5432/cloudstay_lab
NOTIFICATION_DATABASE_URL=postgresql://notification_user:$dbpass@postgres:5432/cloudstay_lab
IDENTITY_SERVICE_URL=http://identity-service:3000
NOTIFICATION_SERVICE_URL=http://notification-service:3000
JWT_SECRET=$jwt
JWT_ISSUER=commerce-docker-ci
JWT_AUDIENCE=commerce-docker-ci
INTERNAL_SERVICE_KEY=$internal
PAYMENT_MOCK_DEMO_ENABLED=false
SEED_DEMO_ACCOUNTS=false
EOF

compose config --quiet
compose build identity-service booking-service notification-service
compose up --no-build --wait --wait-timeout 145
for port in 3001 3002 3003; do
  for endpoint in health ready; do
    curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:$port/$endpoint" >/dev/null
  done
done
for service in identity-service booking-service notification-service; do
  compose exec -T "$service" node -e "Promise.all(['identity-service','booking-service','notification-service'].map(async hostname=>{const res=await fetch('http://'+hostname+':3000/ready',{signal:AbortSignal.timeout(5000)}); if(!res.ok) throw Error(hostname)})).catch(e=>{console.error(e.message);process.exit(1)})"
done
for entry in 'identity 2' 'booking 15' 'notification 3'; do
  read -r schema expected <<< "$entry"
  count=$(compose exec -T postgres psql -U commerce_smoke -d cloudstay_lab -Atqc "SELECT count(*) FROM $schema.schema_migrations")
  test "$count" = "$expected"
  printf '%s ledger %s\n' "$schema" "$count"
done
echo 'PASS three Docker images, clean isolated PostgreSQL startup, service DNS, health and readiness'
