# What the cluster itself needs before the system can be deployed to it. Each
# add-on is the Helm chart its project publishes, at a pinned version.
#
# take_ownership: these add-ons were installed with `kubectl apply` before
# Terraform managed them, and Helm leaves objects alone that another release
# or nobody owns. With it, Helm takes them over instead of stopping. On a new
# cluster there is nothing to take over and it has no effect.

locals {
  local = var.environment == "local"
}

# Measures the CPU and memory use of pods. The autoscalers of the
# request-serving services decide on these figures.
resource "helm_release" "metrics_server" {
  name           = "metrics-server"
  namespace      = "kube-system"
  repository     = "https://kubernetes-sigs.github.io/metrics-server/"
  chart          = "metrics-server"
  version        = "3.14.0"
  take_ownership = true

  values = [yamlencode({
    # the chart's own version is 0.9.0; this is its patch release
    image = { tag = "v0.9.1" }
    # On kind and similar clusters the kubelets serve their figures with
    # self-signed certificates, which metrics-server refuses by default.
    args = local.local ? ["--kubelet-insecure-tls"] : []
  })]
}

# Reads the number of unfinished jobs and turns it into a figure the same
# autoscaler can use for the workers. Tested with Kubernetes 1.34 to 1.36.
resource "helm_release" "keda" {
  name             = "keda"
  namespace        = "keda"
  create_namespace = true
  repository       = "https://kedacore.github.io/charts"
  chart            = "keda"
  version          = "2.21.0"
  take_ownership   = true

  values = [yamlencode({
    # the figure the workers are scaled on, for the dashboard
    prometheus = { operator = { enabled = true } }
  })]
}

# The public entry. Implements the Gateway API (and brings its definitions):
# for a Gateway it runs Envoy proxies and, in a cloud, gets a load balancer
# for them.
resource "helm_release" "envoy_gateway" {
  name             = "eg"
  namespace        = "envoy-gateway-system"
  create_namespace = true
  repository       = "oci://docker.io/envoyproxy"
  chart            = "gateway-helm"
  version          = "v1.10.0"
  take_ownership   = true
}

# Gateways of this class are implemented by Envoy Gateway.
resource "kubectl_manifest" "gateway_class" {
  yaml_body = yamlencode({
    apiVersion = "gateway.networking.k8s.io/v1"
    kind       = "GatewayClass"
    metadata   = { name = "envoy" }
    spec       = { controllerName = "gateway.envoyproxy.io/gatewayclass-controller" }
  })

  depends_on = [helm_release.envoy_gateway]
}

# Obtains and renews the TLS certificates of the public entry. It serves
# Gateway API gateways only when told to, and only sees the Gateway API if its
# definitions exist when it starts.
resource "helm_release" "cert_manager" {
  name             = "cert-manager"
  namespace        = "cert-manager"
  create_namespace = true
  repository       = "https://charts.jetstack.io"
  chart            = "cert-manager"
  version          = "v1.21.3"
  take_ownership   = true

  values = [yamlencode({
    # keep: uninstalling the chart must not delete every certificate with it
    crds      = { enabled = true, keep = true }
    extraArgs = ["--enable-gateway-api"]
  })]

  depends_on = [helm_release.envoy_gateway]
}
