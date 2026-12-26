# RDS requires a subnet group spanning multiple AZs even for a single-AZ
# instance. We deliberately don't provision a dedicated VPC here - that's
# beyond this ticket's scope (S3, SQS, RDS, IAM) - and instead use the
# account's default VPC/subnets. Revisit this if/when compute (ECS/EC2) is
# provisioned and a real network topology is needed.
data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

resource "aws_db_subnet_group" "postgres" {
  name       = "cs-analyser-${var.environment}"
  subnet_ids = data.aws_subnets.default.ids

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}

resource "aws_security_group" "postgres" {
  name        = "cs-analyser-postgres-${var.environment}"
  description = "Allow Postgres access to the cs-analyser RDS instance"
  vpc_id      = data.aws_vpc.default.id

  dynamic "ingress" {
    for_each = length(var.allowed_db_cidr_blocks) > 0 ? [1] : []
    content {
      description = "Postgres from allowed CIDR blocks"
      from_port   = 5432
      to_port     = 5432
      protocol    = "tcp"
      cidr_blocks = var.allowed_db_cidr_blocks
    }
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}

resource "aws_db_instance" "postgres" {
  identifier     = "cs-analyser-${var.environment}"
  engine         = "postgres"
  engine_version = "16"

  instance_class         = var.db_instance_class
  allocated_storage      = var.db_allocated_storage_gb
  storage_type           = "gp3"
  storage_encrypted      = true
  db_name                = var.db_name
  username               = var.db_username
  password               = var.db_password
  port                   = 5432
  db_subnet_group_name   = aws_db_subnet_group.postgres.name
  vpc_security_group_ids = [aws_security_group.postgres.id]
  publicly_accessible    = var.db_publicly_accessible

  multi_az                = false
  backup_retention_period = 7
  # final_snapshot_identifier is a fixed name, so destroying and recreating
  # this instance more than once in the same environment would fail with
  # DBSnapshotAlreadyExists. Only worth the (static) name collision risk in
  # production, where losing data to an unintended destroy matters far more
  # than that inconvenience; non-production environments skip it entirely.
  skip_final_snapshot       = var.environment != "production"
  final_snapshot_identifier = var.environment == "production" ? "cs-analyser-${var.environment}-final" : null
  deletion_protection       = var.environment == "production"

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}
