# The production environment. Everything here is created by:
#   terraform init -backend-config=backend.hcl
#   terraform plan -out plan.tfplan      (read it)
#   terraform apply plan.tfplan          (only after the plan has been reviewed by a person)
terraform {
  required_version = ">= 1.9"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # Where the state lives is given in backend.hcl, which is not committed (see backend.hcl.example).
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "integris", Environment = "production", ManagedBy = "terraform" }
  }
}

variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "domain_name" { type = string }
variable "hosted_zone_name" { type = string }
variable "alarm_email" { type = string }
variable "github_repository" { type = string }
variable "image_tag" {
  type    = string
  default = "latest"
}

locals {
  name = "integris-production"
  azs  = ["${var.region}a", "${var.region}b"]
}

module "network" {
  source             = "../../modules/network"
  name               = local.name
  azs                = local.azs
  single_nat_gateway = false
}

module "data" {
  source                  = "../../modules/data"
  name                    = local.name
  vpc_id                  = module.network.vpc_id
  private_subnet_ids      = module.network.private_subnet_ids
  tasks_security_group_id = module.network.tasks_security_group_id
  multi_az                = true
  db_instance_class       = "db.t4g.small"
  db_allocated_storage    = 50
  backup_retention_days   = 14
  deletion_protection     = true
  redis_replicas          = 1
}

module "platform" {
  source                     = "../../modules/platform"
  name                       = local.name
  environment                = "production"
  vpc_id                     = module.network.vpc_id
  public_subnet_ids          = module.network.public_subnet_ids
  private_subnet_ids         = module.network.private_subnet_ids
  alb_security_group_id      = module.network.alb_security_group_id
  tasks_security_group_id    = module.network.tasks_security_group_id
  domain_name                = var.domain_name
  hosted_zone_name           = var.hosted_zone_name
  image_tag                  = var.image_tag
  generated_secret_arns      = module.data.generated_secret_arns
  external_secret_arns       = module.data.external_secret_arns
  db_identifier              = module.data.db_identifier
  redis_replication_group_id = module.data.redis_replication_group_id
  alarm_email                = var.alarm_email
  github_repository          = var.github_repository
  api_count                  = 2
  web_count                  = 2
  worker_count               = 2
}

output "app_url" { value = module.platform.app_url }
output "cluster_name" { value = module.platform.cluster_name }
output "ecr_repositories" { value = module.platform.ecr_repositories }
output "deploy_role_arn" { value = module.platform.deploy_role_arn }
output "migrate_task_family" { value = module.platform.migrate_task_family }
output "private_subnet_ids" { value = module.platform.private_subnet_ids }
output "tasks_security_group_id" { value = module.platform.tasks_security_group_id }
