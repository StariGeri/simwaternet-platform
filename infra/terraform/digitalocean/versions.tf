terraform {
  required_version = ">= 1.10"

  required_providers {
    digitalocean = {
      source  = "digitalocean/digitalocean"
      version = "~> 2.109"
    }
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
    local = {
      source  = "hashicorp/local"
      version = "~> 2.9"
    }
  }
}

# The API token comes from DIGITALOCEAN_TOKEN (the Makefile passes doctl's).
provider "digitalocean" {}

# Access to the cluster for what runs inside it. doctl hands out a fresh
# token whenever one is needed: the tokens DigitalOcean issues for a cluster
# expire after a week, and a token kept in the state would stop working.
locals {
  cluster_access = {
    host                   = digitalocean_kubernetes_cluster.this.endpoint
    cluster_ca_certificate = base64decode(digitalocean_kubernetes_cluster.this.kube_config[0].cluster_ca_certificate)
    exec = {
      api_version = "client.authentication.k8s.io/v1beta1"
      command     = "doctl"
      args        = ["kubernetes", "cluster", "kubeconfig", "exec-credential", "--version=v1beta1", digitalocean_kubernetes_cluster.this.id]
    }
  }
}

provider "kubernetes" {
  host                   = local.cluster_access.host
  cluster_ca_certificate = local.cluster_access.cluster_ca_certificate
  exec {
    api_version = local.cluster_access.exec.api_version
    command     = local.cluster_access.exec.command
    args        = local.cluster_access.exec.args
  }
}

provider "helm" {
  kubernetes = local.cluster_access
}

provider "kubectl" {
  host                   = local.cluster_access.host
  cluster_ca_certificate = local.cluster_access.cluster_ca_certificate
  load_config_file       = false
  exec {
    api_version = local.cluster_access.exec.api_version
    command     = local.cluster_access.exec.command
    args        = local.cluster_access.exec.args
  }
}
