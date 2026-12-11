output "admin_email" {
  description = "Login of the administrator account."
  value       = kubernetes_secret_v1.admin_credentials.data["ADMIN_EMAIL"]
  sensitive   = true
}

output "admin_password" {
  description = "Password of the administrator account."
  value       = kubernetes_secret_v1.admin_credentials.data["ADMIN_PASSWORD"]
  sensitive   = true
}

output "demo_accounts" {
  description = "Logins and passwords of the demo accounts."
  value       = kubernetes_secret_v1.demo_accounts.data
  sensitive   = true
}

output "grafana_password" {
  description = "Password of Grafana's user admin, if the monitoring is installed."
  value       = var.monitoring ? kubernetes_secret_v1.grafana_admin[0].data["admin-password"] : null
  sensitive   = true
}
