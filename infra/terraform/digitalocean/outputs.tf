output "repository" {
  description = "Where the images go: one repository for all of them, told apart by tag."
  value       = "${digitalocean_container_registry.this.endpoint}/simiem"
}

output "kubeconfig" {
  description = "kubectl access to the cluster."
  value       = abspath(local_file.kubeconfig.filename)
}

output "admin_email" {
  value     = module.platform.admin_email
  sensitive = true
}

output "admin_password" {
  value     = module.platform.admin_password
  sensitive = true
}

output "demo_accounts" {
  value     = module.platform.demo_accounts
  sensitive = true
}

output "grafana_password" {
  value     = module.platform.grafana_password
  sensitive = true
}
