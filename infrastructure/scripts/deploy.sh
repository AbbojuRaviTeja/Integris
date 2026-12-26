#!/usr/bin/env bash
# Releases one image tag to one environment, safely. Used by the deploy workflow; also usable by hand.
#   deploy.sh <environment> <image-tag>
# Needs: aws CLI (signed in to the right account), jq. Reads the environment's Terraform outputs
# from variables so nothing is guessed:
#   CLUSTER, BACKEND_REPO, FRONTEND_REPO, MIGRATE_FAMILY, SUBNETS (comma separated), SECURITY_GROUP
# Steps: 1) run the database migration as its own task and stop if it fails;
#        2) register new task definitions with the new image and update the services;
#        3) wait until they are stable. ECS rolls back by itself if the new containers never get healthy.
# Rolling back is the same command with the previous tag (see docs/operations/runbook.md).
set -euo pipefail

environment="${1:?environment}"
tag="${2:?image tag}"
: "${CLUSTER:?}" "${BACKEND_REPO:?}" "${FRONTEND_REPO:?}" "${MIGRATE_FAMILY:?}" "${SUBNETS:?}" "${SECURITY_GROUP:?}"
name="integris-${environment}"

echo "Releasing ${tag} to ${environment}"

# 1) Migration. Migrations must be written so the previous version still works while they run
#    (add before use, remove after the old code is gone): see docs/deployment/migrations.md.
migrate_def=$(aws ecs describe-task-definition --task-definition "$MIGRATE_FAMILY" --query taskDefinition --output json \
  | jq --arg image "${BACKEND_REPO}:${tag}" '.containerDefinitions[0].image = $image
      | del(.taskDefinitionArn,.revision,.status,.requiresAttributes,.compatibilities,.registeredAt,.registeredBy)')
migrate_arn=$(aws ecs register-task-definition --cli-input-json "$migrate_def" --query taskDefinition.taskDefinitionArn --output text)
task_arn=$(aws ecs run-task --cluster "$CLUSTER" --launch-type FARGATE --task-definition "$migrate_arn" \
  --network-configuration "awsvpcConfiguration={subnets=[${SUBNETS}],securityGroups=[${SECURITY_GROUP}],assignPublicIp=DISABLED}" \
  --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$task_arn"
exit_code=$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$task_arn" --query 'tasks[0].containers[0].exitCode' --output text)
if [ "$exit_code" != "0" ]; then
  echo "The migration failed (exit code ${exit_code}). Nothing was released. Logs: /integris/${name}/migrate" >&2
  exit 1
fi

# 2) New versions of the services.
update_service() {
  local service="$1" repo="$2"
  local current def new_arn
  current=$(aws ecs describe-services --cluster "$CLUSTER" --services "$service" --query 'services[0].taskDefinition' --output text)
  def=$(aws ecs describe-task-definition --task-definition "$current" --query taskDefinition --output json \
    | jq --arg image "${repo}:${tag}" '.containerDefinitions[0].image = $image
        | del(.taskDefinitionArn,.revision,.status,.requiresAttributes,.compatibilities,.registeredAt,.registeredBy)')
  new_arn=$(aws ecs register-task-definition --cli-input-json "$def" --query taskDefinition.taskDefinitionArn --output text)
  aws ecs update-service --cluster "$CLUSTER" --service "$service" --task-definition "$new_arn" >/dev/null
  echo "$service -> $new_arn"
}
update_service api "$BACKEND_REPO"
update_service worker "$BACKEND_REPO"
update_service web "$FRONTEND_REPO"

# 3) Wait. A failed wait means the new version did not become healthy.
aws ecs wait services-stable --cluster "$CLUSTER" --services api worker web
echo "Released ${tag} to ${environment}."
