# The rerun (../rerun.md 3). In the experiment's VPC (main.tf) in us-east-1, plus one small VPC in ap-south-1 for the
# far hands. No load balancer and no DNS: the runner reaches brains on their private IP; hands serve HTTPS on their
# task's public IP with a certificate from the run's test CA (../rerun/machine.ts).
#
#   us-east-1    security group, cluster, ECR, task definitions machine-brain, machine-hand, runner; secrets; bucket
#   ap-south-1   VPC, security group, cluster, ECR, task definition machine-hand
#
# Machines get no task role: a hand runs the model's commands and must hold no AWS credentials. Only the runner has
# one, limited to this file's clusters, task definitions, roles and bucket.

provider "aws" {
  alias   = "far"
  region  = "ap-south-1"
  profile = "useren-admin"
  default_tags {
    tags = { experiment = "brains-hands" }
  }
}

locals {
  rerun = "brains-hands-rerun"
}

# ── Network ──────────────────────────────────────────────────────────────────────────────────────────────────────
#
#   4100–4199  hands: HTTPS with a hand token; open, because E2B brains call them over the internet
#   4200–4299  brains: HTTP with a password; inside the VPC only (us-east-1)
#   4000       control (samples, health): Bearer token; inside the VPC (us-east-1), open in ap-south-1, where the
#              runner in us-east-1 reads it over the internet

resource "aws_security_group" "machines" {
  name        = "${local.rerun}-machines"
  description = "brains-hands rerun: hands open on HTTPS, brains and control inside the VPC"
  vpc_id      = aws_vpc.bh.id
  ingress {
    description = "hands"
    from_port   = 4100
    to_port     = 4199
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description = "brains"
    from_port   = 4200
    to_port     = 4299
    protocol    = "tcp"
    cidr_blocks = [aws_vpc.bh.cidr_block]
  }
  ingress {
    description = "control"
    from_port   = 4000
    to_port     = 4000
    protocol    = "tcp"
    cidr_blocks = [aws_vpc.bh.cidr_block]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_vpc" "far" {
  provider             = aws.far
  cidr_block           = "10.79.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = local.rerun }
}

resource "aws_internet_gateway" "far" {
  provider = aws.far
  vpc_id   = aws_vpc.far.id
  tags     = { Name = local.rerun }
}

resource "aws_subnet" "far" {
  provider                = aws.far
  vpc_id                  = aws_vpc.far.id
  cidr_block              = "10.79.1.0/24"
  availability_zone       = "ap-south-1a"
  map_public_ip_on_launch = true
  tags                    = { Name = "${local.rerun}-public" }
}

resource "aws_route_table" "far" {
  provider = aws.far
  vpc_id   = aws_vpc.far.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.far.id
  }
  tags = { Name = "${local.rerun}-public" }
}

resource "aws_route_table_association" "far" {
  provider       = aws.far
  subnet_id      = aws_subnet.far.id
  route_table_id = aws_route_table.far.id
}

resource "aws_security_group" "far" {
  provider    = aws.far
  name        = "${local.rerun}-machines"
  description = "brains-hands rerun: far hands, HTTPS and control"
  vpc_id      = aws_vpc.far.id
  ingress {
    description = "hands"
    from_port   = 4100
    to_port     = 4199
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description = "control"
    from_port   = 4000
    to_port     = 4000
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# ── Images, logs, clusters ───────────────────────────────────────────────────────────────────────────────────────

resource "aws_ecr_repository" "east" {
  name         = local.rerun
  force_delete = true
}

resource "aws_ecr_repository" "far" {
  provider     = aws.far
  name         = local.rerun
  force_delete = true
}

resource "aws_cloudwatch_log_group" "east" {
  name              = "/brains-hands/rerun"
  retention_in_days = 3
}

resource "aws_cloudwatch_log_group" "far" {
  provider          = aws.far
  name              = "/brains-hands/rerun"
  retention_in_days = 3
}

resource "aws_ecs_cluster" "east" {
  name = local.rerun
}

resource "aws_ecs_cluster" "far" {
  provider = aws.far
  name     = local.rerun
}

# ── Secrets and results ──────────────────────────────────────────────────────────────────────────────────────────

# Created empty; the values go in from their files over stdin (aws secretsmanager put-secret-value), so they are not
# in the Terraform state. Deleted at once on destroy.
resource "aws_secretsmanager_secret" "gateway" {
  name                    = "${local.rerun}/gateway-key"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret" "e2b" {
  name                    = "${local.rerun}/e2b-key"
  recovery_window_in_days = 0
}

resource "random_id" "bucket" {
  byte_length = 4
}

resource "aws_s3_bucket" "results" {
  bucket        = "${local.rerun}-${random_id.bucket.hex}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "results" {
  bucket                  = aws_s3_bucket.results.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ── Roles ────────────────────────────────────────────────────────────────────────────────────────────────────────

data "aws_iam_policy_document" "ecs_tasks" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Pulls the image, writes logs, reads the two secrets.
resource "aws_iam_role" "rerun_execution" {
  name               = "${local.rerun}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

resource "aws_iam_role_policy_attachment" "rerun_execution" {
  role       = aws_iam_role.rerun_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "rerun_execution_secrets" {
  role = aws_iam_role.rerun_execution.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = [aws_secretsmanager_secret.gateway.arn, aws_secretsmanager_secret.e2b.arn] }]
  })
}

# The runner starts and stops the machines of each run in this file's two clusters, finds their addresses, and
# writes results to this file's bucket. Nothing else.
resource "aws_iam_role" "rerun_runner" {
  name               = "${local.rerun}-runner"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

resource "aws_iam_role_policy" "rerun_runner" {
  role = aws_iam_role.rerun_runner.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = "ecs:RunTask"
        Resource  = ["${aws_ecs_task_definition.brain.arn_without_revision}:*", "${aws_ecs_task_definition.hand.arn_without_revision}:*", "${aws_ecs_task_definition.hand_far.arn_without_revision}:*"]
        Condition = { ArnEquals = { "ecs:cluster" = [aws_ecs_cluster.east.arn, aws_ecs_cluster.far.arn] } }
      },
      { Effect = "Allow", Action = "ecs:TagResource", Resource = "*", Condition = { StringEquals = { "ecs:CreateAction" = "RunTask" } } },
      {
        Effect    = "Allow"
        Action    = ["ecs:StopTask", "ecs:DescribeTasks"]
        Resource  = "*"
        Condition = { ArnEquals = { "ecs:cluster" = [aws_ecs_cluster.east.arn, aws_ecs_cluster.far.arn] } }
      },
      { Effect = "Allow", Action = "iam:PassRole", Resource = aws_iam_role.rerun_execution.arn },
      { Effect = "Allow", Action = "ec2:DescribeNetworkInterfaces", Resource = "*" },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:GetObject"], Resource = "${aws_s3_bucket.results.arn}/*" },
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.results.arn },
    ]
  })
}

# ── Task definitions ─────────────────────────────────────────────────────────────────────────────────────────────
#
# One container, `machine`, running ../rerun/machine.ts; the runner sets role and size (cpu, memory overrides) per
# run. Only brains get the gateway key; hands get no secret.

locals {
  arm = { operating_system_family = "LINUX", cpu_architecture = "ARM64" }
  machine = {
    east = { image = "${aws_ecr_repository.east.repository_url}:rerun", group = aws_cloudwatch_log_group.east.name, region = "us-east-1" }
    far  = { image = "${aws_ecr_repository.far.repository_url}:rerun", group = aws_cloudwatch_log_group.far.name, region = "ap-south-1" }
  }
}

resource "aws_ecs_task_definition" "brain" {
  family                   = "${local.rerun}-brain"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.rerun_execution.arn
  runtime_platform {
    operating_system_family = local.arm.operating_system_family
    cpu_architecture        = local.arm.cpu_architecture
  }
  container_definitions = jsonencode([{
    name             = "machine"
    image            = local.machine.east.image
    essential        = true
    command          = ["bun", "/opt/bh/brains-and-hands/rerun/machine.ts"]
    secrets          = [{ name = "GATEWAY_API_KEY", valueFrom = aws_secretsmanager_secret.gateway.arn }]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = local.machine.east.group, "awslogs-region" = local.machine.east.region, "awslogs-stream-prefix" = "brain" } }
  }])
}

resource "aws_ecs_task_definition" "hand" {
  family                   = "${local.rerun}-hand"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.rerun_execution.arn
  runtime_platform {
    operating_system_family = local.arm.operating_system_family
    cpu_architecture        = local.arm.cpu_architecture
  }
  container_definitions = jsonencode([{
    name             = "machine"
    image            = local.machine.east.image
    essential        = true
    command          = ["bun", "/opt/bh/brains-and-hands/rerun/machine.ts"]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = local.machine.east.group, "awslogs-region" = local.machine.east.region, "awslogs-stream-prefix" = "hand" } }
  }])
}

resource "aws_ecs_task_definition" "hand_far" {
  provider                 = aws.far
  family                   = "${local.rerun}-hand"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.rerun_execution.arn
  runtime_platform {
    operating_system_family = local.arm.operating_system_family
    cpu_architecture        = local.arm.cpu_architecture
  }
  container_definitions = jsonencode([{
    name             = "machine"
    image            = local.machine.far.image
    essential        = true
    command          = ["bun", "/opt/bh/brains-and-hands/rerun/machine.ts"]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = local.machine.far.group, "awslogs-region" = local.machine.far.region, "awslogs-stream-prefix" = "hand" } }
  }])
}

# The runner: one task, 2 vCPU, one child process per run (../rerun/wave.ts).
resource "aws_ecs_task_definition" "runner" {
  family                   = "${local.rerun}-runner"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "2048"
  memory                   = "4096"
  execution_role_arn       = aws_iam_role.rerun_execution.arn
  task_role_arn            = aws_iam_role.rerun_runner.arn
  runtime_platform {
    operating_system_family = local.arm.operating_system_family
    cpu_architecture        = local.arm.cpu_architecture
  }
  container_definitions = jsonencode([{
    name      = "runner"
    image     = local.machine.east.image
    essential = true
    command   = ["bun", "/opt/bh/brains-and-hands/rerun/wave.ts"]
    secrets = [
      { name = "GATEWAY_API_KEY", valueFrom = aws_secretsmanager_secret.gateway.arn },
      { name = "E2B_API_KEY", valueFrom = aws_secretsmanager_secret.e2b.arn },
    ]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = local.machine.east.group, "awslogs-region" = local.machine.east.region, "awslogs-stream-prefix" = "runner" } }
  }])
}

# The runner's BH_INFRA (../rerun/fleet.ts Infra).
output "rerun" {
  value = {
    bucket  = aws_s3_bucket.results.bucket
    secrets = { gateway = aws_secretsmanager_secret.gateway.arn, e2b = aws_secretsmanager_secret.e2b.arn }
    ecr     = { east = aws_ecr_repository.east.repository_url, far = aws_ecr_repository.far.repository_url }
    runner  = { cluster = aws_ecs_cluster.east.name, taskDefinition = aws_ecs_task_definition.runner.family }
    regions = {
      east = { region = "us-east-1", cluster = aws_ecs_cluster.east.name, brain = aws_ecs_task_definition.brain.family, hand = aws_ecs_task_definition.hand.family, subnets = [aws_subnet.public.id], securityGroup = aws_security_group.machines.id }
      far  = { region = "ap-south-1", cluster = aws_ecs_cluster.far.name, hand = aws_ecs_task_definition.hand_far.family, subnets = [aws_subnet.far.id], securityGroup = aws_security_group.far.id }
    }
  }
}
