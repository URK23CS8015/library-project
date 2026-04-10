output "instance_public_ip" {
  description = "Public IP address of the EC2 instance"
  value       = aws_instance.library_server.public_ip
}

output "instance_url" {
  description = "URL of the application (if running Docker Compose)"
  value       = "http://${aws_instance.library_server.public_ip}:3000"
}
