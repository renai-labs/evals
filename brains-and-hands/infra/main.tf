# The experiment's AWS resources. Every resource is new and tagged experiment=brains-hands; nothing here reads or
# changes ren-v2 (same account, own VPC, own names, own state).
#
#   this file    the VPC 10.77.0.0/16, shared by both runs; the first cloud run's EC2 box, DNS records and Fargate
#                calibration, created only with -var cloud_run=true (torn down, off by default)
#   rerun.tf     the rerun (../rerun.md): Fargate machines in us-east-1 and ap-south-1, secrets, results bucket
#
#   terraform -chdir=infra init && terraform -chdir=infra plan -out plan.bin    review: create-only
#   terraform -chdir=infra apply plan.bin
#   terraform -chdir=infra destroy

terraform {
  required_version = ">= 1.5"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # Local state, in this folder; gitignored.
  backend "local" {}
}

provider "aws" {
  region  = "us-east-1"
  profile = "useren-admin"
  default_tags {
    tags = { experiment = "brains-hands" }
  }
}

# The first cloud run's box, DNS records and calibration task. Off: the rerun does not use them.
variable "cloud_run" {
  type    = bool
  default = false
}

locals {
  box = var.cloud_run ? 1 : 0
}

variable "instance_type" {
  type    = string
  default = "c5.2xlarge"
}

data "aws_route53_zone" "root" {
  count        = local.box
  name         = "agentfactorio.com."
  private_zone = false
}

data "aws_ssm_parameter" "al2023" {
  count = local.box
  name  = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_vpc" "bh" {
  cidr_block           = "10.77.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = "brains-hands" }
}

resource "aws_internet_gateway" "bh" {
  vpc_id = aws_vpc.bh.id
  tags   = { Name = "brains-hands" }
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.bh.id
  cidr_block              = "10.77.1.0/24"
  availability_zone       = "us-east-1a"
  map_public_ip_on_launch = true
  tags                    = { Name = "brains-hands-public" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.bh.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.bh.id
  }
  tags = { Name = "brains-hands-public" }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

# Ports 80 (ACME HTTP-01 and redirect) and 443 only. No SSH: the runner reaches the box through SSM.
resource "aws_security_group" "box" {
  count       = local.box
  name        = "brains-hands-box"
  description = "brains-hands: HTTPS in, all out"
  vpc_id      = aws_vpc.bh.id
  ingress {
    description = "ACME HTTP-01"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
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

# The calibration tasks need no inbound traffic.
resource "aws_security_group" "calibration" {
  count       = local.box
  name        = "brains-hands-calibration"
  description = "brains-hands: Fargate calibration, egress only"
  vpc_id      = aws_vpc.bh.id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_iam_role" "box" {
  count = local.box
  name  = "brains-hands-box"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy_attachment" "box_ssm" {
  count      = local.box
  role       = aws_iam_role.box[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "box" {
  count = local.box
  name  = "brains-hands-box"
  role  = aws_iam_role.box[0].name
}

resource "aws_instance" "box" {
  count                  = local.box
  ami                    = data.aws_ssm_parameter.al2023[0].value
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.box[0].id]
  iam_instance_profile   = aws_iam_instance_profile.box[0].name
  user_data              = templatefile("${path.module}/user-data.sh", { caddyfile = local.caddyfile })
  # A new AMI in the parameter must not replace a running box.
  lifecycle { ignore_changes = [ami] }
  metadata_options {
    http_tokens = "required"
  }
  root_block_device {
    volume_size = 60
    volume_type = "gp3"
    encrypted   = true
  }
  tags = { Name = "brains-hands" }
}

resource "aws_eip" "box" {
  count    = local.box
  domain   = "vpc"
  instance = aws_instance.box[0].id
  tags     = { Name = "brains-hands" }
}

resource "aws_route53_record" "bh" {
  count           = local.box
  zone_id         = data.aws_route53_zone.root[0].zone_id
  name            = "bh.agentfactorio.com"
  type            = "A"
  ttl             = 60
  records         = [aws_eip.box[0].public_ip]
  allow_overwrite = false
}

resource "aws_route53_record" "bh_wildcard" {
  count           = local.box
  zone_id         = data.aws_route53_zone.root[0].zone_id
  name            = "*.bh.agentfactorio.com"
  type            = "A"
  ttl             = 60
  records         = [aws_eip.box[0].public_ip]
  allow_overwrite = false
}

# Caddy: one site per container, each with its own Let's Encrypt certificate over HTTP-01, so the box holds no DNS
# credentials. flush_interval -1 passes NDJSON and SSE streams through at once.
locals {
  sites = {
    "brain"       = 4200
    "brain-r"     = 4201
    "hand-1"      = 4101
    "hand-2"      = 4102
    "hand-3"      = 4103
    "hand-4"      = 4104
    "hand-shared" = 4105
    "model"       = 4300
    "log"         = 4400
  }
  caddyfile = join("\n", concat(
    ["{", "  servers {", "    timeouts {", "      idle 10m", "    }", "  }", "}", ""],
    [for name, port in local.sites : "${name}.bh.agentfactorio.com {\n  reverse_proxy 127.0.0.1:${port} {\n    flush_interval -1\n  }\n}\n"],
  ))
}

# Compute calibration: the same 30 s single-thread Bun workload as on the other places, on 1 vCPU / 2 GB Fargate.
resource "aws_ecs_cluster" "calibration" {
  count = local.box
  name  = "brains-hands-calibration"
}

resource "aws_cloudwatch_log_group" "calibration" {
  count             = local.box
  name              = "/brains-hands/calibration"
  retention_in_days = 7
}

resource "aws_iam_role" "task_execution" {
  count = local.box
  name  = "brains-hands-task-execution"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy_attachment" "task_execution" {
  count      = local.box
  role       = aws_iam_role.task_execution[0].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_ecs_task_definition" "calibration" {
  count                    = local.box
  family                   = "brains-hands-calibration"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.task_execution[0].arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  container_definitions = jsonencode([{
    name      = "bench"
    image     = "oven/bun:1.4.5-slim"
    essential = true
    # The workload comes in BENCH_SCRIPT at run time (bench.ts), so the definition holds no code.
    command = ["sh", "-c", "echo \"$BENCH_SCRIPT\" > /tmp/bench.ts && bun /tmp/bench.ts"]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.calibration[0].name
        "awslogs-region"        = "us-east-1"
        "awslogs-stream-prefix" = "bench"
      }
    }
  }])
}

# The first cloud run's outputs (cloud.ts infraOutputs); null while cloud_run is off.
output "instance_id" { value = one(aws_instance.box[*].id) }
output "public_ip" { value = one(aws_eip.box[*].public_ip) }
output "subnet_id" { value = aws_subnet.public.id }
output "security_group_id" { value = one(aws_security_group.calibration[*].id) }
output "calibration_cluster" { value = one(aws_ecs_cluster.calibration[*].name) }
output "calibration_task_definition" { value = one(aws_ecs_task_definition.calibration[*].arn) }
