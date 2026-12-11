# The cloud environment on DigitalOcean: an image registry, a Kubernetes
# cluster with one autoscaling node pool, and inside it the add-ons, the
# namespace and the secrets (../modules/platform). Everything here is billed
# by the hour until `terraform destroy` removes it.
#
#   make infra-cloud      # terraform init + apply, with doctl's token
#   make release-cloud    # build, push and roll out the images of this checkout
#
# The rollout adds a load balancer (the public entry) and the databases'
# volumes. They are not resources of this configuration, but they go with the
# namespace when it is destroyed, and with the cluster
# (destroy_all_associated_resources) if anything is left.

resource "digitalocean_container_registry" "this" {
  name                   = var.registry_name
  subscription_tier_slug = var.registry_tier
  region                 = var.registry_region
}

resource "digitalocean_kubernetes_cluster" "this" {
  name    = var.cluster_name
  region  = var.region
  version = var.kubernetes_version

  # A control plane with a single replica is free, a highly available one
  # costs $40 a month and can never be turned off again. Since 1.36 it is on
  # unless asked otherwise.
  ha = false
  # Upgrades only when the version above is changed.
  auto_upgrade  = false
  surge_upgrade = true

  # The nodes may pull from the private registry.
  registry_integration = true

  destroy_all_associated_resources = true

  node_pool {
    name       = "default"
    size       = var.node_size
    auto_scale = true
    min_nodes  = var.nodes_min
    max_nodes  = var.nodes_max
  }

  lifecycle {
    ignore_changes = [
      # The autoscaler sets the number of nodes, within the bounds above.
      node_pool[0].node_count,
      # Set when the cluster is created, never again. The provider does not
      # read it back, so it would "turn it on" on every apply, and each time
      # DigitalOcean issues a new registry token to kube-system only: the
      # copies in the other namespaces keep the old one, and pods on a node
      # that does not have their image yet fail to pull it (seen 2026-12-07).
      registry_integration,
    ]
  }

  depends_on = [digitalocean_container_registry.this]
}

# A node of its own for the load generator, for the time of an experiment
# (load_node = true). A load generator that runs far from the cluster
# measures the road to it, and one that shares nodes with the system takes
# CPU from what it measures. This node is in the cluster but reserved: the
# taint keeps the system off it, and experiments/load puts the generator there.
resource "digitalocean_kubernetes_node_pool" "load" {
  count = var.load_node ? 1 : 0

  cluster_id = digitalocean_kubernetes_cluster.this.id
  name       = "load"
  size       = var.load_node_size
  node_count = 1
  labels     = { role = "load" }

  taint {
    key    = "role"
    value  = "load"
    effect = "NoSchedule"
  }
}

module "platform" {
  source = "../modules/platform"

  environment = "digitalocean"
  monitoring  = true
}

# For kubectl, in a file of its own so that the context you normally work
# with is never changed: export KUBECONFIG=$(terraform output -raw kubeconfig).
# It holds no secret; doctl hands out the token.
resource "local_file" "kubeconfig" {
  filename        = "${path.module}/kubeconfig"
  file_permission = "0600"
  content = yamlencode({
    apiVersion        = "v1"
    kind              = "Config"
    "current-context" = var.cluster_name
    clusters = [{
      name = var.cluster_name
      cluster = {
        server                       = digitalocean_kubernetes_cluster.this.endpoint
        "certificate-authority-data" = digitalocean_kubernetes_cluster.this.kube_config[0].cluster_ca_certificate
      }
    }]
    users = [{
      name = var.cluster_name
      user = {
        exec = {
          apiVersion      = local.cluster_access.exec.api_version
          command         = local.cluster_access.exec.command
          args            = local.cluster_access.exec.args
          interactiveMode = "Never"
        }
      }
    }]
    contexts = [{
      name    = var.cluster_name
      context = { cluster = var.cluster_name, user = var.cluster_name }
    }]
  })
}
