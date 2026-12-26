resource "aws_sqs_queue" "demos_dlq" {
  name                      = "${var.queue_name}-dlq"
  message_retention_seconds = 1209600 # 14 days, the SQS max - give enough time to notice and investigate failures
  sqs_managed_sse_enabled   = true

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}

resource "aws_sqs_queue" "demos" {
  name                       = var.queue_name
  visibility_timeout_seconds = 300 # must comfortably exceed the time a single demo takes to parse
  sqs_managed_sse_enabled    = true

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.demos_dlq.arn
    maxReceiveCount     = 5
  })

  tags = {
    Environment = var.environment
    Project     = "cs-analyser"
  }
}
