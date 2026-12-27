# A dedicated IAM user with static access keys, not a role: this ticket
# doesn't provision compute (ECS/EC2) to attach an instance role to, and the
# app currently authenticates via AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY in
# .env (same pattern as the local VersityGW credentials). If/when ECS or EC2
# gets provisioned, switch to an instance/task role instead - it doesn't
# require long-lived credentials sitting in a .env file.
resource "aws_iam_user" "app" {
  name = "cs-analyser-${var.environment}"

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}

resource "aws_iam_access_key" "app" {
  user = aws_iam_user.app.name
}

data "aws_iam_policy_document" "app" {
  statement {
    sid    = "DemosBucketReadWrite"
    effect = "Allow"
    actions = [
      "s3:PutObject",
      "s3:GetObject",
      # Needed when a map's radar image is replaced (admin.NewUploadMapImageHandler
      # deletes the previous object so replacing it doesn't leave orphans behind).
      "s3:DeleteObject",
    ]
    resources = ["${aws_s3_bucket.demos.arn}/*"]
  }

  statement {
    sid       = "DemosBucketList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.demos.arn]
  }

  statement {
    sid    = "DemosQueueAccess"
    effect = "Allow"
    actions = [
      "sqs:SendMessage",
      "sqs:ReceiveMessage",
      "sqs:DeleteMessage",
      "sqs:GetQueueAttributes",
    ]
    resources = [aws_sqs_queue.demos.arn]
  }
}

resource "aws_iam_user_policy" "app" {
  name   = "cs-analyser-${var.environment}-s3-sqs"
  user   = aws_iam_user.app.name
  policy = data.aws_iam_policy_document.app.json
}
