# Where the application runs: images, load balancer, containers, permissions, and alarms.
data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  region = data.aws_region.current.region
  # The web app calls the API by this private name, never over the internet.
  api_internal_url = "http://api.integris.internal:3001"
  repos            = ["backend", "frontend"]
  image            = { for repo in local.repos : repo => "${aws_ecr_repository.this[repo].repository_url}:${var.image_tag}" }
}

# --- Images ---

resource "aws_ecr_repository" "this" {
  for_each             = toset(local.repos)
  name                 = "integris/${var.environment}/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "KMS" }
}

resource "aws_ecr_lifecycle_policy" "this" {
  for_each   = aws_ecr_repository.this
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 30 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 }
      action       = { type = "expire" }
    }]
  })
}

# --- Address and certificate ---

data "aws_route53_zone" "this" {
  name         = var.hosted_zone_name
  private_zone = false
}

resource "aws_acm_certificate" "this" {
  domain_name       = var.domain_name
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "validation" {
  for_each = {
    for option in aws_acm_certificate.this.domain_validation_options : option.domain_name => {
      name   = option.resource_record_name
      record = option.resource_record_value
      type   = option.resource_record_type
    }
  }
  zone_id         = data.aws_route53_zone.this.zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "this" {
  certificate_arn         = aws_acm_certificate.this.arn
  validation_record_fqdns = [for record in aws_route53_record.validation : record.fqdn]
}

resource "aws_route53_record" "app" {
  zone_id = data.aws_route53_zone.this.zone_id
  name    = var.domain_name
  type    = "A"
  alias {
    name                   = aws_lb.this.dns_name
    zone_id                = aws_lb.this.zone_id
    evaluate_target_health = true
  }
}

# --- Load balancer ---

resource "aws_lb" "this" {
  name                       = var.name
  load_balancer_type         = "application"
  security_groups            = [var.alb_security_group_id]
  subnets                    = var.public_subnet_ids
  drop_invalid_header_fields = true
  idle_timeout               = 60
  enable_deletion_protection = var.environment == "production"
}

resource "aws_lb_target_group" "web" {
  name        = "${var.name}-web"
  port        = 3000
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  health_check {
    path                = "/login"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 15
  }
  deregistration_delay = 30
}

resource "aws_lb_target_group" "api" {
  name        = "${var.name}-api"
  port        = 3001
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  health_check {
    # Readiness: the database and Redis must answer, or the container gets no traffic.
    path                = "/v1/health/ready"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 15
  }
  deregistration_delay = 30
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.this.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.this.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.this.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}

# Only what customers' software needs is sent to the API from the internet: sending events, and
# payment provider messages. Everything else under /v1 is reached by the web app over the private network.
resource "aws_lb_listener_rule" "public_api" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
  condition {
    path_pattern { values = ["/v1/events/ingest", "/v1/billing/webhook"] }
  }
}

# --- Containers ---

resource "aws_ecs_cluster" "this" {
  name = var.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_service_discovery_private_dns_namespace" "this" {
  # The same in every environment (each has its own network), so one web image works in all of them.
  name = "integris.internal"
  vpc  = var.vpc_id
}

resource "aws_service_discovery_service" "api" {
  name = "api"
  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.this.id
    dns_records {
      type = "A"
      ttl  = 10
    }
  }
  health_check_custom_config { failure_threshold = 1 }
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = toset(["api", "web", "worker", "migrate"])
  name              = "/integris/${var.name}/${each.key}"
  retention_in_days = var.log_retention_days
}

# What the platform may do on the containers' behalf at start-up: fetch images, write logs,
# and read exactly the secrets listed here.
resource "aws_iam_role" "execution" {
  name = "${var.name}-task-execution"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy_attachment" "execution_managed" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secrets" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = concat(values(var.generated_secret_arns), values(var.external_secret_arns))
    }]
  })
}

# What the running application itself may do. Today: nothing in AWS, so a stolen container has no AWS permissions.
resource "aws_iam_role" "task" {
  name = "${var.name}-task"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

locals {
  secret_ref = merge(
    { for key, arn in var.generated_secret_arns : key => arn },
    { for key, arn in var.external_secret_arns : key => arn },
  )
  secrets = {
    api = [
      for key in ["DATABASE_URL", "REDIS_URL", "JWT_ACCESS_SECRET", "TWO_FACTOR_KEY", "SMTP_URL", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] :
      { name = key, valueFrom = local.secret_ref[key] }
    ]
    worker = [
      for key in ["DATABASE_URL", "REDIS_URL", "JWT_ACCESS_SECRET", "TWO_FACTOR_KEY", "SMTP_URL"] :
      { name = key, valueFrom = local.secret_ref[key] }
    ]
    migrate = [
      for key in ["DATABASE_MIGRATION_URL", "APP_DB_PASSWORD"] :
      { name = key, valueFrom = local.secret_ref[key] }
    ]
  }
  app_url = "https://${var.domain_name}"
  common_environment = [
    { name = "NODE_ENV", value = "production" },
    { name = "APP_URL", value = local.app_url },
    { name = "LOG_FORMAT", value = "json" },
    { name = "EVENT_PIPELINE", value = "redis" },
    { name = "METRICS_HOST", value = "0.0.0.0" },
  ]
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${var.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name                   = "api"
    image                  = local.image["backend"]
    essential              = true
    readonlyRootFilesystem = true
    portMappings           = [{ containerPort = 3001 }, { containerPort = 9464 }]
    environment            = local.common_environment
    secrets                = local.secrets.api
    stopTimeout            = 30
    healthCheck = {
      command  = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:3001/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))\""]
      interval = 15, timeout = 5, retries = 3, startPeriod = 30
    }
    logConfiguration = {
      logDriver = "awslogs"
      options   = { "awslogs-group" = aws_cloudwatch_log_group.app["api"].name, "awslogs-region" = local.region, "awslogs-stream-prefix" = "api" }
    }
  }])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${var.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.worker_cpu
  memory                   = var.worker_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name                   = "worker"
    image                  = local.image["backend"]
    essential              = true
    readonlyRootFilesystem = true
    command                = ["node", "dist/worker.js"]
    portMappings           = [{ containerPort = 9465 }]
    environment            = local.common_environment
    secrets                = local.secrets.worker
    stopTimeout            = 60
    healthCheck = {
      command  = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:9465/metrics').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))\""]
      interval = 30, timeout = 5, retries = 3, startPeriod = 40
    }
    logConfiguration = {
      logDriver = "awslogs"
      options   = { "awslogs-group" = aws_cloudwatch_log_group.app["worker"].name, "awslogs-region" = local.region, "awslogs-stream-prefix" = "worker" }
    }
  }])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${var.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.web_cpu
  memory                   = var.web_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name         = "web"
    image        = local.image["frontend"]
    essential    = true
    portMappings = [{ containerPort = 3000 }]
    environment  = [{ name = "NODE_ENV", value = "production" }]
    stopTimeout  = 30
    logConfiguration = {
      logDriver = "awslogs"
      options   = { "awslogs-group" = aws_cloudwatch_log_group.app["web"].name, "awslogs-region" = local.region, "awslogs-stream-prefix" = "web" }
    }
  }])
}

# Run on demand by the release pipeline, before the new version starts: database role and migrations.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${var.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name      = "migrate"
    image     = local.image["backend"]
    essential = true
    command   = ["node", "scripts/release.js"]
    environment = [
      { name = "NODE_ENV", value = "production" },
      # Prisma's own database tool reads this file for the certificate authority.
      { name = "SSL_CERT_FILE", value = "/app/certs/rds-ca.pem" },
    ]
    secrets = local.secrets.migrate
    logConfiguration = {
      logDriver = "awslogs"
      options   = { "awslogs-group" = aws_cloudwatch_log_group.app["migrate"].name, "awslogs-region" = local.region, "awslogs-stream-prefix" = "migrate" }
    }
  }])
}

resource "aws_ecs_service" "api" {
  name                               = "api"
  cluster                            = aws_ecs_cluster.this.id
  task_definition                    = aws_ecs_task_definition.api.arn
  desired_count                      = var.api_count
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60
  # A release that never becomes healthy is rolled back by ECS by itself.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [var.tasks_security_group_id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3001
  }
  service_registries { registry_arn = aws_service_discovery_service.api.arn }
  # The release pipeline changes the task definition (new image) and Application Auto Scaling
  # changes the count; Terraform must not undo either.
  lifecycle { ignore_changes = [desired_count, task_definition] }
  depends_on = [aws_lb_listener.https]
}

resource "aws_ecs_service" "web" {
  name                               = "web"
  cluster                            = aws_ecs_cluster.this.id
  task_definition                    = aws_ecs_task_definition.web.arn
  desired_count                      = var.web_count
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [var.tasks_security_group_id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3000
  }
  # The release pipeline changes the task definition (new image) and Application Auto Scaling
  # changes the count; Terraform must not undo either.
  lifecycle { ignore_changes = [desired_count, task_definition] }
  depends_on = [aws_lb_listener.https]
}

resource "aws_ecs_service" "worker" {
  name                               = "worker"
  cluster                            = aws_ecs_cluster.this.id
  task_definition                    = aws_ecs_task_definition.worker.arn
  desired_count                      = var.worker_count
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [var.tasks_security_group_id]
    assign_public_ip = false
  }
  # The release pipeline changes the task definition (new image) and Application Auto Scaling
  # changes the count; Terraform must not undo either.
  lifecycle { ignore_changes = [desired_count, task_definition] }
}

# The API adds containers when it is busy.
resource "aws_appautoscaling_target" "api" {
  max_capacity       = var.api_max_count
  min_capacity       = var.api_count
  resource_id        = "service/${aws_ecs_cluster.this.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "api_cpu" {
  name               = "${var.name}-api-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension
  service_namespace  = aws_appautoscaling_target.api.service_namespace
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
  }
}

# --- Alarms ---

resource "aws_sns_topic" "alarms" {
  name = "${var.name}-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

locals {
  alarms = {
    alb_5xx = {
      namespace   = "AWS/ApplicationELB", metric = "HTTPCode_Target_5XX_Count", statistic = "Sum", threshold = 20, period = 300, periods = 2,
      operator    = "GreaterThanThreshold", dimensions = { LoadBalancer = aws_lb.this.arn_suffix },
      description = "The application is answering many requests with server errors."
    }
    alb_unhealthy_api = {
      namespace   = "AWS/ApplicationELB", metric = "UnHealthyHostCount", statistic = "Maximum", threshold = 0, period = 60, periods = 5,
      operator    = "GreaterThanThreshold", dimensions = { LoadBalancer = aws_lb.this.arn_suffix, TargetGroup = aws_lb_target_group.api.arn_suffix },
      description = "An API container is failing its readiness check (database or Redis unreachable?)."
    }
    db_cpu = {
      namespace   = "AWS/RDS", metric = "CPUUtilization", statistic = "Average", threshold = 80, period = 300, periods = 3,
      operator    = "GreaterThanThreshold", dimensions = { DBInstanceIdentifier = var.db_identifier },
      description = "The database is using most of its processor."
    }
    db_storage = {
      namespace   = "AWS/RDS", metric = "FreeStorageSpace", statistic = "Minimum", threshold = 5368709120, period = 300, periods = 1,
      operator    = "LessThanThreshold", dimensions = { DBInstanceIdentifier = var.db_identifier },
      description = "The database has under 5 GB of free space."
    }
    db_connections = {
      namespace   = "AWS/RDS", metric = "DatabaseConnections", statistic = "Maximum", threshold = 80, period = 300, periods = 2,
      operator    = "GreaterThanThreshold", dimensions = { DBInstanceIdentifier = var.db_identifier },
      description = "The database has many open connections."
    }
    redis_memory = {
      namespace   = "AWS/ElastiCache", metric = "DatabaseMemoryUsagePercentage", statistic = "Maximum", threshold = 75, period = 300, periods = 2,
      operator    = "GreaterThanThreshold", dimensions = { ReplicationGroupId = var.redis_replication_group_id },
      description = "Redis is over 75% full. It holds queued events and refuses writes when full."
    }
    worker_running = {
      namespace   = "ECS/ContainerInsights", metric = "RunningTaskCount", statistic = "Minimum", threshold = 1, period = 60, periods = 5,
      operator    = "LessThanThreshold", dimensions = { ClusterName = aws_ecs_cluster.this.name, ServiceName = "worker" },
      description = "No worker is running: events are accepted but not processed."
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "this" {
  for_each            = local.alarms
  alarm_name          = "${var.name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  statistic           = each.value.statistic
  threshold           = each.value.threshold
  period              = each.value.period
  evaluation_periods  = each.value.periods
  comparison_operator = each.value.operator
  dimensions          = each.value.dimensions
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

# --- Deploying from GitHub without stored keys ---

resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
  lifecycle {
    # One per AWS account. In an account that already has it, import it instead of creating a second.
    ignore_changes = [thumbprint_list]
  }
}

resource "aws_iam_role" "deploy" {
  name = "${var.name}-github-deploy"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        # Only workflows of this repository, running for this GitHub environment, may become this role.
        StringLike = { "token.actions.githubusercontent.com:sub" = "repo:${var.github_repository}:environment:${var.environment}" }
      }
    }]
  })
}

resource "aws_iam_role_policy" "deploy" {
  role = aws_iam_role.deploy.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "LoginToRegistry"
        Effect   = "Allow"
        Action   = ["ecr:GetAuthorizationToken"]
        Resource = "*"
      },
      {
        Sid      = "PushImages"
        Effect   = "Allow"
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:BatchGetImage", "ecr:DescribeImages"]
        Resource = [for repo in aws_ecr_repository.this : repo.arn]
      },
      {
        Sid      = "RegisterAndUpdate"
        Effect   = "Allow"
        Action   = ["ecs:RegisterTaskDefinition", "ecs:DescribeTaskDefinition", "ecs:ListTaskDefinitions"]
        Resource = "*"
      },
      {
        Sid    = "UpdateServices"
        Effect = "Allow"
        Action = ["ecs:UpdateService", "ecs:DescribeServices"]
        Resource = [
          "arn:aws:ecs:${local.region}:${data.aws_caller_identity.current.account_id}:service/${aws_ecs_cluster.this.name}/*",
        ]
      },
      {
        Sid       = "RunMigration"
        Effect    = "Allow"
        Action    = ["ecs:RunTask", "ecs:DescribeTasks"]
        Resource  = ["*"]
        Condition = { ArnEquals = { "ecs:cluster" = aws_ecs_cluster.this.arn } }
      },
      {
        Sid      = "PassOnlyTheTaskRoles"
        Effect   = "Allow"
        Action   = ["iam:PassRole"]
        Resource = [aws_iam_role.execution.arn, aws_iam_role.task.arn]
      },
      {
        Sid      = "ReadMigrationLogs"
        Effect   = "Allow"
        Action   = ["logs:GetLogEvents"]
        Resource = "${aws_cloudwatch_log_group.app["migrate"].arn}:*"
      },
    ]
  })
}

# --- Bucket for database exports and backup copies ---

resource "aws_s3_bucket" "backups" {
  bucket = "${var.name}-backups-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket                  = aws_s3_bucket.backups.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "aws:kms"
    }
  }
}

resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    id     = "expire-old-exports"
    status = "Enabled"
    filter {}
    expiration { days = 90 }
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}

output "alb_dns_name" { value = aws_lb.this.dns_name }
output "app_url" { value = local.app_url }
output "cluster_name" { value = aws_ecs_cluster.this.name }
output "ecr_repositories" { value = { for key, repo in aws_ecr_repository.this : key => repo.repository_url } }
output "deploy_role_arn" { value = aws_iam_role.deploy.arn }
output "alarm_topic_arn" { value = aws_sns_topic.alarms.arn }
output "migrate_task_family" { value = aws_ecs_task_definition.migrate.family }
output "private_subnet_ids" { value = var.private_subnet_ids }
output "tasks_security_group_id" { value = var.tasks_security_group_id }
