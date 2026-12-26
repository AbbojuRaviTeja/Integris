variable "name" { type = string }
variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }
variable "alb_security_group_id" { type = string }
variable "tasks_security_group_id" { type = string }

variable "domain_name" {
  type        = string
  description = "The address people use, for example app.example.com. Its DNS zone must already be in Route 53."
}
variable "hosted_zone_name" {
  type        = string
  description = "The Route 53 zone that holds domain_name, for example example.com."
}

variable "image_tag" {
  type        = string
  default     = "latest"
  description = "Which version of the images to run. CI sets this to the commit it built."
}

variable "generated_secret_arns" { type = map(string) }
variable "external_secret_arns" { type = map(string) }

variable "api_count" {
  type    = number
  default = 1
}
variable "web_count" {
  type    = number
  default = 1
}
variable "worker_count" {
  type    = number
  default = 1
}
variable "api_cpu" {
  type    = number
  default = 512
}
variable "api_memory" {
  type    = number
  default = 1024
}
variable "web_cpu" {
  type    = number
  default = 256
}
variable "web_memory" {
  type    = number
  default = 512
}
variable "worker_cpu" {
  type    = number
  default = 512
}
variable "worker_memory" {
  type    = number
  default = 1024
}
variable "api_max_count" {
  type    = number
  default = 4
}

variable "log_retention_days" {
  type    = number
  default = 30
}
variable "alarm_email" {
  type        = string
  description = "Where alarms are sent. A confirmation email must be accepted once."
}
variable "github_repository" {
  type        = string
  description = "owner/name of the repository whose workflows may deploy, for example acme/integris."
}
variable "deploy_branch" {
  type    = string
  default = "main"
}
variable "db_identifier" { type = string }
variable "redis_replication_group_id" { type = string }
variable "app_url_secure" {
  type    = bool
  default = true
}
