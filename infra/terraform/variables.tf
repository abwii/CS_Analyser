variable "aws_region" {
  description = "AWS region to provision resources in"
  type        = string
  default     = "eu-west-1"
}

variable "environment" {
  description = "Short environment name used in resource names/tags (e.g. production, staging)"
  type        = string
  default     = "production"
}

variable "bucket_name_prefix" {
  description = "Prefix for the S3 demos bucket. A random suffix is appended since S3 bucket names must be globally unique."
  type        = string
  default     = "cs-analyser-demos"
}

variable "queue_name" {
  description = "Name of the SQS queue the API publishes to and the Rust worker polls"
  type        = string
  default     = "cs-analyser-demos"
}

variable "db_name" {
  description = "PostgreSQL database name"
  type        = string
  default     = "cs_analyser"
}

variable "db_username" {
  description = "PostgreSQL master username"
  type        = string
  default     = "cs_analyser"
}

variable "db_password" {
  description = "PostgreSQL master password. No default on purpose - set via TF_VAR_db_password or a .tfvars file that is never committed."
  type        = string
  sensitive   = true
}

variable "db_instance_class" {
  description = "RDS instance class"
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage_gb" {
  description = "RDS allocated storage in GB"
  type        = number
  default     = 20
}

variable "db_publicly_accessible" {
  description = "Whether RDS gets a public IP. Defaults to false - only flip this on temporarily for local testing against a real instance, never for a real deployment."
  type        = bool
  default     = false
}

variable "allowed_db_cidr_blocks" {
  description = "CIDR blocks allowed to reach RDS on port 5432. Empty by default - this ticket doesn't provision compute (ECS/EC2), so there is nothing to allow access to yet. Set this once you know where the API/worker will actually run."
  type        = list(string)
  default     = []
}
