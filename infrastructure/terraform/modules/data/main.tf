# The database, the cache, and the secrets the application reads at start-up.
variable "name" { type = string }
variable "vpc_id" { type = string }
variable "private_subnet_ids" { type = list(string) }
variable "tasks_security_group_id" { type = string }

variable "multi_az" {
  type    = bool
  default = false
}
variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}
variable "db_allocated_storage" {
  type    = number
  default = 20
}
variable "db_engine_version" {
  type        = string
  default     = "18"
  description = "Check what RDS offers in the region first: aws rds describe-db-engine-versions --engine postgres --region ap-south-1"
}
variable "backup_retention_days" {
  type    = number
  default = 7
}
variable "deletion_protection" {
  type    = bool
  default = true
}
variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}
variable "redis_replicas" {
  type        = number
  default     = 0
  description = "Copies of the cache in other zones. 0 for staging; 1 or more for production."
}

# --- Passwords and keys, generated once and kept only in Secrets Manager and Terraform state ---

resource "random_password" "db_owner" {
  length  = 32
  special = false
}
resource "random_password" "db_app" {
  length  = 32
  special = false
}
resource "random_password" "redis" {
  length  = 32
  special = false
}
resource "random_password" "jwt" {
  length  = 64
  special = false
}
resource "random_password" "two_factor" {
  length  = 64
  special = false
}

# --- PostgreSQL ---

resource "aws_db_subnet_group" "this" {
  name       = var.name
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "db" {
  name_prefix = "${var.name}-db-"
  description = "PostgreSQL: only the application containers"
  vpc_id      = var.vpc_id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_ingress_rule" "db_from_tasks" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = var.tasks_security_group_id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_db_instance" "this" {
  identifier                      = var.name
  engine                          = "postgres"
  engine_version                  = var.db_engine_version
  instance_class                  = var.db_instance_class
  allocated_storage               = var.db_allocated_storage
  max_allocated_storage           = var.db_allocated_storage * 5
  storage_type                    = "gp3"
  storage_encrypted               = true
  db_name                         = "integris"
  username                        = "integris_migrator"
  password                        = random_password.db_owner.result
  db_subnet_group_name            = aws_db_subnet_group.this.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  publicly_accessible             = false
  multi_az                        = var.multi_az
  backup_retention_period         = var.backup_retention_days
  backup_window                   = "21:00-22:00" # 02:30-03:30 India time
  maintenance_window              = "sun:22:30-sun:23:30"
  copy_tags_to_snapshot           = true
  deletion_protection             = var.deletion_protection
  skip_final_snapshot             = false
  final_snapshot_identifier       = "${var.name}-final"
  auto_minor_version_upgrade      = true
  performance_insights_enabled    = true
  enabled_cloudwatch_logs_exports = ["postgresql", "upgrade"]

  lifecycle { prevent_destroy = true }
}

# --- Redis (the event queue and the sign-in limits) ---

resource "aws_elasticache_subnet_group" "this" {
  name       = var.name
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "redis" {
  name_prefix = "${var.name}-redis-"
  description = "Redis: only the application containers"
  vpc_id      = var.vpc_id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_ingress_rule" "redis_from_tasks" {
  security_group_id            = aws_security_group.redis.id
  referenced_security_group_id = var.tasks_security_group_id
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
}

# Queued events live here until the worker stores them, so memory must never be evicted.
resource "aws_elasticache_parameter_group" "this" {
  name   = "${var.name}-redis"
  family = "redis7"
  parameter {
    name  = "maxmemory-policy"
    value = "noeviction"
  }
}

resource "aws_elasticache_replication_group" "this" {
  replication_group_id       = var.name
  description                = "Integris queue and limits"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = var.redis_node_type
  num_cache_clusters         = 1 + var.redis_replicas
  automatic_failover_enabled = var.redis_replicas > 0
  multi_az_enabled           = var.redis_replicas > 0
  parameter_group_name       = aws_elasticache_parameter_group.this.name
  subnet_group_name          = aws_elasticache_subnet_group.this.name
  security_group_ids         = [aws_security_group.redis.id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.redis.result
  snapshot_retention_limit   = 3
  snapshot_window            = "21:00-22:00"
  apply_immediately          = false
}

# --- Secrets Manager: what the containers read when they start ---

locals {
  db_host        = aws_db_instance.this.address
  db_app_url     = "postgresql://integris_app:${random_password.db_app.result}@${local.db_host}:5432/integris?sslmode=require"
  db_migrate_url = "postgresql://integris_migrator:${random_password.db_owner.result}@${local.db_host}:5432/integris?sslmode=require"
  redis_url      = "rediss://:${random_password.redis.result}@${aws_elasticache_replication_group.this.primary_endpoint_address}:6379"
  generated = {
    DATABASE_URL           = local.db_app_url
    DATABASE_MIGRATION_URL = local.db_migrate_url
    APP_DB_PASSWORD        = random_password.db_app.result
    REDIS_URL              = local.redis_url
    JWT_ACCESS_SECRET      = random_password.jwt.result
    TWO_FACTOR_KEY         = random_password.two_factor.result
  }
  # Filled in by a person, outside Terraform, when the feature is switched on.
  external = ["SMTP_URL", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]
}

resource "aws_secretsmanager_secret" "generated" {
  for_each                = local.generated
  name                    = "${var.name}/${each.key}"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "generated" {
  for_each      = local.generated
  secret_id     = aws_secretsmanager_secret.generated[each.key].id
  secret_string = each.value
}

resource "aws_secretsmanager_secret" "external" {
  for_each                = toset(local.external)
  name                    = "${var.name}/${each.key}"
  description             = "Set by hand: aws secretsmanager put-secret-value --secret-id ${var.name}/${each.key} --secret-string ..."
  recovery_window_in_days = 7
}

output "db_identifier" { value = aws_db_instance.this.identifier }
output "redis_replication_group_id" { value = aws_elasticache_replication_group.this.id }
output "generated_secret_arns" { value = { for key, secret in aws_secretsmanager_secret.generated : key => secret.arn } }
output "external_secret_arns" { value = { for key, secret in aws_secretsmanager_secret.external : key => secret.arn } }
