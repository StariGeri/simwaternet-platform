# A cluster on this machine (kind, OrbStack) and the one CI creates: the
# add-ons, the namespace and the secrets. The cluster itself is not created
# here (`kind create cluster --name simiem`).
#
#   terraform init
#   terraform apply                                  # the kind cluster "simiem"
#   terraform apply -var kube_context=orbstack       # another cluster
#   terraform apply -var monitoring=true             # with Prometheus and Grafana
#
# The state is a file next to this one. It belongs to one cluster: after
# deleting the cluster, delete terraform.tfstate too.

terraform {
  required_version = ">= 1.10"

  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.3"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    kubectl = {
      source  = "alekc/kubectl"
      version = "~> 3.0"
    }
  }
}

variable "kube_context" {
  description = "The kubectl context of the cluster."
  type        = string
  default     = "kind-simiem"
}

variable "monitoring" {
  description = "Install Prometheus, Grafana and Alertmanager. Off by default: on one machine they take a quarter of it."
  type        = bool
  default     = false
}

locals {
  kubeconfig = pathexpand("~/.kube/config")
}

provider "kubernetes" {
  config_path    = local.kubeconfig
  config_context = var.kube_context
}

provider "helm" {
  kubernetes = {
    config_path    = local.kubeconfig
    config_context = var.kube_context
  }
}

provider "kubectl" {
  config_path    = local.kubeconfig
  config_context = var.kube_context
}

module "platform" {
  source = "../modules/platform"

  environment = "local"
  monitoring  = var.monitoring
}
