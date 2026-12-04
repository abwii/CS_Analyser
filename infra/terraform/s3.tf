resource "random_id" "bucket_suffix" {
  byte_length = 4
}

resource "aws_s3_bucket" "demos" {
  bucket = "${var.bucket_name_prefix}-${random_id.bucket_suffix.hex}"

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}

resource "aws_s3_bucket_public_access_block" "demos" {
  bucket = aws_s3_bucket.demos.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
