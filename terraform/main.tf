terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# Key Pair for SSH Access
resource "aws_key_pair" "library_deployer_key" {
  key_name   = "library-deployer-key"
  public_key = var.public_key
}

# Security Group
resource "aws_security_group" "library_sg" {
  name        = "library_web_sg"
  description = "Allow HTTP, App Port and SSH inbound traffic"

  ingress {
    description = "HTTP from anywhere"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "App Port"
    from_port   = 3000
    to_port     = 3000
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "SSH from anywhere"
    from_port   = 22
    to_port     = 22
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

# EC2 Instance
resource "aws_instance" "library_server" {
  ami           = "ami-0c7217cdde317cfec" # Example Ubuntu 22.04 LTS AMI (us-east-1)
  instance_type = var.instance_type
  key_name      = aws_key_pair.library_deployer_key.key_name
  
  vpc_security_group_ids = [aws_security_group.library_sg.id]

  # Provisioning script to install Docker
  user_data = <<-EOF
              #!/bin/bash
              sudo apt-get update -y
              sudo apt-get install -y docker.io docker-compose
              sudo systemctl start docker
              sudo systemctl enable docker
              sudo usermod -aG docker ubuntu
              EOF

  tags = {
    Name = "LibraryAppServer"
  }
}
