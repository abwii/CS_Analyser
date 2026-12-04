output "s3_bucket_name" {
  description = "S3 bucket name - set as S3_BUCKET"
  value       = aws_s3_bucket.demos.bucket
}

output "sqs_queue_url" {
  description = "SQS queue URL - set as SQS_QUEUE_URL"
  value       = aws_sqs_queue.demos.url
}

output "rds_endpoint" {
  description = "RDS connection endpoint (host:port)"
  value       = aws_db_instance.postgres.endpoint
}

output "database_url" {
  description = "Full DATABASE_URL, ready to drop into .env"
  value       = "postgres://${var.db_username}:${var.db_password}@${aws_db_instance.postgres.endpoint}/${var.db_name}"
  sensitive   = true
}

output "aws_access_key_id" {
  description = "Access key for the cs-analyser IAM user - set as AWS_ACCESS_KEY_ID"
  value       = aws_iam_access_key.app.id
}

output "aws_secret_access_key" {
  description = "Secret key for the cs-analyser IAM user - set as AWS_SECRET_ACCESS_KEY"
  value       = aws_iam_access_key.app.secret
  sensitive   = true
}
