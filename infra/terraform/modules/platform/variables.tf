variable "environment" {
  description = <<-EOT
    Where the cluster runs:
    - "local": kind or OrbStack on one machine. Monitoring reserves next to
      nothing, metrics-server accepts the kubelets' self-signed certificates,
      and the administrator has the development password the tests log in with.
    - "digitalocean": the cloud cluster. The administrator's password is random.
  EOT
  type        = string

  validation {
    condition     = contains(["local", "digitalocean"], var.environment)
    error_message = "environment is \"local\" or \"digitalocean\"."
  }
}

variable "monitoring" {
  description = "Install Prometheus, Grafana and Alertmanager with this system's dashboard and alerts."
  type        = bool
}

variable "admin_email" {
  description = "Login of the administrator account the auth service keeps in place."
  type        = string
  default     = "admin@simiem.local"
}

variable "demo_emails" {
  description = "Logins of the demo accounts (infra/k8s/demo.py)."
  type        = object({ operator = string, viewer = string })
  default     = { operator = "operator@simiem.local", viewer = "viewer@simiem.local" }
}
