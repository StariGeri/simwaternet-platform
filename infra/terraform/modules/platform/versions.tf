terraform {
  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.3"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    # For objects whose kind an add-on defines (GatewayClass, PodMonitor,
    # ...). The kubernetes provider needs such a kind to exist already when it
    # plans, which it does not on a new cluster; this one only needs it when
    # it applies, after the add-on that defines it.
    kubectl = {
      source  = "alekc/kubectl"
      version = "~> 3.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.4"
    }
  }
}
