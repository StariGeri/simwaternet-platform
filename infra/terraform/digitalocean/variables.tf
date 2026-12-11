# The values in use are in terraform.tfvars.

variable "cluster_name" {
  description = "Name of the Kubernetes cluster."
  type        = string
  default     = "simiem"
}

variable "region" {
  description = "Region of the cluster. A region offers a machine size only while it has capacity for it: `doctl compute size list` shows which do."
  type        = string
}

variable "kubernetes_version" {
  description = "Version of the cluster, a slug from `doctl kubernetes options versions`. Changing it upgrades the cluster in place; only newer versions are possible."
  type        = string
}

variable "node_size" {
  description = "Machine size of the node pool. Changing it replaces the cluster, with all its data."
  type        = string
}

variable "nodes_min" {
  description = "The node pool never shrinks below this many nodes."
  type        = number
}

variable "nodes_max" {
  description = "The node pool never grows beyond this many nodes."
  type        = number
}

variable "registry_name" {
  description = "Name of the private image registry. An account has one, and its name is unique across DigitalOcean."
  type        = string
}

variable "registry_tier" {
  description = "Subscription tier of the registry: starter (free, 500 MB), basic or professional."
  type        = string
}

variable "registry_region" {
  description = "Region the registry stores its images in. Changing it replaces the registry, with all images."
  type        = string
}

variable "load_node" {
  description = "Add a node reserved for the load generator of experiments/load, for the time of an experiment."
  type        = bool
  default     = false
}

variable "load_node_size" {
  description = "Machine size of the load generator's node."
  type        = string
  default     = "s-2vcpu-4gb"
}
